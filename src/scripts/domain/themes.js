// Catálogo de temas (proposta aprovada "Sete fichas") e os pares de contraste conferidos.
// As cores ficam também em src/styles/themes.css; tests/themes.test.js garante que os dois
// lugares têm exatamente os mesmos valores.
import { contrastRatio } from "./contrast.js";

export const THEME_TOKENS = Object.freeze([
  "background", "surface", "surface-soft", "border", "control-border",
  "text", "muted", "accent", "accent-light", "accent-soft", "on-accent",
  "success", "ok-soft", "mark", "on-mark", "mark-soft", "mark-edge",
  "danger", "danger-soft", "focus-ring", "logo", "logo-on", "logo-accent"
]);

// Cores do símbolo (ADR 018): paleta Urucum (corpo laranja, pontos brancos, campo de acento
// marrom-escuro) nos temas comuns; nos de alto contraste, a versão de uma cor só, em que o campo
// assume a cor dos pontos, com o texto e o fundo do próprio tema.
export const URUCUM = Object.freeze({ logo: "#e5560b", "logo-on": "#ffffff", "logo-accent": "#2a1209" });

const theme = (id, name, scheme, tokens, extra = {}) => Object.freeze({
  id, name, scheme, highContrast: false, hint: "", ...extra, tokens: Object.freeze(tokens)
});

export const THEMES = Object.freeze([
  theme("light", "Claro", "light", {
    background: "#f4f5f7", surface: "#ffffff", "surface-soft": "#eceef2", border: "#d5d9e0", "control-border": "#8a93a1",
    text: "#1a1d22", muted: "#5a6371", accent: "#2450e0", "accent-light": "#1d43c4", "accent-soft": "#e3e9fd", "on-accent": "#ffffff",
    success: "#136b4c", "ok-soft": "#dff3ea", mark: "#f2d531", "on-mark": "#1b1a10", "mark-soft": "#fbf3c4", "mark-edge": "#9a7a00",
    danger: "#c0352d", "danger-soft": "#fbe6e4", "focus-ring": "#2450e0", ...URUCUM
  }),
  theme("dark", "Escuro", "dark", {
    background: "#171a1f", surface: "#20242b", "surface-soft": "#272c34", border: "#343a44", "control-border": "#6b7584",
    text: "#eceef1", muted: "#9aa3ae", accent: "#2f5ef5", "accent-light": "#7a9bff", "accent-soft": "#1e2a52", "on-accent": "#ffffff",
    success: "#3fb37f", "ok-soft": "#173326", mark: "#f2d531", "on-mark": "#1b1a10", "mark-soft": "#3a3517", "mark-edge": "#f2d531",
    danger: "#ff6b61", "danger-soft": "#3a1f1e", "focus-ring": "#7a9bff", ...URUCUM
  }),
  theme("hc-light", "Alto contraste claro", "light", {
    background: "#ffffff", surface: "#ffffff", "surface-soft": "#f0f0f0", border: "#1a1a1a", "control-border": "#000000",
    text: "#000000", muted: "#2e2e2e", accent: "#0033b3", "accent-light": "#00227a", "accent-soft": "#dde5ff", "on-accent": "#ffffff",
    success: "#005a2b", "ok-soft": "#e2f4e8", mark: "#ffd60a", "on-mark": "#000000", "mark-soft": "#fff2a8", "mark-edge": "#000000",
    danger: "#9c0000", "danger-soft": "#ffe8e6", "focus-ring": "#0033b3",
    logo: "#000000", "logo-on": "#ffffff", "logo-accent": "#ffffff"
  }, { highContrast: true }),
  theme("hc-dark", "Alto contraste escuro", "dark", {
    background: "#000000", surface: "#000000", "surface-soft": "#1c1c1c", border: "#e6e6e6", "control-border": "#ffffff",
    text: "#ffffff", muted: "#d6d6d6", accent: "#a8c4ff", "accent-light": "#c9dbff", "accent-soft": "#0d2050", "on-accent": "#000000",
    success: "#7deaa9", "ok-soft": "#04301a", mark: "#ffe14d", "on-mark": "#000000", "mark-soft": "#3d3300", "mark-edge": "#ffe14d",
    danger: "#ff9a91", "danger-soft": "#3d0b08", "focus-ring": "#ffffff",
    logo: "#ffffff", "logo-on": "#000000", "logo-accent": "#000000"
  }, { highContrast: true }),
  theme("signals", "Sinais", "light", {
    background: "#f3f4f6", surface: "#ffffff", "surface-soft": "#e9ebef", border: "#c9ced6", "control-border": "#767f8c",
    text: "#15181d", muted: "#4f5866", accent: "#0b5cad", "accent-light": "#084a8c", "accent-soft": "#dcebfa", "on-accent": "#ffffff",
    success: "#00664d", "ok-soft": "#d9f2ea", mark: "#f5c400", "on-mark": "#15120a", "mark-soft": "#fdf0c2", "mark-edge": "#7a5c00",
    danger: "#a83c00", "danger-soft": "#fde8da", "focus-ring": "#0b5cad", ...URUCUM
  }, { hint: "Para daltonismo" }),
  theme("carbon", "Carbono", "dark", {
    background: "#131a3a", surface: "#1b2350", "surface-soft": "#232c5e", border: "#36407a", "control-border": "#7480c4",
    text: "#e8ecff", muted: "#aab3e0", accent: "#9db2ff", "accent-light": "#bccaff", "accent-soft": "#2a3670", "on-accent": "#0d1330",
    success: "#6fdcae", "ok-soft": "#163a3a", mark: "#f2d531", "on-mark": "#1b1a10", "mark-soft": "#3d3a2a", "mark-edge": "#f2d531",
    danger: "#ff8f87", "danger-soft": "#40213a", "focus-ring": "#ffffff", ...URUCUM
  }),
  theme("greenbar", "Formulário contínuo", "light", {
    background: "#eef4ec", surface: "#ffffff", "surface-soft": "#ddeed8", border: "#b4cfae", "control-border": "#6f8a6a",
    text: "#17251a", muted: "#4a5e4c", accent: "#2450e0", "accent-light": "#1d43c4", "accent-soft": "#e3e9fd", "on-accent": "#ffffff",
    success: "#1c6b3f", "ok-soft": "#d2ecd9", mark: "#f2d531", "on-mark": "#1b1a10", "mark-soft": "#fbf3c4", "mark-edge": "#8a6d00",
    danger: "#b3261e", "danger-soft": "#fbe4e1", "focus-ring": "#2450e0", ...URUCUM
  })
]);

export const THEME_IDS = Object.freeze(THEMES.map(({ id }) => id));

export function getTheme(id) {
  return THEMES.find((item) => item.id === id) || null;
}

// Pares da tabela da proposta: texto pede 4,5:1 (7:1 nos de alto contraste); bordas, foco e
// sublinhado pedem 3:1.
export const CONTRAST_CHECKS = Object.freeze([
  ["Texto / fundo", "text", "background", 4.5, "text"],
  ["Texto / cartão", "text", "surface", 4.5, "text"],
  ["Texto secundário / cartão", "muted", "surface", 4.5, "text"],
  ["Texto secundário / fundo", "muted", "background", 4.5, "text"],
  ["Botão principal (Preencher todos)", "on-accent", "accent", 4.5, "text"],
  ["Link e texto de ação", "accent-light", "surface", 4.5, "text"],
  ["Sublinhado da aba ativa / fundo", "accent", "background", 3, "non-text"],
  ["Anel de foco / cartão", "focus-ring", "surface", 3, "non-text"],
  ["Anel de foco / fundo", "focus-ring", "background", 3, "non-text"],
  ["Etiqueta Marcado na página", "on-mark", "mark", 4.5, "text"],
  ["Borda do campo marcado / cartão", "mark-edge", "surface", 3, "non-text"],
  ["Etiqueta Preenchido", "success", "ok-soft", 4.5, "text"],
  ["Etiqueta Seletor frágil", "danger", "danger-soft", 4.5, "text"],
  ["Excluir mapeamento (menu)", "danger", "surface", 4.5, "text"],
  ["Contorno de campo de texto / cartão", "control-border", "surface", 3, "non-text"],
  ["Símbolo / fundo do cabeçalho", "logo", "background", 3, "non-text"],
  ["Pontos do símbolo / corpo", "logo-on", "logo", 3, "non-text"],
  ["Campo do símbolo / corpo", "logo-accent", "logo", 3, "non-text"]
].map(([label, fg, bg, min, kind]) => Object.freeze({ label, fg, bg, min, kind })));

export const HIGH_CONTRAST_TEXT_RATIO = 7;

export function evaluateContrast(tokens, { highContrast = false } = {}) {
  return CONTRAST_CHECKS.map(({ label, fg, bg, min, kind }) => {
    const ratio = contrastRatio(tokens[fg], tokens[bg]);
    const target = highContrast && kind === "text" ? HIGH_CONTRAST_TEXT_RATIO : min;
    return { label, fg, bg, kind, ratio, target, passes: ratio >= target };
  });
}
