// Exportadores do mapeamento de endpoints: Postman Collection v2.1 (JSON) e collection nativa
// do Bruno (pasta com bruno.json + arquivos .bru, empacotada num ZIP sem compressão).
// Recebem os grupos de groupRequests() e não acessam chrome.* nem o DOM.
import { applyCredentialMode } from "./endpoint-capture.js";

export const POSTMAN_SCHEMA_URL = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";
const MIN_RESPONSE_TIME_MS = 1000;

function decode(value) {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch (_error) {
    return value;
  }
}

function splitUrl(url) {
  const index = url.indexOf("?");
  return index === -1 ? { query: "" } : { query: url.slice(index + 1) };
}

function parseQuery(query) {
  if (!query) return [];
  return query.split("&").filter(Boolean).map((pair) => {
    const separator = pair.indexOf("=");
    return separator === -1
      ? { key: decode(pair), value: "" }
      : { key: decode(pair.slice(0, separator)), value: decode(pair.slice(separator + 1)) };
  });
}

// Limite do teste de tempo: 3x o tempo observado, arredondado para cima em 100 ms, mínimo 1 s.
function responseTimeLimit(durationMs) {
  return Math.max(MIN_RESPONSE_TIME_MS, Math.ceil((durationMs * 3) / 100) * 100);
}

function tokenVariable(path) {
  const lastKey = path.split(".").pop();
  return /refresh/i.test(lastKey) ? "refreshToken" : "authToken";
}

function describeGroup(group) {
  const times = group.count === 1 ? "1 vez" : `${group.count} vezes`;
  const status = group.sample.status ? `status ${group.sample.status}, ` : "";
  const truncated = group.sample.bodyTruncated ? " O corpo foi cortado no limite de captura." : "";
  return `Capturada ${times} pelo FakeData (${status}${group.sample.durationMs} ms).${truncated}`;
}

function prettyJson(body) {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch (_error) {
    return body;
  }
}

// Prepara cada grupo: aplica o modo de credenciais e define URL base, query e token.
function prepareGroups(groups, { credentialMode = "mask", baseOrigin = "" }) {
  const variables = new Set();
  let usesBaseUrl = false;
  const prepared = groups.map((group) => {
    const request = applyCredentialMode(group.sample, credentialMode);
    (request.sensitive || []).forEach((item) => variables.add(item.variable));
    const useBaseUrl = Boolean(baseOrigin) && group.origin === baseOrigin;
    if (useBaseUrl) usesBaseUrl = true;
    const { query } = splitUrl(request.url);
    const tokenPath = request.tokenPaths && request.tokenPaths[0];
    const token = tokenPath ? { path: tokenPath, variable: tokenVariable(tokenPath) } : null;
    if (token) variables.add(token.variable);
    return {
      group,
      request,
      base: useBaseUrl ? "{{baseUrl}}" : group.origin,
      useBaseUrl,
      query,
      queryParams: parseQuery(query),
      token
    };
  });
  return { prepared, variables: [...variables].sort(), usesBaseUrl };
}

function rawUrl(item) {
  const path = item.group.pathTemplate === "/" ? "" : item.group.pathTemplate;
  return `${item.base}${path}${item.query ? `?${item.query}` : ""}`;
}

function pathSegments(template) {
  return template.split("/").filter(Boolean);
}

// Agrupa os itens de um domínio pela primeira parte do path depois do prefixo comum.
// Com uma parte só (ou nenhuma), a lista fica sem subpastas.
function splitByResource(items) {
  const fixedSegments = items.map((item) => pathSegments(item.group.pathTemplate).filter((segment) => !segment.startsWith(":")));
  let prefix = 0;
  while (fixedSegments.length && fixedSegments.every((segments) => segments.length > prefix + 1 && segments[prefix] === fixedSegments[0][prefix])) {
    prefix += 1;
  }
  const folders = new Map();
  const loose = [];
  items.forEach((item, index) => {
    const resource = fixedSegments[index].length > prefix ? fixedSegments[index][prefix] : "";
    if (!resource) {
      loose.push(item);
      return;
    }
    if (!folders.has(resource)) folders.set(resource, []);
    folders.get(resource).push(item);
  });
  if (folders.size <= 1) return { loose: items, folders: [] };
  return { loose, folders: [...folders.entries()] };
}

function byHost(prepared) {
  const hosts = new Map();
  prepared.forEach((item) => {
    if (!hosts.has(item.group.host)) hosts.set(item.group.host, []);
    hosts.get(item.group.host).push(item);
  });
  return [...hosts.entries()];
}

function requestName(group) {
  return `${group.method} ${group.pathTemplate}`;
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

function postmanUrl(item) {
  const url = { raw: rawUrl(item) };
  if (item.useBaseUrl) {
    url.host = ["{{baseUrl}}"];
  } else {
    const parsed = new URL(item.group.origin);
    url.protocol = parsed.protocol.replace(":", "");
    url.host = parsed.hostname.split(".");
    if (parsed.port) url.port = parsed.port;
  }
  url.path = pathSegments(item.group.pathTemplate);
  if (item.queryParams.length) url.query = item.queryParams;
  if (item.group.pathVariables.length) url.variable = item.group.pathVariables;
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

function postmanItem(item) {
  const request = {
    method: item.request.method,
    header: item.request.headers.map(([key, value]) => ({ key, value, type: "text" })),
    url: postmanUrl(item),
    description: describeGroup(item.group)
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
  const { prepared, variables, usesBaseUrl } = prepareGroups(groups, options);
  const item = byHost(prepared).map(([host, items]) => {
    const { loose, folders } = splitByResource(items);
    return {
      name: host,
      item: [
        ...folders.map(([resource, folderItems]) => ({ name: resource, item: folderItems.map(postmanItem) })),
        ...loose.map(postmanItem)
      ]
    };
  });
  const variable = [
    ...(usesBaseUrl ? [{ key: "baseUrl", value: options.baseOrigin }] : []),
    ...variables.map((key) => ({ key, value: "" }))
  ];
  return {
    info: {
      name: options.name,
      description: "Gerada pelo mapeamento de endpoints do FakeData. Credenciais capturadas viram variáveis vazias: preencha no ambiente antes de rodar.",
      schema: POSTMAN_SCHEMA_URL
    },
    item,
    variable
  };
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

function bruRequest(item, seq) {
  const { request, group } = item;
  const bodyMode = request.formData ? "formdata" : request.body ? request.bodyMode : null;
  const blocks = [
    bruBlock("meta", [`name: ${oneLine(requestName(group))}`, "type: http", `seq: ${seq}`]),
    bruBlock(request.method.toLowerCase(), [`url: ${oneLine(rawUrl(item))}`, `body: ${BRU_BODY_MODES[bodyMode] || "none"}`, "auth: none"])
  ];
  if (item.queryParams.length) blocks.push(bruDictionary("params:query", item.queryParams.map(({ key, value }) => [key, value])));
  if (group.pathVariables.length) blocks.push(bruDictionary("params:path", group.pathVariables.map(({ key, value }) => [key, value])));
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
  blocks.push(bruBlock("docs", [describeGroup(group)]));
  return `${blocks.join("\n\n")}\n`;
}

function bruFiles(items, folder) {
  const used = new Set();
  return items.map((item, index) => {
    let name = bruFileName(item.group);
    for (let suffix = 2; used.has(name); suffix += 1) name = `${bruFileName(item.group)} ${suffix}`;
    used.add(name);
    return { path: `${folder}/${name}.bru`, content: bruRequest(item, index + 1) };
  });
}

/**
 * Collection nativa do Bruno: pasta com bruno.json, environments/FakeData.bru e um .bru por
 * endpoint (pasta por domínio e subpasta por recurso). Para abrir: descompactar e usar
 * "Open Collection" no Bruno.
 * @returns {Array<{path: string, content: string}>}
 */
export function buildBrunoFiles(groups, options) {
  const { prepared, variables, usesBaseUrl } = prepareGroups(groups, options);
  const root = safeFileName(options.name);
  const files = [
    {
      path: `${root}/bruno.json`,
      content: `${JSON.stringify({ version: "1", name: options.name, type: "collection", ignore: ["node_modules", ".git"] }, null, 2)}\n`
    }
  ];
  const environment = [bruDictionary("vars", usesBaseUrl ? [["baseUrl", options.baseOrigin]] : [])];
  if (variables.length) {
    environment.push(["vars:secret [", variables.map((name) => `  ${name}`).join(",\n"), "]"].join("\n"));
  }
  files.push({ path: `${root}/environments/FakeData.bru`, content: `${environment.join("\n")}\n` });

  byHost(prepared).forEach(([host, items]) => {
    const hostFolder = `${root}/${safeFileName(host)}`;
    const { loose, folders } = splitByResource(items);
    folders.forEach(([resource, folderItems]) => files.push(...bruFiles(folderItems, `${hostFolder}/${safeFileName(resource)}`)));
    files.push(...bruFiles(loose, hostFolder));
  });
  return files;
}

// ---------- ZIP (sem compressão) ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((Math.max(date.getFullYear(), 1980) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

/**
 * Empacota arquivos de texto num ZIP "stored" (sem compressão), com nomes em UTF-8.
 * Implementado à mão porque a extensão não tem dependências de runtime.
 * @returns {Uint8Array}
 */
export function createZip(files, date = new Date()) {
  const encoder = new TextEncoder();
  const { time, day } = dosDateTime(date);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  files.forEach((file) => {
    const name = encoder.encode(file.path);
    const data = encoder.encode(file.content);
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // versão necessária: 2.0
    local.setUint16(6, 0x0800, true); // nomes em UTF-8
    local.setUint16(8, 0, true); // sem compressão
    local.setUint16(10, time, true);
    local.setUint16(12, day, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    localParts.push(new Uint8Array(local.buffer), name, data);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint16(10, 0, true);
    central.setUint16(12, time, true);
    central.setUint16(14, day, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    centralParts.push(new Uint8Array(central.buffer), name);

    offset += 30 + name.length + data.length;
  });

  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  const parts = [...localParts, ...centralParts, new Uint8Array(end.buffer)];
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let position = 0;
  parts.forEach((part) => {
    output.set(part, position);
    position += part.length;
  });
  return output;
}
