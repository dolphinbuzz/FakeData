// Tema personalizado: o usuário escolhe quatro cores (fundo, texto, ação e marca-texto) e os
// demais tokens são calculados e empurrados até passar no contraste mínimo da tabela.
import { contrastRatio, ensureContrast, mixColors, normalizeHex, readableOn, relativeLuminance } from "./contrast.js";
import { URUCUM, getTheme } from "./themes.js";

export const CUSTOM_KEYS = Object.freeze(["background", "text", "accent", "mark"]);
// Abaixo de 4,5:1 o editor avisa e oferece "Ajustar"; abaixo de 3:1 não deixa salvar.
export const CUSTOM_WARN_RATIO = 4.5;
export const CUSTOM_BLOCK_RATIO = 3;
const ACCENT_MIN_RATIO = 3;
const DEFAULT_BASE = "dark";
// Nome do tema: aparece no editor e vai no arquivo exportado (ADR 014, revisão de exportação).
export const THEME_NAME_MAX_LENGTH = 40;
// Controles C0/C1 e marcas de direção (bidi) podem embaralhar ou esconder o texto exibido.
const isUnsafeNameChar = (code) => code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x200e || code === 0x200f
  || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);

const formatRatio = (ratio) => `${(Math.floor(ratio * 100) / 100).toFixed(2).replace(".", ",")}:1`;

export function customFromTheme(themeId) {
  const base = getTheme(themeId) ? themeId : DEFAULT_BASE;
  const { tokens } = getTheme(base);
  return { base, background: tokens.background, text: tokens.text, accent: tokens.accent, mark: tokens.mark };
}

// Limpa um nome que pode ter vindo de arquivo de outra pessoa: só texto visível, espaços
// juntados e no máximo THEME_NAME_MAX_LENGTH caracteres. Devolve "" se não sobrar nada.
// Não escapa HTML: quem exibe usa textContent.
export function sanitizeThemeName(value) {
  if (typeof value !== "string") return "";
  const visible = [...value].map((char) => (isUnsafeNameChar(char.codePointAt(0)) ? " " : char)).join("");
  const clean = visible.replace(/\s+/g, " ").trim();
  return [...clean].slice(0, THEME_NAME_MAX_LENGTH).join("").trim();
}

export function normalizeCustom(raw) {
  if (!raw || typeof raw !== "object") return null;
  const colors = {};
  for (const key of CUSTOM_KEYS) {
    const value = normalizeHex(raw[key]);
    if (!value) return null;
    colors[key] = value;
  }
  const name = sanitizeThemeName(raw.name);
  return { ...(name ? { name } : {}), base: getTheme(raw.base) ? raw.base : DEFAULT_BASE, ...colors };
}

const surfaceOf = (custom) => mixColors(custom.background, custom.text, 0.05);
const isDark = (background) => relativeLuminance(background) < 0.18;

// Símbolo do cabeçalho (ADR 018): parte do Urucum e só muda o tom quando o fundo escolhido o
// apaga. O corpo precisa de 3:1 com o fundo; pontos e campo, de 3:1 com o corpo.
function logoTokens(background) {
  const logo = ensureContrast(URUCUM.logo, [background], 3);
  return {
    logo,
    "logo-on": ensureContrast(URUCUM["logo-on"], [logo], 3),
    "logo-accent": ensureContrast(URUCUM["logo-accent"], [logo], 3)
  };
}

export function deriveCustomTokens(custom) {
  const base = getTheme(custom.base) || getTheme(DEFAULT_BASE);
  const bg = custom.background;
  const tx = custom.text;
  const dark = isDark(bg);
  const surface = surfaceOf(custom);
  // A ação vira o sublinhado da aba ativa: precisa de 3:1 com o fundo.
  const accent = ensureContrast(custom.accent, [bg], ACCENT_MIN_RATIO);
  const okSoft = mixColors(surface, base.tokens.success, dark ? 0.16 : 0.12);
  const dangerSoft = mixColors(surface, base.tokens.danger, dark ? 0.16 : 0.1);
  const tokens = {
    background: bg,
    surface,
    "surface-soft": mixColors(bg, tx, 0.1),
    border: mixColors(bg, tx, 0.2),
    "control-border": ensureContrast(mixColors(bg, tx, 0.45), [surface], 3),
    text: tx,
    muted: ensureContrast(mixColors(tx, bg, 0.3), [surface, bg], 4.5),
    accent,
    "accent-light": ensureContrast(accent, [surface], 4.5),
    "accent-soft": mixColors(bg, accent, 0.2),
    "on-accent": readableOn(accent),
    success: ensureContrast(base.tokens.success, [okSoft], 4.5),
    "ok-soft": okSoft,
    mark: custom.mark,
    "on-mark": readableOn(custom.mark),
    "mark-soft": mixColors(surface, custom.mark, 0.25),
    "mark-edge": ensureContrast(custom.mark, [surface], 3),
    danger: ensureContrast(base.tokens.danger, [dangerSoft, surface], 4.5),
    "danger-soft": dangerSoft,
    "focus-ring": ensureContrast(accent, [bg, surface], 3),
    ...logoTokens(bg)
  };
  return { tokens, scheme: dark ? "dark" : "light" };
}

// Contraste do texto com o fundo e com o cartão (o pior dos dois).
function textRatioOf(custom) {
  return Math.min(contrastRatio(custom.text, custom.background), contrastRatio(custom.text, surfaceOf(custom)));
}

export function analyzeCustom(custom) {
  const textRatio = textRatioOf(custom);
  const accentRatio = contrastRatio(custom.accent, custom.background);
  const issues = [];
  if (textRatio < CUSTOM_WARN_RATIO) {
    const blocked = textRatio < CUSTOM_BLOCK_RATIO ? " Abaixo de 3:1 não dá para salvar." : "";
    issues.push({
      key: "text",
      ratio: textRatio,
      message: `O texto tem contraste de ${formatRatio(textRatio)} com o fundo. Abaixo de 4,5:1, pessoas com baixa visão podem não conseguir ler.${blocked}`,
      fixLabel: "Ajustar texto para 4,5:1"
    });
  }
  if (accentRatio < ACCENT_MIN_RATIO) {
    issues.push({
      key: "accent",
      ratio: accentRatio,
      message: `A cor de ação tem ${formatRatio(accentRatio)} com o fundo: a aba ativa e o foco ficariam difíceis de ver (mínimo 3:1). A prévia já usa uma versão ajustada.`,
      fixLabel: "Ajustar ação para 3:1"
    });
  }
  return {
    textRatio,
    accentRatio,
    actionRatio: contrastRatio(readableOn(custom.accent), custom.accent),
    markRatio: contrastRatio(readableOn(custom.mark), custom.mark),
    issues,
    canSave: textRatio >= CUSTOM_BLOCK_RATIO
  };
}

// "Ajustar": muda só a cor com problema, o mínimo para passar.
export function adjustCustom(custom, key) {
  if (key === "text") {
    // O cartão é calculado a partir do texto: ao mudar o texto, o cartão muda um pouco; repete.
    let next = { ...custom };
    for (let round = 0; round < 8 && textRatioOf(next) < CUSTOM_WARN_RATIO; round += 1) {
      next = { ...next, text: ensureContrast(next.text, [next.background, surfaceOf(next)], CUSTOM_WARN_RATIO + 0.02 * round) };
    }
    return next;
  }
  if (key === "accent") return { ...custom, accent: ensureContrast(custom.accent, [custom.background], ACCENT_MIN_RATIO) };
  return { ...custom };
}

export { formatRatio };
