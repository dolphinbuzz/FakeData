// Swagger (OpenAPI 3.0.3) dos endpoints capturados, em YAML ou JSON. A versão 3.0 é a que
// Postman, Bruno e Swagger UI importam sem ressalvas (ADR 021). Lógica pura.
import { toVariableName } from "./endpoint-capture.js";
import { DEDUCED_NOTICE, describeEndpoint, describeObservation, endpointTitle, exportExamples, listFolders, pathSignature, requestSources, statusText } from "./endpoint-docs.js";
import { markdownParagraphs } from "./endpoint-markdown.js";
import { toYaml } from "./yaml.js";

const TEXT_FORMATS = ["date", "date-time", "uuid", "binary"];

const isEmptyShape = (shape) => !shape || (shape.types.length === 1 && shape.types[0] === "null");

// Esquema de um tipo só; a união e o null ficam em toSchema.
function typeSchema(type, shape, options) {
  if (type === "object") {
    const props = shape.props || [];
    const required = props.filter(([, node]) => !node.optional).map(([name]) => name);
    return {
      type: "object",
      ...(props.length ? { properties: Object.fromEntries(props.map(([name, node]) => [name, toSchema(node, { ...options, name })])) } : {}),
      ...(required.length ? { required } : {}),
      ...(shape.extra ? { additionalProperties: toSchema(shape.extra, { ...options, name: "" }) } : {})
    };
  }
  if (type === "array") return { type: "array", items: shape.items ? toSchema(shape.items, options) : {} };
  if (TEXT_FORMATS.includes(type)) return { type: "string", format: type };
  if (type === "string" && options.isSecret(options.name)) return { type: "string", format: "password" };
  return { type };
}

function toSchema(shape, options = { name: "", isSecret: () => false }) {
  if (!shape) return {};
  const nullable = shape.types.includes("null") ? { nullable: true } : {};
  const types = shape.types.filter((type) => type !== "null");
  const cut = shape.cut ? { description: "Estrutura cortada no limite de captura do FakeData: pode haver mais campos." } : {};
  // Sem "type" o nullable não vale nada no OpenAPI 3.0: o esquema fica aberto.
  if (!types.length) return { description: "Só veio null nas chamadas observadas." };
  if (types.length === 1) return { ...typeSchema(types[0], shape, options), ...nullable, ...cut };
  return { oneOf: types.map((type) => ({ ...typeSchema(type, shape, options), ...nullable })), ...cut };
}

function parameter(location, { name, shape, required, example }) {
  return {
    name,
    in: location,
    required,
    schema: toSchema(shape),
    ...(example === undefined ? {} : { example })
  };
}

function mediaContent(contents) {
  return Object.fromEntries(contents.map(({ mediaType, shape, example, isSecret }) => [
    mediaType,
    { schema: toSchema(shape, { name: "", isSecret }), ...(example === undefined || isEmptyShape(shape) ? {} : { example }) }
  ]));
}

function buildResponses(responses) {
  if (!responses.length) return { default: { description: "Nenhuma resposta observada na captura." } };
  return Object.fromEntries(responses.map((response) => [
    String(response.status),
    {
      description: `${statusText(response.status)}. ${describeObservation(response)}`,
      ...(response.contents.length ? { content: mediaContent(response.contents) } : {})
    }
  ]));
}

// ---------- segurança ----------

function createSecuritySchemes() {
  const schemes = {};
  const names = new Map();
  return {
    schemes,
    add(credential) {
      if (names.has(credential.id)) return names.get(credential.id);
      const base = { bearer: "bearerAuth", basic: "basicAuth" }[credential.kind] ||
        `${toVariableName(credential.name).replace(/[^\w.-]/g, "")}${credential.in === "query" ? "Query" : "Header"}`;
      let name = base;
      for (let index = 2; name in schemes; index += 1) name = `${base}${index}`;
      schemes[name] = credential.kind === "apiKey"
        ? { type: "apiKey", in: credential.in, name: credential.name }
        : { type: "http", scheme: credential.kind };
      names.set(credential.id, name);
      return name;
    }
  };
}

// Uma alternativa por combinação de credenciais vista nas chamadas; {} = sem autenticação.
function buildSecurity({ auth, authSets }, security) {
  const byId = new Map(auth.map((credential) => [credential.id, credential]));
  return authSets.map((ids) => Object.fromEntries(ids.map((id) => [security.add(byId.get(id)), []])));
}

// ---------- operações ----------

// O OpenAPI tem uma operação por método e caminho; sites diferentes com o mesmo caminho viram
// uma operação só, com os servidores de todos e a união do que foi observado.
function mergeGroups(groups) {
  const operations = new Map();
  const folderOf = new Map(listFolders(groups).flatMap((folder) => folder.groups.map((group) => [group.key, folder.label])));
  groups.forEach((group) => {
    const signature = pathSignature(requestSources(group)[0].url);
    const id = `${group.method} ${signature}`;
    const existing = operations.get(id);
    if (!existing) {
      operations.set(id, { signature, tags: [folderOf.get(group.key)], origins: [group.origin], group: { ...group, sources: requestSources(group), requests: group.requests || [group.sample] } });
      return;
    }
    existing.tags = [...new Set([...existing.tags, folderOf.get(group.key)])];
    existing.origins = [...new Set([...existing.origins, group.origin])];
    existing.group = {
      ...existing.group,
      name: existing.group.name || group.name,
      description: existing.group.description || group.description,
      count: existing.group.count + group.count,
      sources: [...existing.group.sources, ...requestSources(group)],
      requests: [...existing.group.requests, ...(group.requests || [group.sample])]
    };
  });
  return [...operations.values()];
}

function operationId(endpoint, used) {
  const base = toVariableName(`${endpoint.method.toLowerCase()} ${endpoint.path}`).replace(/[^A-Za-z0-9_]/g, "").slice(0, 80);
  let id = base;
  for (let index = 2; used.has(id); index += 1) id = `${base}${index}`;
  used.add(id);
  return id;
}

/**
 * Documento OpenAPI 3.0.3 dos grupos capturados.
 * @param {Array} groups grupos com as edições aplicadas
 * @param {{name: string, baseOrigin?: string, credentialMode?: "mask"|"remove"}} options
 */
export function buildOpenApi(groups, options) {
  const examples = exportExamples(options);
  const security = createSecuritySchemes();
  const origins = [...new Set(groups.map((group) => group.origin))]
    .sort((a, b) => (a === options.baseOrigin ? -1 : b === options.baseOrigin ? 1 : a.localeCompare(b)));
  const paths = {};
  // Caminhos iguais com outro nome de parâmetro ("/a/{x}" e "/a/{y}") são inválidos juntos:
  // vale o nome do primeiro.
  const canonical = new Map();
  const usedIds = new Set();
  const usedTags = new Set();

  mergeGroups(groups).forEach(({ signature, tags, origins: servers, group }) => {
    const endpoint = describeEndpoint(group, { credentialMode: options.credentialMode, examples });
    const first = canonical.get(signature) || endpoint;
    canonical.set(signature, first);
    const pathParams = endpoint.pathParams.map((param, index) => ({ ...param, name: first.pathParams[index].name }));
    tags.forEach((tag) => usedTags.add(tag));
    const parameters = [
      ...pathParams.map((param) => parameter("path", param)),
      ...endpoint.query.map((param) => parameter("query", param)),
      ...endpoint.headers.map((param) => parameter("header", param))
    ];
    // GET e HEAD com corpo não têm significado no OpenAPI 3.0.
    const body = /^(GET|HEAD)$/.test(endpoint.method) ? null : endpoint.body;
    paths[first.path] = paths[first.path] || {};
    paths[first.path][endpoint.method.toLowerCase()] = {
      tags,
      summary: endpointTitle({ ...endpoint, path: first.path }),
      // A descrição do OpenAPI é CommonMark: o texto da pessoa entra escapado.
      description: [markdownParagraphs(endpoint.description), endpoint.observation].filter(Boolean).join("\n\n"),
      operationId: operationId({ ...endpoint, path: first.path }, usedIds),
      ...(origins.length > 1 ? { servers: servers.map((url) => ({ url })) } : {}),
      ...(parameters.length ? { parameters } : {}),
      ...(body ? { requestBody: { required: body.required, content: mediaContent(body.contents) } } : {}),
      responses: buildResponses(endpoint.responses),
      // Lista vazia: nenhuma credencial vista. No modo Remover o arquivo não fala de credenciais.
      ...(endpoint.auth.length ? { security: buildSecurity(endpoint, security) } : endpoint.credentialsRemoved ? {} : { security: [] })
    };
  });

  return {
    openapi: "3.0.3",
    info: { title: options.name, version: "1.0.0", description: DEDUCED_NOTICE },
    servers: origins.map((url) => ({ url })),
    tags: [...usedTags].map((name) => ({ name })),
    paths,
    ...(Object.keys(security.schemes).length ? { components: { securitySchemes: security.schemes } } : {})
  };
}

/**
 * Arquivo do Swagger no formato escolhido.
 * @param {"yaml"|"json"} format
 * @returns {{path: string, content: string, mimeType: string}}
 */
export function buildOpenApiFile(groups, options, format) {
  const document = buildOpenApi(groups, options);
  return format === "json"
    ? { path: `${options.fileBase}-openapi.json`, content: `${JSON.stringify(document, null, 2)}\n`, mimeType: "application/json" }
    : { path: `${options.fileBase}-openapi.yaml`, content: toYaml(document), mimeType: "application/yaml" };
}
