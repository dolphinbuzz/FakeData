// Arquivo de tema para compartilhar entre pessoas: só o tema personalizado (nome, base e as
// quatro cores), separado da exportação de mapeamentos. Lógica pura, sem DOM e sem rede.
// O formato é versionado: uma versão futura pode trazer mais campos (tamanho do texto,
// espaçamento...) sem quebrar quem lê a versão 1.
import { normalizeHex } from "./contrast.js";
import { CUSTOM_KEYS, THEME_NAME_MAX_LENGTH, customFromTheme, normalizeCustom, sanitizeThemeName } from "./custom-theme.js";
import { resolveThemeId } from "./appearance.js";
import { getTheme } from "./themes.js";

export const THEME_FILE_FORMAT = "qatools-theme";
// Temas exportados quando a extensão se chamava FakeData continuam sendo importados (ADR 023).
const READABLE_FORMATS = [THEME_FILE_FORMAT, "fakedata-theme"];
export const THEME_FILE_VERSION = 1;
// Um tema tem cerca de 250 bytes; 4 KB dá folga e barra arquivos que não são tema.
export const THEME_FILE_MAX_BYTES = 4096;
export { THEME_NAME_MAX_LENGTH };

const IMPORTED_NAME = "Tema importado";
const CUSTOM_NAME = "Tema personalizado";
const QUOTE_MAX = 20;
export const COLOR_LABELS = Object.freeze({ background: "Fundo", text: "Texto", accent: "Ação", mark: "Marca-texto" });

const fail = (message) => {
  throw new TypeError(message);
};

const byteLength = (text) => new TextEncoder().encode(text).length;

// Trecho do valor recebido para citar na mensagem, sem deixar a mensagem enorme.
function quote(value) {
  const text = sanitizeThemeName(typeof value === "string" ? value : JSON.stringify(value) ?? String(value));
  return [...text].length > QUOTE_MAX ? `${[...text].slice(0, QUOTE_MAX).join("")}…` : text;
}

function readColors(colors) {
  if (!colors || typeof colors !== "object" || Array.isArray(colors)) fail("O arquivo não traz as cores do tema.");
  const result = {};
  CUSTOM_KEYS.forEach((key) => {
    const label = COLOR_LABELS[key];
    if (colors[key] === undefined || colors[key] === null || colors[key] === "") fail(`A cor ${label} está faltando.`);
    const value = normalizeHex(colors[key]);
    if (!value) fail(`A cor ${label} (${quote(colors[key])}) não é um hexadecimal válido, como #1a2b3c.`);
    result[key] = value;
  });
  return result;
}

export function serializeTheme(theme) {
  const colors = readColors(theme);
  const custom = normalizeCustom({ ...theme, ...colors });
  return JSON.stringify({
    format: THEME_FILE_FORMAT,
    version: THEME_FILE_VERSION,
    name: custom.name || CUSTOM_NAME,
    base: custom.base,
    colors
  }, null, 2);
}

// Valida tudo antes de devolver: qualquer problema lança TypeError/SyntaxError com uma
// mensagem pronta para mostrar, e nada é aplicado.
export function parseThemeFile(content) {
  const text = typeof content === "string" ? content : "";
  if (!text.trim()) fail("O arquivo está vazio.");
  if (byteLength(text) > THEME_FILE_MAX_BYTES) fail("O arquivo passa de 4 KB: um tema tem bem menos que isso.");
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SyntaxError("O arquivo não é um JSON válido.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !READABLE_FORMATS.includes(parsed.format)) {
    fail("Este arquivo não é um tema do QATools.");
  }
  const { version } = parsed;
  if (!Number.isInteger(version) || version < 1) fail("O arquivo não informa uma versão de formato válida.");
  if (version !== THEME_FILE_VERSION) {
    fail(`O tema é da versão ${version} do formato e esta extensão lê só a versão ${THEME_FILE_VERSION}. Atualize o QATools.`);
  }
  if (parsed.name !== undefined && typeof parsed.name !== "string") fail("O nome do tema precisa ser um texto.");
  const colors = readColors(parsed.colors);
  const custom = normalizeCustom({ name: parsed.name, base: parsed.base, ...colors });
  return { ...custom, name: custom.name || IMPORTED_NAME };
}

// O que "Exportar tema" leva: o tema que está na tela. Um tema pronto (ou o resolvido por
// "Seguir o sistema") sai como personalizado com as quatro cores dele e o nome do tema.
export function exportableTheme(appearance, media) {
  const themeId = resolveThemeId(appearance, media);
  if (themeId === "custom") {
    const custom = normalizeCustom(appearance.custom);
    return { ...custom, name: custom.name || CUSTOM_NAME };
  }
  return { ...customFromTheme(themeId), name: getTheme(themeId).name };
}

export function themeFileName(name) {
  const slug = String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, THEME_NAME_MAX_LENGTH);
  return slug ? `qatools-tema-${slug}.json` : "qatools-tema.json";
}
