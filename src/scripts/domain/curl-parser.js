// Interpreta um comando cURL (o que o próprio FakeData gera e o formato comum copiado do
// DevTools/terminal) e devolve a requisição: método, URL, headers, corpo ou formulário.
// Lógica pura, sem acesso a chrome.* nem ao DOM. Não executa nada: só lê o texto como o
// shell (bash) leria e recusa o que mudaria a semântica sem dar para representar
// (expansões do shell, leitura de arquivo, opção desconhecida).

const SHELL_OPERATORS = "|;&<>`";

// Opções sem valor que não mudam a requisição (saída, TLS, redirecionamento, log).
const IGNORED_FLAGS_LONG = new Set([
  "globoff", "compressed", "silent", "show-error", "location", "insecure", "include", "verbose",
  "http1.1", "http2", "no-buffer", "fail", "progress-bar"
]);
const IGNORED_FLAGS_SHORT = new Set(["g", "s", "S", "L", "k", "i", "v", "N", "f", "#"]);
// Opções com valor que não mudam a requisição.
const IGNORED_WITH_VALUE_LONG = new Set(["output", "max-time", "connect-timeout", "retry"]);
const IGNORED_WITH_VALUE_SHORT = new Set(["o", "m"]);

// Opções com valor, pelo nome longo; a letra curta aponta para o mesmo nome.
const SHORT_WITH_VALUE = { X: "request", H: "header", d: "data", F: "form", u: "user", A: "user-agent", e: "referer", b: "cookie" };
const LONG_WITH_VALUE = new Set([
  "request", "header", "data", "data-raw", "data-binary", "data-ascii", "form", "form-string",
  "url", "user", "user-agent", "referer", "cookie"
]);

class CurlError extends Error {}

function fail(message) {
  throw new CurlError(message);
}

// Escapes de $'...' (ANSI-C) que o "Copiar como cURL (bash)" do Chrome usa.
const ANSI_ESCAPES = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', a: "\x07", b: "\b", e: "\x1b", f: "\f", v: "\v", "?": "?" };

function readAnsiC(src, start) {
  let value = "";
  let index = start;
  while (index < src.length) {
    const char = src[index];
    if (char === "'") return { value, end: index + 1 };
    if (char !== "\\") {
      value += char;
      index += 1;
      continue;
    }
    const next = src[index + 1];
    if (next === undefined) break;
    if (next === "x" || next === "u" || next === "U") {
      const max = next === "x" ? 2 : next === "u" ? 4 : 8;
      const hex = src.slice(index + 2, index + 2 + max).match(/^[0-9a-fA-F]+/);
      if (hex) {
        value += String.fromCodePoint(parseInt(hex[0], 16));
        index += 2 + hex[0].length;
        continue;
      }
    }
    if (/[0-7]/.test(next)) {
      const octal = src.slice(index + 1, index + 4).match(/^[0-7]{1,3}/)[0];
      value += String.fromCharCode(parseInt(octal, 8));
      index += 1 + octal.length;
      continue;
    }
    value += next in ANSI_ESCAPES ? ANSI_ESCAPES[next] : `\\${next}`;
    index += 2;
  }
  return fail("Aspas $'...' sem fechar.");
}

/** Quebra o texto em argumentos como o bash faria (sem expandir nada). */
function tokenize(text) {
  const src = String(text).replace(/\r\n?/g, "\n");
  const tokens = [];
  let current = null;
  let index = 0;
  const append = (value) => {
    current = (current === null ? "" : current) + value;
  };
  while (index < src.length) {
    const char = src[index];
    if (char === "\\") {
      const next = src[index + 1];
      if (next === undefined) fail("Barra invertida no fim do comando.");
      // Barra + quebra de linha é continuação: some.
      if (next !== "\n") append(next);
      index += 2;
      continue;
    }
    if (char === " " || char === "\t" || char === "\n") {
      if (current !== null) tokens.push(current);
      current = null;
      index += 1;
      continue;
    }
    if (char === "'") {
      const end = src.indexOf("'", index + 1);
      if (end === -1) fail("Aspas simples sem fechar.");
      append(src.slice(index + 1, end));
      index = end + 1;
      continue;
    }
    if (char === "$" && src[index + 1] === "'") {
      const { value, end } = readAnsiC(src, index + 2);
      append(value);
      index = end;
      continue;
    }
    if (char === '"') {
      let value = "";
      let cursor = index + 1;
      let closed = false;
      while (cursor < src.length) {
        const inner = src[cursor];
        if (inner === '"') {
          closed = true;
          break;
        }
        if (inner === "\\" && cursor + 1 < src.length && '$`"\\\n'.includes(src[cursor + 1])) {
          if (src[cursor + 1] !== "\n") value += src[cursor + 1];
          cursor += 2;
          continue;
        }
        if (inner === "$" || inner === "`") fail("O cURL usa expansão do shell ($ ou crase entre aspas duplas): troque por aspas simples ou escreva o valor.");
        value += inner;
        cursor += 1;
      }
      if (!closed) fail("Aspas duplas sem fechar.");
      append(value);
      index = cursor + 1;
      continue;
    }
    if (char === "$") fail("O cURL usa expansão do shell ($): coloque o valor entre aspas simples.");
    if (SHELL_OPERATORS.includes(char)) fail(`Caractere de shell não suportado fora de aspas: ${char}`);
    append(char);
    index += 1;
  }
  if (current !== null) tokens.push(current);
  return tokens;
}

function utf8Base64(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function parseHeader(value) {
  const separator = value.indexOf(":");
  const name = separator === -1 ? "" : value.slice(0, separator).trim();
  if (!name || /\s/.test(name)) fail(`Header inválido (use "Nome: valor"): ${value}`);
  return [name, value.slice(separator + 1).trim()];
}

function parseFormField(value, literal) {
  const separator = value.indexOf("=");
  if (separator <= 0) fail(`Campo de formulário inválido (use nome=valor): ${value}`);
  const key = value.slice(0, separator);
  const fieldValue = value.slice(separator + 1);
  if (!literal && fieldValue.startsWith("@")) return { key, value: fieldValue.slice(1), type: "file" };
  if (!literal && fieldValue.startsWith("<")) fail(`O campo ${key} lê o conteúdo de um arquivo (<), o que não dá para exportar: escreva o valor.`);
  return { key, value: fieldValue, type: "text" };
}

function validateUrl(value) {
  if (!/^https?:\/\//i.test(value)) fail("A URL precisa começar com http:// ou https://.");
  try {
    new URL(value);
  } catch (_error) {
    fail(`URL inválida: ${value}`);
  }
  return value;
}

/**
 * Interpreta o cURL. Cobre -X/--request, URL (posicional ou --url), -H/--header,
 * -d/--data/--data-raw/--data-binary/--data-ascii, -F/--form/--form-string, -u/--user, -A, -e,
 * -b (cookie em texto), -I/--head e ignora o que não muda a requisição (--globoff,
 * --compressed, -s, -L, -k…). Sem -X: POST com corpo/formulário, HEAD com -I, senão GET.
 * @param {string} text comando cURL (pode ter continuações com \ e quebras de linha)
 * @returns {{ok: true, request: {method: string, url: string, headers: Array<[string, string]>, body: string|null, formData: Array<{key: string, value: string, type: "text"|"file"}>|null}} | {ok: false, error: string}}
 */
export function parseCurl(text) {
  try {
    return { ok: true, request: parseTokens(tokenize(text)) };
  } catch (error) {
    if (error instanceof CurlError) return { ok: false, error: error.message };
    throw error;
  }
}

function parseTokens(tokens) {
  if (!tokens.length) fail("Comando vazio: cole ou escreva um cURL.");
  if (!/^curl(\.exe)?$/i.test(tokens[0])) fail("O comando precisa começar com curl.");
  let method = "";
  let head = false;
  const urls = [];
  const headers = [];
  const data = [];
  let formData = null;
  let onlyUrls = false;

  const apply = (name, value) => {
    switch (name) {
      case "request":
        if (!/^[A-Za-z]+$/.test(value)) fail(`Método inválido: ${value}`);
        method = value.toUpperCase();
        break;
      case "header":
        headers.push(parseHeader(value));
        break;
      case "data":
      case "data-binary":
      case "data-ascii":
        if (value.startsWith("@")) fail(`O corpo é lido de um arquivo (${value}), o que não dá para exportar: use --data-raw com o conteúdo.`);
        data.push(value);
        break;
      case "data-raw":
        data.push(value);
        break;
      case "form":
      case "form-string":
        formData = formData || [];
        formData.push(parseFormField(value, name === "form-string"));
        break;
      case "url":
        urls.push(value);
        break;
      case "user":
        if (!value.includes(":")) fail("-u precisa de usuario:senha (sem a senha o curl pediria no terminal).");
        headers.push(["Authorization", `Basic ${utf8Base64(value)}`]);
        break;
      case "user-agent":
        headers.push(["User-Agent", value]);
        break;
      case "referer":
        headers.push(["Referer", value]);
        break;
      case "cookie":
        if (!value.includes("=")) fail(`-b ${value} lê um arquivo de cookies, o que não dá para exportar: escreva nome=valor.`);
        headers.push(["Cookie", value]);
        break;
      default:
        break;
    }
  };

  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    const takeValue = (label) => {
      index += 1;
      if (index >= tokens.length) fail(`${label} precisa de um valor.`);
      return tokens[index];
    };
    if (onlyUrls || !token.startsWith("-") || token === "-") {
      urls.push(token);
      continue;
    }
    if (token === "--") {
      onlyUrls = true;
      continue;
    }
    if (token.startsWith("--")) {
      const equals = token.indexOf("=");
      const name = (equals === -1 ? token.slice(2) : token.slice(2, equals)).toLowerCase();
      const inline = equals === -1 ? null : token.slice(equals + 1);
      if (LONG_WITH_VALUE.has(name)) {
        apply(name, inline !== null ? inline : takeValue(`--${name}`));
      } else if (IGNORED_WITH_VALUE_LONG.has(name)) {
        if (inline === null) takeValue(`--${name}`);
      } else if (name === "head" && inline === null) {
        head = true;
      } else if (IGNORED_FLAGS_LONG.has(name) && inline === null) {
        // Não muda a requisição.
      } else {
        fail(`Opção não suportada: --${name}`);
      }
      continue;
    }
    const letter = token[1];
    const rest = token.slice(2);
    if (SHORT_WITH_VALUE[letter]) {
      apply(SHORT_WITH_VALUE[letter], rest || takeValue(`-${letter}`));
    } else if (IGNORED_WITH_VALUE_SHORT.has(letter)) {
      if (!rest) takeValue(`-${letter}`);
    } else {
      // Flags juntas (-sSL): todas precisam ser conhecidas.
      [...token.slice(1)].forEach((flag) => {
        if (flag === "I") head = true;
        else if (!IGNORED_FLAGS_SHORT.has(flag)) fail(`Opção não suportada: -${flag}`);
      });
    }
  }

  if (!urls.length) fail("O cURL está sem URL.");
  if (urls.length > 1) fail("O cURL tem mais de uma URL: deixe só uma.");
  if (data.length && formData) fail("Não dá para misturar corpo (-d/--data) e formulário (-F/--form) na mesma requisição.");
  const url = validateUrl(urls[0]);
  const hasBody = data.length > 0 || Boolean(formData);
  return {
    method: method || (head ? "HEAD" : hasBody ? "POST" : "GET"),
    url,
    headers,
    body: data.length ? data.join("&") : null,
    formData
  };
}
