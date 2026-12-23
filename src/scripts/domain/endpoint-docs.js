// Modelo da documentação dos endpoints capturados, comum ao Swagger (endpoint-openapi.js), à
// documentação da collection (endpoint-markdown.js) e ao HTML (endpoint-html.js). Une todas as
// chamadas de cada endpoint: campo que nem sempre aparece não é obrigatório.
//
// Do que a página enviou só entram nomes e tipos; os exemplos são dados falsos. Lógica pura.
import { applyCredentialMode, isRandomText, isSensitiveField, normalizePath, restorePathPlaceholders, toVariableName } from "./endpoint-capture.js";
import { byHost, parseQuery, splitByResource, splitUrl } from "./endpoint-parts.js";
import { createExamples } from "./endpoint-examples.js";
import { describeText, describeValue, isDataName, mergeShapes } from "./endpoint-shape.js";

export const DEDUCED_NOTICE = "Documento deduzido pelo QATools do que a página chamou durante a captura. Pode estar incompleto: endpoints, parâmetros, campos e respostas que não apareceram na captura não estão aqui. Os exemplos são dados falsos gerados pela extensão.";
const RESPONSE_SECRET_EXAMPLE = "valor-de-exemplo";
const PLACEHOLDER = /^\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}$/;
// Teto de parâmetros de query, headers e campos de formulário por endpoint.
const MAX_PARAMS = 100;
const BINARY_BODY = /^\[binário: \d+ bytes\]$/;
const DEFAULT_MEDIA = { json: "application/json", urlencoded: "application/x-www-form-urlencoded", formdata: "multipart/form-data", text: "text/plain" };

function findHeader(request, name) {
  const found = request.headers.find(([key]) => key.toLowerCase() === name);
  return found ? found[1] : "";
}

// Só "tipo/subtipo", sem parâmetros; o texto vem da página.
function mediaType(value, fallback = "") {
  const type = String(value || "").split(";")[0].trim().toLowerCase();
  return /^[\w.+-]{1,60}\/[\w.+*-]{1,80}$/.test(type) ? type : fallback;
}

// ---------- caminho ----------

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch (_error) {
    return segment;
  }
}

// Segmento fixo que é um dado (e-mail, CPF com pontos, nome com espaço): vira parâmetro.
function isDataSegment(segment) {
  const text = decodeSegment(segment);
  return /[@\s]/.test(text) || isRandomText(text) || (text.match(/\d/g) || []).length >= 5;
}

/**
 * Caminho no formato do OpenAPI ("/pedidos/{pedidoId}") e os parâmetros dele, em ordem, com o
 * valor desta chamada (só para deduzir o tipo).
 */
function describePath(url) {
  const pathname = restorePathPlaceholders(new URL(url).pathname);
  const original = pathname.split("/");
  const params = [];
  const add = (base, value) => {
    let name = base;
    for (let index = 2; params.some((param) => param.name === name); index += 1) name = `${base}${index}`;
    params.push({ name, value });
    return `{${name}}`;
  };
  const path = normalizePath(pathname).template.split("/").map((segment, index) => {
    if (segment !== original[index]) return add(segment.slice(1), decodeSegment(original[index]));
    if (segment.includes("{{")) return segment.replace(/\{\{([\w.-]+)\}\}/g, (_match, name) => add(name, null));
    return segment && isDataSegment(segment) ? add("valor", decodeSegment(segment)) : segment;
  }).join("/");
  return { path, params };
}

/** Caminho sem os nomes dos parâmetros: dois caminhos iguais aqui são o mesmo para o OpenAPI. */
export function pathSignature(url) {
  return describePath(url).path.replace(/\{[^}]+\}/g, "{}");
}

// ---------- parâmetros ----------

// Estrutura de objeto a partir de pares nome/estrutura; nome repetido vira lista.
function pairsShape(pairs) {
  const shape = { types: ["object"] };
  const props = new Map();
  pairs.forEach(([name, node]) => {
    if (isDataName(name)) {
      // Nomes como "filtro[nome]" são comuns em query e formulário e não são dado.
      if (!/^[A-Za-z_]\w*(\[\w*\]|\.[A-Za-z_]\w*){1,4}$/.test(name) || (name.match(/\d/g) || []).length >= 4) {
        shape.extra = mergeShapes(shape.extra || null, node);
        return;
      }
    }
    const existing = props.get(name);
    if (existing) {
      const items = existing.types.includes("array") ? existing.items : existing;
      props.set(name, { types: ["array"], items: mergeShapes(items, node) });
    } else if (props.size < MAX_PARAMS) props.set(name, node);
    else shape.cut = true;
  });
  return { ...shape, props: [...props] };
}

// Une as estruturas sem deixar a soma das chamadas passar do teto de campos.
function mergePairs(a, b) {
  const merged = mergeShapes(a, b);
  return merged && merged.props && merged.props.length > MAX_PARAMS ? { ...merged, props: merged.props.slice(0, MAX_PARAMS), cut: true } : merged;
}

const mergeAll = (shapes) => shapes.reduce(mergeShapes, null);

// Variável que a pessoa escreveu no cURL ({{tenantId}}): existe no ambiente e serve de exemplo.
function placeholders(pairs) {
  return new Map(pairs.filter(([, value]) => PLACEHOLDER.test(value)));
}

function paramList(shapesPerRequest, variables, examples) {
  const merged = shapesPerRequest.reduce(mergePairs, null);
  const list = ((merged && merged.props) || []).map(([name, shape]) => ({
    name,
    shape,
    required: !shape.optional,
    example: variables.get(name) ?? examples.build(shape, { name })
  }));
  return { list, cut: Boolean(merged && merged.cut) };
}

function describeQuery(requests, examples) {
  const perRequest = requests.map(({ request, secretNames }) =>
    parseQuery(splitUrl(request.url).query).filter(({ key }) => !secretNames.query.has(key)).map(({ key, value }) => [key, value]));
  return paramList(
    perRequest.map((pairs) => pairsShape(pairs.map(([name, value]) => [name, describeText(value)]))),
    placeholders(perRequest.flat()),
    examples
  );
}

// Nomes de header não diferenciam maiúsculas; fica a primeira grafia vista.
function describeHeaders(requests, examples) {
  const spelling = new Map();
  const perRequest = requests.map(({ request, secretNames }) => request.headers
    .filter(([name]) => !secretNames.header.has(name.toLowerCase()) && !/^(accept|content-type)$/i.test(name))
    .map(([name, value]) => {
      const key = name.toLowerCase();
      if (!spelling.has(key)) spelling.set(key, name);
      return [key, value];
    }));
  const present = new Map();
  perRequest.forEach((pairs) => new Map(pairs).forEach((value, key) => {
    const item = present.get(key) || { count: 0, shape: null };
    present.set(key, { count: item.count + 1, shape: mergeShapes(item.shape, describeText(value)) });
  }));
  const variables = placeholders(perRequest.flat());
  const list = [...present].slice(0, MAX_PARAMS).map(([key, { count, shape }]) => ({
    name: spelling.get(key),
    shape,
    required: count === requests.length,
    example: variables.get(key) ?? examples.build(shape, { name: key.replace(/^x-/, "") })
  }));
  return { list, cut: present.size > MAX_PARAMS };
}

// ---------- autenticação ----------

function describeCredential(request, { location, name, variable }) {
  if (location === "query") return { kind: "apiKey", in: "query", name, variable };
  if (name.toLowerCase() === "authorization") {
    const scheme = findHeader(request, "authorization").split(/\s/)[0].toLowerCase();
    if (scheme === "bearer" || scheme === "basic") return { kind: scheme, in: "header", name: "Authorization", variable };
  }
  return { kind: "apiKey", in: "header", name, variable };
}

// auth: credenciais vistas; authSets: as combinações (ids) que cada chamada usou.
function describeAuth(sources) {
  const found = new Map();
  const sets = new Map();
  sources.forEach((request) => {
    const unique = new Map((request.sensitive || []).filter((item) => item.location === "query" || item.location === "header").map((item) => {
      const credential = describeCredential(request, item);
      return [`${credential.kind}:${credential.in}:${credential.name.toLowerCase()}`, credential];
    }));
    const ids = [...unique.keys()].sort();
    sets.set(ids.join("\n"), ids);
    unique.forEach((credential, id) => {
      const item = found.get(id) || { ...credential, id, count: 0 };
      found.set(id, { ...item, count: item.count + 1 });
    });
  });
  return {
    auth: [...found.values()].map(({ count, ...credential }) => ({ ...credential, required: count === sources.length })),
    // Com mais credenciais primeiro: as ferramentas usam a primeira alternativa.
    authSets: [...sets.values()].sort((a, b) => b.length - a.length)
  };
}

// ---------- corpo ----------

function parseObject(text) {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? value : null;
  } catch (_error) {
    return null;
  }
}

function bodyContent(request) {
  if (request.formData) {
    const pairs = request.formData.map((field) => [field.key, field.type === "file" ? { types: ["binary"] } : describeText(field.value)]);
    return { mediaType: DEFAULT_MEDIA.formdata, shape: pairsShape(pairs) };
  }
  if (!request.body) return null;
  const type = mediaType(findHeader(request, "content-type"), DEFAULT_MEDIA[request.bodyMode] || DEFAULT_MEDIA.text);
  if (request.bodyMode === "json") {
    const value = parseObject(request.body);
    // Um corpo JSON enviado sem Content-Type (ou como text/plain) continua sendo JSON.
    if (value) return { mediaType: /json/.test(type) ? type : DEFAULT_MEDIA.json, shape: describeValue(value) };
  }
  if (request.bodyMode === "urlencoded") return { mediaType: type, shape: pairsShape(parseQuery(request.body).map(({ key, value }) => [key, describeText(value)])) };
  if (BINARY_BODY.test(request.body)) return { mediaType: mediaType(type, "application/octet-stream"), shape: { types: ["binary"] } };
  return { mediaType: type, shape: request.bodyTruncated ? null : { types: ["string"] } };
}

function describeBody(sources, credentialMode, examples) {
  const contents = new Map();
  let count = 0;
  const variables = new Map();
  sources.forEach((request) => {
    (request.sensitive || []).filter((item) => item.location === "body").forEach((item) => variables.set(item.name, item.variable));
    const content = bodyContent(request);
    if (!content) return;
    count += 1;
    const existing = contents.get(content.mediaType);
    contents.set(content.mediaType, existing ? mergePairs(existing, content.shape) : content.shape && mergeShapes(null, content.shape));
  });
  if (!count) return null;
  // Credencial do corpo: a variável do ambiente, ou vazio quando a pessoa pediu para remover.
  const secret = (name) => {
    if (!variables.has(name) && !isSensitiveField(name)) return null;
    return credentialMode === "remove" ? "" : `{{${variables.get(name) || toVariableName(name)}}}`;
  };
  return {
    required: count === sources.length,
    truncated: sources.some((request) => request.bodyTruncated),
    contents: [...contents].map(([type, shape]) => ({
      mediaType: type,
      shape,
      isSecret: (name) => variables.has(name) || isSensitiveField(name),
      // Texto livre não tem estrutura: sem exemplo.
      example: shape && shape.types[0] !== "string" ? examples.build(shape, { secret }) : undefined
    }))
  };
}

// ---------- respostas ----------

function describeResponses(captures, examples) {
  const byStatus = new Map();
  captures.filter(({ status }) => status >= 100 && status <= 599).forEach((request) => {
    const item = byStatus.get(request.status) || { status: request.status, count: 0, times: [], contents: new Map() };
    byStatus.set(request.status, item);
    item.count += 1;
    item.times.push(request.durationMs);
    const type = mediaType(request.responseContentType);
    if (type) item.contents.set(type, mergeShapes(item.contents.get(type) || null, request.responseShape || null));
  });
  const secret = (name) => (isSensitiveField(name) ? RESPONSE_SECRET_EXAMPLE : null);
  return [...byStatus.values()].sort((a, b) => a.status - b.status).map(({ status, count, times, contents }) => ({
    status,
    count,
    minMs: Math.min(...times),
    maxMs: Math.max(...times),
    contents: [...contents].map(([type, shape]) => ({
      mediaType: type,
      shape,
      isSecret: () => false,
      example: shape ? examples.build(shape, { secret }) : undefined
    }))
  }));
}

// ---------- endpoint ----------

const timesText = (count) => (count === 1 ? "1 vez" : `${count} vezes`);

/** Linha com o que a captura viu: quantas vezes, status e tempo da amostra e corpo cortado. */
export function describeGroup(group) {
  const status = group.sample.status ? `status ${group.sample.status}, ` : "";
  const truncated = group.sample.bodyTruncated ? " O corpo foi cortado no limite de captura." : "";
  return `Capturada ${timesText(group.count)} pelo QATools (${status}${group.sample.durationMs} ms).${truncated}`;
}

const STATUS_TEXT = {
  200: "Sucesso", 201: "Criado", 202: "Aceito", 204: "Sem conteúdo", 301: "Movido", 302: "Redirecionamento", 304: "Não modificado",
  400: "Requisição inválida", 401: "Não autenticado", 403: "Sem permissão", 404: "Não encontrado", 409: "Conflito", 422: "Dados inválidos",
  429: "Muitas requisições", 500: "Erro no servidor", 502: "Resposta inválida do servidor de origem", 503: "Serviço indisponível", 504: "Tempo esgotado"
};

/** Texto curto de um status HTTP. */
export function statusText(status) {
  return STATUS_TEXT[status] || `Resposta ${status}`;
}

/** "Observada em 3 chamadas, de 80 a 120 ms." */
export function describeObservation({ count, minMs, maxMs }) {
  const time = minMs === maxMs ? `em ${minMs} ms` : `de ${minMs} a ${maxMs} ms`;
  return `Observada em ${count === 1 ? "1 chamada" : `${count} chamadas`}, ${time}.`;
}

// Requisições que valem para os parâmetros: a versão editada ou todas as capturas.
export function requestSources(group) {
  return group.sources || (group.edited ? [group.sample] : group.requests || [group.sample]);
}

/**
 * Documentação de um endpoint.
 * @param {object} group grupo de groupRequests(), com as edições aplicadas
 * @param {{credentialMode?: "mask"|"remove", examples: object}} options
 */
export function describeEndpoint(group, { credentialMode = "mask", examples }) {
  const sources = requestSources(group);
  const requests = sources.map((request) => {
    const names = (location) => new Set((request.sensitive || []).filter((item) => item.location === location).map((item) => item.name));
    return {
      request: applyCredentialMode(request, credentialMode),
      secretNames: { query: names("query"), header: new Set([...names("header")].map((name) => name.toLowerCase())) }
    };
  });
  const { path, params } = describePath(sources[0].url);
  const values = sources.map((request) => describePath(request.url).params);
  const pathParams = params.map(({ name, value }, index) => {
    const shape = value === null ? { types: ["string"] } : mergeAll(values.map((list) => describeText((list[index] || { value }).value ?? "")));
    return { name, shape, required: true, example: value === null ? `{{${name}}}` : examples.build(shape, { name }) };
  });
  const query = describeQuery(requests, examples);
  const headers = describeHeaders(requests, examples);
  return {
    key: group.key,
    method: group.method,
    path,
    origin: group.origin,
    host: group.host,
    name: group.name || "",
    description: group.description || "",
    count: group.count,
    observation: describeGroup(group),
    pathParams,
    query: query.list,
    headers: headers.list,
    paramsCut: query.cut || headers.cut,
    ...(credentialMode === "remove" ? { auth: [], authSets: [] } : describeAuth(sources)),
    credentialsRemoved: credentialMode === "remove" && sources.some((request) => (request.sensitive || []).length > 0),
    body: describeBody(sources, credentialMode, examples),
    responses: describeResponses(group.requests || [group.sample], examples)
  };
}

/** Título do endpoint: o nome dado pela pessoa ou "GET /pedidos/{pedidoId}". */
export function endpointTitle(endpoint) {
  return endpoint.name || `${endpoint.method} ${endpoint.path}`;
}

/** Pastas da collection (site e recurso) com os grupos de cada uma, na ordem da exportação. */
export function listFolders(groups) {
  const hosts = byHost(groups.map((group) => ({ group })));
  return hosts.flatMap(([host, items]) => {
    const { loose, folders } = splitByResource(items);
    const label = (resource) => (hosts.length > 1 ? `${host} / ${resource}` : resource);
    const list = folders.map(([resource, folderItems]) => ({
      host,
      resource,
      label: isDataSegment(resource) ? host : label(resource),
      groups: folderItems.map((item) => item.group)
    }));
    return loose.length ? [...list, { host, resource: "", label: host, groups: loose.map((item) => item.group) }] : list;
  });
}

function buildWarnings(endpoints) {
  const list = [];
  const count = (test) => endpoints.filter(test).length;
  const add = (total, one, many) => {
    if (total) list.push(`${total === 1 ? "1 endpoint" : `${total} endpoints`} ${total === 1 ? one : many}`);
  };
  add(count(({ body }) => body && body.truncated), "teve o corpo cortado no limite de captura (16 KB).", "tiveram o corpo cortado no limite de captura (16 KB).");
  add(count(({ paramsCut }) => paramsCut), `tem parâmetros ou headers demais: só os ${MAX_PARAMS} primeiros foram documentados.`, `têm parâmetros ou headers demais: só os ${MAX_PARAMS} primeiros foram documentados.`);
  add(count(({ responses }) => !responses.length), "não teve resposta (falha de rede ou bloqueio).", "não tiveram resposta (falha de rede ou bloqueio).");
  add(
    count(({ responses }) => responses.some(({ contents }) => contents.some(({ mediaType: type, shape }) => /json/.test(type) && !shape))),
    "tem resposta JSON sem estrutura registrada (vazia, inválida ou acima dos limites).",
    "têm resposta JSON sem estrutura registrada (vazia, inválida ou acima dos limites)."
  );
  add(count(({ credentialsRemoved }) => credentialsRemoved), "usa credenciais, retiradas nesta exportação.", "usam credenciais, retiradas nesta exportação.");
  return list;
}

/** Exemplos da exportação: dependem só do site, então são os mesmos em todos os formatos. */
export function exportExamples(options) {
  // Semente interna: manter o prefixo antigo mantém os mesmos exemplos para o mesmo site.
  return createExamples(`fakedata:${options.baseOrigin || options.name || ""}`);
}

/**
 * Documentação da captura inteira.
 * @param {Array} groups
 * @param {{name: string, baseOrigin?: string, credentialMode?: "mask"|"remove", environment?: Array}} options
 */
export function buildApiDocs(groups, options) {
  const examples = exportExamples(options);
  const folders = listFolders(groups).map((folder) => ({
    ...folder,
    endpoints: folder.groups.map((group) => describeEndpoint(group, { credentialMode: options.credentialMode, examples }))
  }));
  const endpoints = folders.flatMap((folder) => folder.endpoints);
  return { title: options.name, folders, endpoints, environment: options.environment || [], warnings: buildWarnings(endpoints) };
}

// ---------- tabelas de campos ----------

const TYPE_LABELS = { date: "string (date)", "date-time": "string (date-time)", uuid: "string (uuid)", binary: "arquivo" };

/** Tipo por extenso: "integer ou null", "array de object". */
export function typeLabel(shape) {
  return shape.types.map((type) => {
    if (type === "array") return shape.items ? `array de ${typeLabel(shape.items)}` : "array";
    return TYPE_LABELS[type] || type;
  }).join(" ou ");
}

/**
 * Linhas da tabela de campos de um corpo, com o caminho de cada um ("itens[].sku").
 * @returns {Array<{path: string, type: string, required: boolean, example: string, cut: boolean}>}
 */
export function fieldRows(shape, example, prefix = "") {
  if (!shape) return [];
  const rows = [];
  const visit = (path, node, value, required) => {
    const scalar = value === undefined || (value !== null && typeof value === "object") ? "" : String(value);
    rows.push({ path, type: typeLabel(node), required, example: scalar, cut: Boolean(node.cut) });
    rows.push(...fieldRows(node, value, path));
  };
  if (shape.types.includes("array") && shape.items) rows.push(...fieldRows(shape.items, Array.isArray(example) ? example[0] : undefined, `${prefix}[]`));
  const inside = example && !Array.isArray(example) && typeof example === "object" ? example : {};
  const join = (name) => (prefix ? `${prefix}.${name}` : name);
  (shape.props || []).forEach(([name, node]) => visit(join(name), node, inside[name], !node.optional));
  if (shape.extra) visit(join("(chave variável)"), shape.extra, inside.chave, false);
  return rows;
}
