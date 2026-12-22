// Peças seguras para gerar código-fonte a partir de dados da página (seletores, rótulos,
// URLs e nomes de mapeamento NÃO são confiáveis, e o arquivo gerado roda no CI do usuário).
// Usado pelos adaptadores de domain/page-object-export.js. Lógica pura, sem DOM nem chrome.*.
//
// Regras (ADR 020):
// - string sempre por JSON.stringify (nunca template literal), com U+2028/U+2029 escapados;
// - identificador só da allowlist [A-Za-z_][A-Za-z0-9_]*, deduplicado e fugindo de palavras reservadas;
// - comentário sem quebra de linha nem "*/".

const MAX_IDENTIFIER_LENGTH = 60;
const MAX_COMMENT_LENGTH = 200;
export const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Palavras reservadas de JavaScript e TypeScript (e nomes que confundem quem lê o código).
// Adaptadores de outras linguagens somam as suas pela opção `reserved`.
const JS_TS_RESERVED = [
  "abstract", "any", "arguments", "as", "async", "await", "boolean", "break", "case", "catch", "class",
  "const", "constructor", "continue", "debugger", "declare", "default", "delete", "do", "else", "enum",
  "eval", "export", "extends", "false", "finally", "for", "from", "function", "get", "global", "if",
  "implements", "import", "in", "infer", "instanceof", "interface", "is", "keyof", "let", "module",
  "namespace", "never", "new", "null", "number", "object", "of", "package", "private", "protected",
  "prototype", "public", "readonly", "require", "return", "set", "static", "string", "super", "switch",
  "symbol", "this", "throw", "true", "try", "type", "typeof", "undefined", "unique", "unknown", "var",
  "void", "while", "with", "yield", "NaN", "Infinity"
];

// Literal de string válido em JavaScript, TypeScript e JSON. JSON.stringify escapa aspas,
// barra invertida e controles; U+2028/U+2029 são escapados à parte (quebram linha em editores
// e em JavaScript antigo). Crase e "${" ficam inertes dentro de aspas duplas.
export function stringLiteral(value) {
  return JSON.stringify(String(value ?? ""))
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

// Texto para comentário de linha: sem quebra de linha (nem as Unicode), sem caracteres de
// controle, sem "*/" (por segurança também em comentário de bloco) e com tamanho limitado.
export function sanitizeComment(text) {
  const oneLine = String(text ?? "").replace(/[\r\n\u2028\u2029\u0085]+/g, " ");
  let clean = Array.from(oneLine, (char) => {
    const code = char.charCodeAt(0);
    return code < 32 || code === 127 ? " " : char;
  }).join("");
  while (clean.includes("*/")) clean = clean.replace(/\*\//g, "* /");
  clean = clean.trim();
  return clean.length > MAX_COMMENT_LENGTH ? `${clean.slice(0, MAX_COMMENT_LENGTH - 1)}…` : clean;
}

// Palavras ASCII do texto: sem acento (NFKD também abre "ª" em "a") e sem símbolos.
function words(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

const capitalize = (word) => word.charAt(0).toUpperCase() + word.slice(1);

export function toCamelIdentifier(text) {
  const [first = "", ...rest] = words(text);
  return (first.toLowerCase() + rest.map(capitalize).join("")).slice(0, MAX_IDENTIFIER_LENGTH);
}

export function toPascalIdentifier(text) {
  return words(text).map(capitalize).join("").slice(0, MAX_IDENTIFIER_LENGTH);
}

/**
 * Registro de identificadores de um escopo (campos de uma classe, classes de uma exportação).
 * `take(texto, fallback)` devolve um identificador da allowlist, único no registro e estável:
 * o mesmo texto na mesma ordem dá sempre o mesmo resultado.
 * - começa com dígito: ganha o fallback na frente (2ª via -> campo2AVia);
 * - palavra reservada: ganha "_" no fim (class -> class_);
 * - repetido: ganha 2, 3… (nome, nome2, nome3).
 */
export function createIdentifierRegistry({ reserved = [], style = "camel" } = {}) {
  const blocked = new Set([...JS_TS_RESERVED, ...reserved]);
  const taken = new Set();
  const convert = style === "pascal" ? toPascalIdentifier : toCamelIdentifier;

  function take(text, fallback) {
    const safeFallback = convert(fallback) || (style === "pascal" ? "Item" : "item");
    let base = convert(text) || safeFallback;
    if (/^[0-9]/.test(base)) base = `${safeFallback}${base}`;
    if (blocked.has(base)) base = `${base}_`;
    let identifier = base;
    for (let suffix = 2; taken.has(identifier) || blocked.has(identifier); suffix += 1) identifier = `${base}${suffix}`;
    // Defesa extra: nada fora da allowlist sai daqui, mesmo que as regras acima mudem.
    if (!IDENTIFIER_PATTERN.test(identifier)) throw new Error(`Identificador inválido gerado: ${identifier}`);
    taken.add(identifier);
    return identifier;
  }

  return { take };
}
