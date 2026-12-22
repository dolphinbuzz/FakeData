// Serializador YAML mínimo, só para o que o Swagger exportado usa: objetos, listas, textos,
// números, booleanos e null. Na dúvida o texto sai entre aspas duplas com os escapes do JSON,
// que também são válidos em YAML: nada vindo da página consegue mudar a estrutura do arquivo.

// Palavras que algum leitor (YAML 1.1 ou 1.2) entende como booleano, null ou número.
const RESERVED = /^(true|false|yes|no|on|off|y|n|null|nan|inf)$/i;
const PLAIN = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9 _.,()/-]*$/;
// Chave simples (na mesma linha do ":") tem no máximo 1024 caracteres.
const MAX_SIMPLE_KEY = 500;

function unicodeEscape(char) {
  return `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`;
}

function quote(text) {
  return JSON.stringify(text).replace(/[\u007f-\u009f\u2028\u2029\ufeff\ufffe\uffff]/g, unicodeEscape);
}

// Surrogate solto não existe em YAML nem em UTF-8.
function wellFormed(text) {
  return text.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd");
}

function scalarText(value) {
  const text = wellFormed(value);
  return PLAIN.test(text) && !text.endsWith(" ") && !RESERVED.test(text) ? text : quote(text);
}

// Texto de várias linhas que cabe num bloco literal (|-) sem perder nada.
function isBlockText(text) {
  return text.includes("\n") && !/^\s|\n$|[^\n\u0020-\u007e\u00a0-\ud7ff\ue000-\ufefe\uff00-\ufffd]|[\u2028\u2029]/.test(text) &&
    text.split("\n").every((line) => !/^(---|\.\.\.)/.test(line) && !/ $/.test(line));
}

function isEmpty(value) {
  return Array.isArray(value) ? value.length === 0 : Object.keys(value).length === 0;
}

function keyText(key) {
  const text = scalarText(key);
  return text.length > MAX_SIMPLE_KEY ? `? ${quote(wellFormed(key))}\n` : text;
}

// Linhas de um valor. `inline` cabe depois de "chave:" ou "-"; `block` vai nas linhas abaixo.
function render(value) {
  if (typeof value === "string") {
    if (isBlockText(value)) return { inline: "|-", block: value.split("\n") };
    return { inline: scalarText(value) };
  }
  if (value === null || typeof value !== "object") return { inline: String(value ?? null) };
  if (isEmpty(value)) return { inline: Array.isArray(value) ? "[]" : "{}" };
  return { block: Array.isArray(value) ? listLines(value) : mapLines(value) };
}

const indent = (lines) => lines.map((line) => (line ? `  ${line}` : ""));

function mapLines(value) {
  return Object.keys(value).filter((key) => value[key] !== undefined).flatMap((key) => {
    const { inline, block } = render(value[key]);
    const name = keyText(key);
    const head = name.endsWith("\n") ? [name.trimEnd(), ":"] : [`${name}:`];
    if (inline) head[head.length - 1] += ` ${inline}`;
    return [...head, ...(block ? indent(block) : [])];
  });
}

function listLines(value) {
  return value.flatMap((item) => {
    const { inline, block } = render(item);
    if (inline) return [`- ${inline}`, ...(block ? indent(block) : [])];
    // O primeiro campo do item fica na linha do hífen.
    const [first, ...rest] = indent(block);
    return [`- ${first.slice(2)}`, ...rest];
  });
}

/** Texto YAML de um valor no formato JSON (sem ciclos). */
export function toYaml(value) {
  const { inline, block } = render(value);
  return `${[...(inline ? [inline] : []), ...(block ? indent(block).map((line) => line.slice(inline ? 0 : 2)) : [])].join("\n")}\n`;
}
