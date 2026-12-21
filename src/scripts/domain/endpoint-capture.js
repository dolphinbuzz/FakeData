// Mapeamento de endpoints: validação, mascaramento, filtro, agrupamento e cURL das
// requisições capturadas na página. Lógica pura, sem acesso a chrome.* nem ao DOM.
//
// O registro bruto vem da página (endpoint-recorder.js, no mundo MAIN), então é tratado
// como entrada não confiável: tudo é validado e limitado antes de ir para o storage.

// Chaves em chrome.storage.session (some ao fechar o navegador).
export const ENDPOINT_SESSION_KEY = "fakedata-endpoint-mapping";
export const ENDPOINT_REQUEST_PREFIX = "fakedata-endpoint-request:";
// Contador de requisições gravadas na sessão inteira (todas as páginas).
export const ENDPOINT_COUNT_KEY = "fakedata-endpoint-count";
// IDs dos content scripts registrados enquanto o mapeamento está ativo.
export const ENDPOINT_SCRIPT_IDS = Object.freeze({
  recorder: "fakedata-endpoint-recorder",
  collector: "fakedata-endpoint-collector"
});
// Limites: corpo guardado (caracteres), requisições por página carregada e na sessão inteira.
// 500 x 16 KB fica abaixo da cota de 10 MB do chrome.storage.session.
export const BODY_LIMIT = 16 * 1024;
export const MAX_REQUESTS_PER_PAGE = 200;
export const MAX_TOTAL_REQUESTS = 500;

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const MAX_URL_LENGTH = 8192;
const MAX_HEADERS = 100;
const MAX_FORM_FIELDS = 200;
const MAX_TOKEN_PATHS = 5;
const TOKEN_PATH_PATTERN = /^[A-Za-z_$][\w$-]*(\.[A-Za-z_$][\w$-]*){0,4}$/;

// Headers com tratamento próprio; os demais sensíveis viram {{nomeEmCamelCase}}.
const NAMED_HEADER_VARIABLES = {
  cookie: "cookie",
  "set-cookie": "setCookie",
  "proxy-authorization": "proxyAuthorization",
  "x-api-key": "apiKey",
  "api-key": "apiKey",
  apikey: "apiKey"
};
const SENSITIVE_HEADER_PATTERN = /token|secret|session|csrf|xsrf|api[-_]?key|auth|signature|passw/i;
// Nomes de campo (query, corpo JSON, formulário) que guardam credenciais.
const SENSITIVE_FIELD_PATTERN = /pass(word|wd)?$|senha|secret|token|api[-_]?key|^key$|signature|^sig$|^auth$|authorization|^jwt$|^session(_?id)?$|^sid$|credential/i;

const STATIC_EXTENSIONS = /\.(js|mjs|css|map|png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|ogg|pdf|wasm)$/i;
// Serviços de analytics, anúncios e monitoramento mais comuns.
const ANALYTICS_HOSTS = [
  "google-analytics.com", "analytics.google.com", "googletagmanager.com", "doubleclick.net",
  "googlesyndication.com", "googleadservices.com", "facebook.com", "facebook.net", "connect.facebook.net",
  "hotjar.com", "hotjar.io", "segment.io", "segment.com", "mixpanel.com", "clarity.ms", "bing.com",
  "amplitude.com", "heapanalytics.com", "fullstory.com", "newrelic.com", "nr-data.net",
  "browser-intake-datadoghq.com", "sentry.io", "intercom.io", "tiktok.com", "linkedin.com",
  "ads-twitter.com", "yandex.ru", "matomo.cloud", "plausible.io", "posthog.com", "logrocket.io"
];

const isString = (value) => typeof value === "string";

// "X-CSRF-Token" → "xCsrfToken"; "client_secret" → "clientSecret"; "apiKey" → "apiKey".
export function toVariableName(name) {
  const parts = String(name).split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!parts.length) return "value";
  return parts.map((part, index) => {
    const normalized = part === part.toUpperCase() ? part.toLowerCase() : part;
    return index === 0
      ? normalized.charAt(0).toLowerCase() + normalized.slice(1)
      : normalized.charAt(0).toUpperCase() + normalized.slice(1);
  }).join("");
}

function headerPlaceholder(name, value) {
  const lower = name.toLowerCase();
  if (lower === "authorization") {
    if (/^bearer\s/i.test(value)) return { value: "Bearer {{authToken}}", variable: "authToken" };
    if (/^basic\s/i.test(value)) return { value: "Basic {{basicAuth}}", variable: "basicAuth" };
    return { value: "{{authorization}}", variable: "authorization" };
  }
  const named = NAMED_HEADER_VARIABLES[lower];
  if (named) return { value: `{{${named}}}`, variable: named };
  if (SENSITIVE_HEADER_PATTERN.test(lower)) {
    const variable = toVariableName(name);
    return { value: `{{${variable}}}`, variable };
  }
  return null;
}

function isSensitiveField(name) {
  return SENSITIVE_FIELD_PATTERN.test(String(name));
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch (_error) {
    return value;
  }
}

// Mascara pares "nome=valor" (query ou urlencoded) sem reescrever a codificação original.
function maskPairs(text, location, sensitive) {
  if (!text) return text;
  return text.split("&").map((pair) => {
    const separator = pair.indexOf("=");
    const rawName = separator === -1 ? pair : pair.slice(0, separator);
    const name = safeDecode(rawName);
    if (!name || !isSensitiveField(name)) return pair;
    const variable = toVariableName(name);
    sensitive.push({ location, name, variable });
    return `${rawName}={{${variable}}}`;
  }).join("&");
}

function maskJson(value, sensitive) {
  if (Array.isArray(value)) return value.map((item) => maskJson(item, sensitive));
  if (!value || typeof value !== "object") return value;
  const result = {};
  Object.keys(value).forEach((key) => {
    const item = value[key];
    if (isSensitiveField(key) && (item === null || typeof item !== "object")) {
      const variable = toVariableName(key);
      sensitive.push({ location: "body", name: key, variable });
      result[key] = `{{${variable}}}`;
      return;
    }
    result[key] = maskJson(item, sensitive);
  });
  return result;
}

// Corpo que não deu para interpretar (ex.: JSON truncado): mascara "chave": "valor" por regex.
function maskLooseText(text, sensitive) {
  return text.replace(/"([^"\\]{1,100})"(\s*:\s*)"(?:[^"\\]|\\.)*"/g, (match, key, colon) => {
    if (!isSensitiveField(key)) return match;
    const variable = toVariableName(key);
    sensitive.push({ location: "body", name: key, variable });
    return `"${key}"${colon}"{{${variable}}}"`;
  });
}

function findHeader(headers, name) {
  const found = headers.find(([key]) => key.toLowerCase() === name);
  return found ? found[1] : "";
}

function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (_error) {
    return { ok: false };
  }
}

function sanitizeBody(body, contentType, truncated, sensitive) {
  const looksJson = /json/i.test(contentType) || /^\s*[[{]/.test(body);
  if (looksJson && !truncated) {
    const parsed = parseJson(body);
    if (parsed.ok && parsed.value && typeof parsed.value === "object") {
      return { body: JSON.stringify(maskJson(parsed.value, sensitive)), bodyMode: "json" };
    }
  }
  if (/x-www-form-urlencoded/i.test(contentType)) {
    return { body: maskPairs(body, "body", sensitive), bodyMode: "urlencoded" };
  }
  return { body: maskLooseText(body, sensitive), bodyMode: "text" };
}

function sanitizeUrl(value, sensitive) {
  if (!isString(value) || value.length > MAX_URL_LENGTH) return null;
  let parsed;
  try {
    parsed = new URL(value);
  } catch (_error) {
    return null;
  }
  if (!/^https?:$/.test(parsed.protocol)) return null;
  const query = parsed.search ? maskPairs(parsed.search.slice(1), "query", sensitive) : "";
  // Sem usuário/senha embutidos e sem fragmento (#), que não vai ao servidor.
  return `${parsed.origin}${parsed.pathname}${query ? `?${query}` : ""}`;
}

function validHeaders(headers) {
  return Array.isArray(headers) && headers.length <= MAX_HEADERS && headers.every((header) =>
    Array.isArray(header) && header.length === 2 && isString(header[0]) && isString(header[1]) &&
    header[0].length > 0 && header[0].length <= 256 && header[1].length <= MAX_URL_LENGTH
  );
}

function validFormData(formData) {
  return Array.isArray(formData) && formData.length <= MAX_FORM_FIELDS && formData.every((field) =>
    field && isString(field.key) && isString(field.value) && field.key.length <= 256 &&
    field.value.length <= BODY_LIMIT && (field.type === "text" || field.type === "file")
  );
}

function toNonNegativeInteger(value, max) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.min(Math.round(number), max) : 0;
}

/**
 * Valida o registro bruto vindo da página e troca credenciais por {{variáveis}}.
 * Os valores reais de tokens, cookies e senhas nunca saem desta função.
 * @returns {object|null} registro seguro para guardar, ou null se o formato for inválido
 */
export function sanitizeCapturedRequest(rawRequest) {
  if (!rawRequest || typeof rawRequest !== "object") return null;
  const type = rawRequest.type;
  if (type !== "fetch" && type !== "xhr") return null;
  const method = isString(rawRequest.method) ? rawRequest.method.toUpperCase() : "";
  if (!METHODS.includes(method)) return null;
  const rawHeaders = rawRequest.headers == null ? [] : rawRequest.headers;
  if (!validHeaders(rawHeaders)) return null;
  if (rawRequest.body != null && !isString(rawRequest.body)) return null;
  if (rawRequest.formData != null && !validFormData(rawRequest.formData)) return null;

  const sensitive = [];
  const url = sanitizeUrl(rawRequest.url, sensitive);
  if (!url) return null;

  const headers = rawHeaders.map(([name, value]) => {
    const placeholder = headerPlaceholder(name, value);
    if (!placeholder) return [name, value];
    sensitive.push({ location: "header", name, variable: placeholder.variable });
    return [name, placeholder.value];
  });

  let body = null;
  let bodyMode = null;
  let bodyTruncated = false;
  let formData = null;
  if (rawRequest.formData != null) {
    bodyMode = "formdata";
    formData = rawRequest.formData.map(({ key, value, type: fieldType }) => {
      if (fieldType === "text" && isSensitiveField(key)) {
        const variable = toVariableName(key);
        sensitive.push({ location: "body", name: key, variable });
        return { key, value: `{{${variable}}}`, type: fieldType };
      }
      return { key, value, type: fieldType };
    });
  } else if (isString(rawRequest.body) && rawRequest.body.length) {
    bodyTruncated = rawRequest.body.length > BODY_LIMIT || rawRequest.bodyTruncated === true;
    const limited = rawRequest.body.slice(0, BODY_LIMIT);
    ({ body, bodyMode } = sanitizeBody(limited, findHeader(headers, "content-type"), bodyTruncated, sensitive));
  }

  const tokenPaths = Array.isArray(rawRequest.tokenPaths)
    ? rawRequest.tokenPaths.filter((path) => isString(path) && path.length <= 100 && TOKEN_PATH_PATTERN.test(path)).slice(0, MAX_TOKEN_PATHS)
    : [];

  return {
    type,
    method,
    url,
    headers,
    body,
    bodyMode,
    bodyTruncated,
    formData,
    status: toNonNegativeInteger(rawRequest.status, 999),
    durationMs: toNonNegativeInteger(rawRequest.durationMs, 3600000),
    responseContentType: isString(rawRequest.responseContentType) ? rawRequest.responseContentType.slice(0, 200) : "",
    tokenPaths,
    sensitive
  };
}

function isAnalyticsHost(hostname) {
  return ANALYTICS_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

/**
 * Filtra o que entra na collection. Por padrão ignora arquivos estáticos e analytics.
 * A captura já é só de XHR/fetch (imagens, scripts e CSS carregados por tag não passam).
 */
export function filterRequests(requests, { ignoreStatic = true, ignoreAnalytics = true, sameOriginOnly = false, origin = "" } = {}) {
  return (requests || []).filter((request) => {
    let parsed;
    try {
      parsed = new URL(request.url);
    } catch (_error) {
      return false;
    }
    if (ignoreStatic && STATIC_EXTENSIONS.test(parsed.pathname)) return false;
    if (ignoreAnalytics && isAnalyticsHost(parsed.hostname)) return false;
    if (sameOriginOnly && origin && parsed.origin !== origin) return false;
    return true;
  });
}

function isDynamicSegment(segment) {
  const decoded = safeDecode(segment);
  return /^\d+$/.test(decoded) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decoded) ||
    /^[0-9a-f]{16,}$/i.test(decoded) ||
    (decoded.length >= 20 && /\d/.test(decoded) && /^[\w-]+$/.test(decoded));
}

function singular(word) {
  if (/ies$/i.test(word) && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/s$/i.test(word) && !/ss$/i.test(word) && word.length > 3) return word.slice(0, -1);
  return word;
}

/**
 * Troca segmentos dinâmicos do path (números, UUIDs, hashes) por variáveis no estilo
 * Postman/Bruno (`:userId`), para agrupar chamadas iguais com ids diferentes.
 */
export function normalizePath(pathname) {
  const segments = String(pathname || "/").split("/");
  const variables = [];
  const used = new Set();
  let previous = "";
  const template = segments.map((segment) => {
    if (!segment || !isDynamicSegment(segment)) {
      if (segment) previous = segment;
      return segment;
    }
    const base = /^[A-Za-z][\w-]*$/.test(previous) ? `${toVariableName(singular(previous))}Id` : "id";
    let key = base;
    for (let index = 2; used.has(key); index += 1) key = `${base}${index}`;
    used.add(key);
    variables.push({ key, value: safeDecode(segment) });
    previous = "";
    return `:${key}`;
  }).join("/");
  return { template: template || "/", variables };
}

/**
 * Agrupa por método + origem + path normalizado, evitando duplicatas da mesma chamada.
 * Ordena por host, path e método. Cada grupo guarda uma amostra (a primeira, ou a primeira
 * com token na resposta) e os ids de todas as capturas.
 */
export function groupRequests(requests) {
  const groups = new Map();
  (requests || []).forEach((request) => {
    let parsed;
    try {
      parsed = new URL(request.url);
    } catch (_error) {
      return;
    }
    const { template, variables } = normalizePath(parsed.pathname);
    const key = `${request.method} ${parsed.origin}${template}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
      existing.ids.push(request.id);
      if (!existing.sample.tokenPaths.length && request.tokenPaths && request.tokenPaths.length) {
        existing.sample = request;
        existing.pathVariables = variables;
      }
      return;
    }
    groups.set(key, {
      key,
      method: request.method,
      origin: parsed.origin,
      host: parsed.host,
      pathTemplate: template,
      pathVariables: variables,
      count: 1,
      ids: [request.id],
      sample: request
    });
  });
  return [...groups.values()].sort((a, b) =>
    a.host.localeCompare(b.host) ||
    a.pathTemplate.localeCompare(b.pathTemplate) ||
    METHODS.indexOf(a.method) - METHODS.indexOf(b.method)
  );
}

function removeSensitiveJson(value, names) {
  if (Array.isArray(value)) return value.map((item) => removeSensitiveJson(item, names));
  if (!value || typeof value !== "object") return value;
  const result = {};
  Object.keys(value).forEach((key) => {
    result[key] = names.has(key) && (value[key] === null || typeof value[key] !== "object")
      ? ""
      : removeSensitiveJson(value[key], names);
  });
  return result;
}

function removePairs(text, names, dropPair) {
  return text.split("&").filter((pair) => {
    const name = safeDecode(pair.split("=")[0]);
    return !(dropPair && names.has(name));
  }).map((pair) => {
    const rawName = pair.split("=")[0];
    return names.has(safeDecode(rawName)) ? `${rawName}=` : pair;
  }).join("&");
}

/**
 * "mask" mantém os placeholders {{variável}}; "remove" tira headers e parâmetros de query
 * sensíveis e deixa vazios os campos sensíveis do corpo (sem mudar a estrutura).
 */
export function applyCredentialMode(request, mode) {
  if (mode !== "remove" || !request.sensitive || !request.sensitive.length) return request;
  const byLocation = (location) => new Set(request.sensitive.filter((item) => item.location === location).map((item) => item.name));
  const headerNames = byLocation("header");
  const queryNames = byLocation("query");
  const bodyNames = byLocation("body");

  const [base, query = ""] = request.url.split(/\?(.*)/s);
  const cleanQuery = query ? removePairs(query, queryNames, true) : "";
  const result = {
    ...request,
    url: cleanQuery ? `${base}?${cleanQuery}` : base,
    headers: request.headers.filter(([name]) => !headerNames.has(name)),
    sensitive: []
  };
  if (request.formData) {
    result.formData = request.formData.map((field) => (bodyNames.has(field.key) && field.type === "text" ? { ...field, value: "" } : field));
  } else if (request.body && bodyNames.size) {
    if (request.bodyMode === "json") {
      result.body = JSON.stringify(removeSensitiveJson(JSON.parse(request.body), bodyNames));
    } else if (request.bodyMode === "urlencoded") {
      result.body = removePairs(request.body, bodyNames, false);
    } else {
      result.body = request.body.replace(/"([^"\\]{1,100})"(\s*:\s*)"\{\{[\w]+\}\}"/g, (match, key, colon) => (bodyNames.has(key) ? `"${key}"${colon}""` : match));
    }
  }
  return result;
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

/**
 * Monta o cURL da requisição (com as credenciais já mascaradas ou removidas). Tudo vai entre
 * aspas simples (o shell não expande $, crases nem quebras de linha). Com {{variável}} ou
 * colchetes na URL liga --globoff, senão o curl trata {} e [] como padrão de várias URLs.
 */
export function buildCurl(request, credentialMode = "mask") {
  const item = applyCredentialMode(request, credentialMode);
  const globoff = /[{}[\]]/.test(item.url) ? " --globoff" : "";
  const method = item.method === "GET" ? "" : ` -X ${item.method}`;
  const parts = [`curl${globoff}${method} ${shellQuote(item.url)}`];
  item.headers.forEach(([name, value]) => parts.push(`  -H ${shellQuote(`${name}: ${value}`)}`));
  if (item.formData) {
    // Em --form o curl lê "@arquivo" e "<arquivo"; campo de texto vai em --form-string.
    item.formData.forEach((field) => parts.push(field.type === "file"
      ? `  --form ${shellQuote(`${field.key}=@${field.value}`)}`
      : `  --form-string ${shellQuote(`${field.key}=${field.value}`)}`));
  } else if (item.body) {
    parts.push(`  --data-raw ${shellQuote(item.body)}`);
  }
  return parts.join(" \\\n");
}
