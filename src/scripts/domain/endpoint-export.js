// Exportadores do mapeamento de endpoints: Postman Collection v2.1 (JSON) com o ambiente do
// Postman e collection nativa do Bruno (pasta com bruno.json, ambiente e arquivos .bru), cada
// uma empacotada num ZIP sem compressão. A documentação (endpoint-docs.js, em Markdown) vai
// sempre dentro das duas, na collection, nas pastas e nas requisições. Recebem os grupos de groupRequests() e não acessam
// chrome.* nem o DOM.
import { applyCredentialMode, toVariableName } from "./endpoint-capture.js";
import { buildApiDocs } from "./endpoint-docs.js";
import { endpointMarkdown, folderMarkdown, overviewMarkdown } from "./endpoint-markdown.js";
import { byHost, parseQuery, pathSegments, splitByResource, splitUrl } from "./endpoint-parts.js";

export const POSTMAN_SCHEMA_URL = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";
const MIN_RESPONSE_TIME_MS = 1000;

// Limite do teste de tempo: 3x o tempo observado, arredondado para cima em 100 ms, mínimo 1 s.
function responseTimeLimit(durationMs) {
  return Math.max(MIN_RESPONSE_TIME_MS, Math.ceil((durationMs * 3) / 100) * 100);
}

function tokenVariable(path) {
  const lastKey = path.split(".").pop();
  return /refresh/i.test(lastKey) ? "refreshToken" : "authToken";
}

function prettyJson(body) {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch (_error) {
    return body;
  }
}

// Uma variável de URL base por origem: a origem da página é sempre {{baseUrl}}; as demais
// levam o host no nome ({{baseUrlApiExemploCom}}), que não muda de uma exportação para outra.
// O mesmo host com outro protocolo ganha sufixo numérico.
function originVariableNames(groups, baseOrigin) {
  const origins = [...new Set(groups.map((group) => group.origin))].sort();
  const names = new Map();
  const used = new Set();
  if (baseOrigin && origins.includes(baseOrigin)) {
    names.set(baseOrigin, "baseUrl");
    used.add("baseUrl");
  }
  origins.filter((origin) => !names.has(origin)).forEach((origin) => {
    const hostName = toVariableName(new URL(origin).host);
    const base = `baseUrl${hostName.charAt(0).toUpperCase()}${hostName.slice(1)}`;
    let name = base;
    for (let suffix = 2; used.has(name); suffix += 1) name = `${base}${suffix}`;
    used.add(name);
    names.set(origin, name);
  });
  return names;
}

// {{nome}} usados na URL, headers, corpo e formulário de um item. Variáveis dinâmicas do
// Postman/Bruno ({{$guid}}) ficam de fora: são da ferramenta, não do ambiente.
const VARIABLE_USE = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;

function usedVariableNames(item) {
  const { request } = item;
  const texts = [
    rawUrl(item),
    ...request.headers.flat(),
    request.body || "",
    ...(request.formData || []).map((field) => `${field.key} ${field.value}`)
  ];
  return texts.flatMap((text) => [...String(text).matchAll(VARIABLE_USE)].map((match) => match[1]));
}

// Prepara cada grupo: aplica o modo de credenciais e define URL base, query, token e as
// variáveis do ambiente (URLs base, IDs do path e segredos).
function prepareGroups(groups, { credentialMode = "mask", baseOrigin = "" }) {
  const secrets = new Set();
  const pathValues = new Map();
  const originNames = originVariableNames(groups, baseOrigin);
  const prepared = groups.map((group) => {
    const request = applyCredentialMode(group.sample, credentialMode);
    (request.sensitive || []).forEach((item) => secrets.add(item.variable));
    group.pathVariables.forEach(({ key, value }) => {
      if (!pathValues.has(key)) pathValues.set(key, value);
    });
    const { query } = splitUrl(request.url);
    const tokenPath = request.tokenPaths && request.tokenPaths[0];
    const token = tokenPath ? { path: tokenPath, variable: tokenVariable(tokenPath) } : null;
    if (token) secrets.add(token.variable);
    const baseVariable = originNames.get(group.origin);
    return {
      group,
      request,
      base: `{{${baseVariable}}}`,
      baseVariable,
      query,
      queryParams: parseQuery(query),
      token
    };
  });
  // Variáveis que o usuário escreveu no cURL editado ({{tenantId}}) e que não são URL base,
  // ID do path nem segredo entram vazias, para a collection não usar variável inexistente.
  const known = new Set([...originNames.values(), ...pathValues.keys(), ...secrets]);
  const typed = new Set();
  prepared.forEach((item) => usedVariableNames(item).forEach((name) => {
    if (!known.has(name)) typed.add(name);
  }));
  // Ordem: URLs base (a da página primeiro), IDs do path e variáveis digitadas (juntos, em
  // ordem alfabética) e segredos, em ordem alfabética. Um segredo com o mesmo nome de um ID
  // do path vence: fica secreto e vazio.
  const environment = [
    ...[...originNames.entries()]
      .sort(([, a], [, b]) => (a === "baseUrl" ? -1 : b === "baseUrl" ? 1 : a.localeCompare(b)))
      .map(([origin, key]) => ({ key, value: origin, secret: false })),
    ...[...pathValues.keys(), ...typed].filter((key) => !secrets.has(key)).sort()
      .map((key) => ({ key, value: pathValues.has(key) ? pathValues.get(key) : "", secret: false })),
    ...[...secrets].sort().map((key) => ({ key, value: "", secret: true }))
  ];
  return { prepared, environment };
}

// Documentação da collection e, por endpoint, o texto dele (uma vez só: os exemplos saem dela).
function prepareDocs(groups, options, environment) {
  const docs = buildApiDocs(groups, { ...options, environment });
  const byKey = new Map(docs.endpoints.map((endpoint) => [endpoint.key, endpoint]));
  const endpointOf = (item) => byKey.get(item.group.key);
  return {
    overview: overviewMarkdown(docs),
    request: (item) => endpointMarkdown(endpointOf(item)),
    folder: (items) => folderMarkdown([...new Set(items.map((item) => item.group.origin))], items.map(endpointOf))
  };
}

/**
 * Variáveis do ambiente da exportação, as mesmas no Postman e no Bruno: URL base de cada
 * origem, IDs dinâmicos do path com o valor capturado e, vazias e secretas, as credenciais
 * mascaradas e as variáveis que os scripts de pós-resposta preenchem (token do login). No modo
 * "remove" as credenciais capturadas não entram.
 * @returns {Array<{key: string, value: string, secret: boolean}>}
 */
export function buildEnvironmentVariables(groups, options) {
  return prepareGroups(groups, options).environment;
}

// Nome do ambiente: o site mapeado (host com porta), ou o informado em environmentName.
function environmentName(options) {
  if (options.environmentName) return options.environmentName;
  try {
    return new URL(options.baseOrigin).host || options.name;
  } catch (_error) {
    return options.name;
  }
}

function rawUrl(item) {
  const path = item.group.pathTemplate === "/" ? "" : item.group.pathTemplate;
  return `${item.base}${path}${item.query ? `?${item.query}` : ""}`;
}

function requestName(group) {
  return group.name || `${group.method} ${group.pathTemplate}`;
}

function tokenScriptLines(token, setter) {
  return [
    "// Sugestão do FakeData: guarda o token da resposta para as próximas requisições.",
    `const token = ${JSON.stringify(token.path.split("."))}.reduce((value, key) => (value == null ? undefined : value[key]), body);`,
    "if (token) {",
    `  ${setter}`,
    "}"
  ];
}

// ---------- Postman ----------

// Os IDs do path apontam para as variáveis do ambiente (o valor capturado fica lá).
function pathVariableValues(group) {
  return group.pathVariables.map(({ key }) => ({ key, value: `{{${key}}}` }));
}

function postmanUrl(item) {
  const url = { raw: rawUrl(item), host: [item.base], path: pathSegments(item.group.pathTemplate) };
  if (item.queryParams.length) url.query = item.queryParams;
  if (item.group.pathVariables.length) url.variable = pathVariableValues(item.group);
  return url;
}

function postmanBody(request) {
  if (request.formData) {
    return {
      mode: "formdata",
      formdata: request.formData.map((field) => (field.type === "file"
        ? { key: field.key, type: "file", src: [] }
        : { key: field.key, value: field.value, type: "text" }))
    };
  }
  if (!request.body) return null;
  if (request.bodyMode === "urlencoded") {
    return { mode: "urlencoded", urlencoded: parseQuery(request.body).map((pair) => ({ ...pair, type: "text" })) };
  }
  if (request.bodyMode === "json") {
    return { mode: "raw", raw: prettyJson(request.body), options: { raw: { language: "json" } } };
  }
  return { mode: "raw", raw: request.body, options: { raw: { language: "text" } } };
}

function postmanTestScript(item) {
  const lines = [];
  const { status, durationMs } = item.request;
  if (status >= 100 && status <= 599) {
    lines.push(`pm.test("Status ${status}", function () {`, `  pm.response.to.have.status(${status});`, "});");
  }
  const limit = responseTimeLimit(durationMs);
  lines.push(
    `pm.test("Tempo de resposta abaixo de ${limit} ms", function () {`,
    `  pm.expect(pm.response.responseTime).to.be.below(${limit});`,
    "});"
  );
  if (item.token) {
    lines.push(
      "",
      "let body;",
      "try {",
      "  body = pm.response.json();",
      "} catch (_error) {",
      "  body = undefined;",
      "}",
      ...tokenScriptLines(item.token, `(pm.environment.name ? pm.environment : pm.collectionVariables).set("${item.token.variable}", token);`)
    );
  }
  return lines;
}

function postmanItem(item, docs) {
  const request = {
    method: item.request.method,
    header: item.request.headers.map(([key, value]) => ({ key, value, type: "text" })),
    url: postmanUrl(item),
    description: docs.request(item)
  };
  const body = postmanBody(item.request);
  if (body) request.body = body;
  return {
    name: requestName(item.group),
    request,
    event: [{ listen: "test", script: { type: "text/javascript", exec: postmanTestScript(item) } }],
    response: []
  };
}

/**
 * Collection no formato Postman v2.1. Também é importada pelo Bruno, Insomnia e outros.
 * @param {Array} groups grupos de groupRequests()
 * @param {{name: string, baseOrigin?: string, credentialMode?: "mask"|"remove"}} options
 */
export function buildPostmanCollection(groups, options) {
  const { prepared, environment } = prepareGroups(groups, options);
  const docs = prepareDocs(groups, options, environment);
  const toItem = (entry) => postmanItem(entry, docs);
  const item = byHost(prepared).map(([host, items]) => {
    const { loose, folders } = splitByResource(items);
    return {
      name: host,
      description: docs.folder(items),
      item: [
        ...folders.map(([resource, folderItems]) => ({ name: resource, description: docs.folder(folderItems), item: folderItems.map(toItem) })),
        ...loose.map(toItem)
      ]
    };
  });
  // As mesmas variáveis do ambiente (segredos vazios), para a collection rodar sem ele.
  const variable = environment.map(({ key, value }) => ({ key, value }));
  return {
    info: {
      name: options.name,
      description: docs.overview,
      schema: POSTMAN_SCHEMA_URL
    },
    item,
    variable
  };
}

/**
 * Ambiente no formato de exportação do Postman, com as variáveis de buildEnvironmentVariables().
 * Segredos saem vazios com type "secret" (o Postman mascara o valor que o usuário preencher).
 */
export function buildPostmanEnvironment(groups, options) {
  return {
    name: environmentName(options),
    values: buildEnvironmentVariables(groups, options).map(({ key, value, secret }) => ({
      key,
      value,
      type: secret ? "secret" : "default",
      enabled: true
    })),
    _postman_variable_scope: "environment"
  };
}

/**
 * Arquivos do ZIP do Postman: collection e ambiente, com os sufixos que o Postman usa nas
 * próprias exportações. No Import do Postman dá para soltar os dois de uma vez (ou a pasta).
 * @param {{fileBase: string}} options além das opções de buildPostmanCollection
 * @returns {Array<{path: string, content: string}>}
 */
export function buildPostmanFiles(groups, options) {
  return [
    { path: `${options.fileBase}.postman_collection.json`, content: `${JSON.stringify(buildPostmanCollection(groups, options), null, 2)}\n` },
    { path: `${options.fileBase}.postman_environment.json`, content: `${JSON.stringify(buildPostmanEnvironment(groups, options), null, 2)}\n` }
  ];
}

// ---------- Bruno ----------

const BRU_BODY_MODES = { json: "json", text: "text", urlencoded: "formUrlEncoded", formdata: "multipartForm" };

function oneLine(value) {
  return String(value).replace(/[\r\n]+/g, " ");
}

function bruBlock(name, lines) {
  return [`${name} {`, ...lines.map((line) => (line ? `  ${line}` : "")), "}"].join("\n");
}

function bruDictionary(name, pairs) {
  return bruBlock(name, pairs.map(([key, value]) => `${oneLine(key).replace(/:/g, "")}: ${oneLine(value)}`));
}

function safeFileName(value) {
  return value.replace(/[<>:"/\\|?*]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 120) || "item";
}

function bruFileName(group) {
  const parts = [group.method, ...pathSegments(group.pathTemplate).map((segment) => segment.replace(/^:/, ""))];
  return safeFileName(parts.join(" "));
}

function bruTests(item) {
  const lines = [];
  const { status, durationMs } = item.request;
  if (status >= 100 && status <= 599) {
    lines.push(`test("status ${status}", function () {`, `  expect(res.getStatus()).to.equal(${status});`, "});", "");
  }
  const limit = responseTimeLimit(durationMs);
  lines.push(
    `test("tempo de resposta abaixo de ${limit} ms", function () {`,
    `  expect(res.getResponseTime()).to.be.below(${limit});`,
    "});"
  );
  return lines;
}

// Bloco docs: cada linha entra recuada, então nenhum texto começa a linha com o "}" que o fecha.
function bruDocs(markdown) {
  return bruBlock("docs", markdown.split(/\r\n|[\n\r\u2028\u2029]/));
}

function bruRequest(item, seq, docs) {
  const { request, group } = item;
  const bodyMode = request.formData ? "formdata" : request.body ? request.bodyMode : null;
  const blocks = [
    bruBlock("meta", [`name: ${oneLine(requestName(group))}`, "type: http", `seq: ${seq}`]),
    bruBlock(request.method.toLowerCase(), [`url: ${oneLine(rawUrl(item))}`, `body: ${BRU_BODY_MODES[bodyMode] || "none"}`, "auth: none"])
  ];
  if (item.queryParams.length) blocks.push(bruDictionary("params:query", item.queryParams.map(({ key, value }) => [key, value])));
  if (group.pathVariables.length) blocks.push(bruDictionary("params:path", pathVariableValues(group).map(({ key, value }) => [key, value])));
  if (request.headers.length) blocks.push(bruDictionary("headers", request.headers));
  if (bodyMode === "json") blocks.push(bruBlock("body:json", prettyJson(request.body).split("\n")));
  if (bodyMode === "text") blocks.push(bruBlock("body:text", request.body.split(/\r?\n/)));
  if (bodyMode === "urlencoded") blocks.push(bruDictionary("body:form-urlencoded", parseQuery(request.body).map(({ key, value }) => [key, value])));
  if (bodyMode === "formdata") {
    blocks.push(bruDictionary("body:multipart-form", request.formData.map((field) => [field.key, field.type === "file" ? "@file()" : field.value])));
  }
  if (item.token) {
    blocks.push(bruBlock("script:post-response", [
      "const body = res.getBody();",
      ...tokenScriptLines(item.token, `bru.setEnvVar("${item.token.variable}", token);`)
    ]));
  }
  blocks.push(bruBlock("tests", bruTests(item)));
  blocks.push(bruDocs(docs.request(item)));
  return `${blocks.join("\n\n")}\n`;
}

function bruFolderFile(folder, name, markdown) {
  return { path: `${folder}/folder.bru`, content: `${bruBlock("meta", [`name: ${oneLine(name)}`])}\n\n${bruDocs(markdown)}\n` };
}

function bruFiles(items, folder, docs) {
  const used = new Set();
  return items.map((item, index) => {
    let name = bruFileName(item.group);
    for (let suffix = 2; used.has(name); suffix += 1) name = `${bruFileName(item.group)} ${suffix}`;
    used.add(name);
    return { path: `${folder}/${name}.bru`, content: bruRequest(item, index + 1, docs) };
  });
}

/**
 * Collection nativa do Bruno: pasta com bruno.json, collection.bru (visão geral),
 * environments/<site>.bru e um .bru por endpoint (pasta por domínio e subpasta por recurso,
 * cada uma com folder.bru). Para abrir: descompactar e usar
 * "Open Collection" no Bruno.
 * @returns {Array<{path: string, content: string}>}
 */
export function buildBrunoFiles(groups, options) {
  const { prepared, environment } = prepareGroups(groups, options);
  const docs = prepareDocs(groups, options, environment);
  const root = safeFileName(options.name);
  const files = [
    {
      path: `${root}/bruno.json`,
      content: `${JSON.stringify({ version: "1", name: options.name, type: "collection", ignore: ["node_modules", ".git"] }, null, 2)}\n`
    },
    { path: `${root}/collection.bru`, content: `${bruDocs(docs.overview)}\n` }
  ];
  // O Bruno usa o nome do arquivo como nome do ambiente. Segredos vão em vars:secret, só com
  // o nome: o valor que o usuário preencher fica guardado no Bruno, fora da pasta.
  const plain = environment.filter((variable) => !variable.secret);
  const secret = environment.filter((variable) => variable.secret);
  const environmentBlocks = [bruDictionary("vars", plain.map(({ key, value }) => [key, value]))];
  if (secret.length) {
    environmentBlocks.push(["vars:secret [", secret.map(({ key }) => `  ${key}`).join(",\n"), "]"].join("\n"));
  }
  files.push({ path: `${root}/environments/${safeFileName(environmentName(options))}.bru`, content: `${environmentBlocks.join("\n")}\n` });

  byHost(prepared).forEach(([host, items]) => {
    const hostFolder = `${root}/${safeFileName(host)}`;
    const { loose, folders } = splitByResource(items);
    files.push(bruFolderFile(hostFolder, host, docs.folder(items)));
    folders.forEach(([resource, folderItems]) => {
      const folder = `${hostFolder}/${safeFileName(resource)}`;
      files.push(bruFolderFile(folder, resource, docs.folder(folderItems)), ...bruFiles(folderItems, folder, docs));
    });
    files.push(...bruFiles(loose, hostFolder, docs));
  });
  return files;
}

// O gerador de ZIP mora em domain/zip.js (também usado por Exportar todos os seletores);
// o reexport mantém o import do painel de endpoints (ZIPs do Postman e do Bruno).
export { createZip } from "./zip.js";
