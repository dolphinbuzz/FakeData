// Aparência (tema, tamanho do texto, espaçamento e animações): formato salvo, migração da
// escolha antiga e resolução de "Seguir o sistema". Lógica pura; o DOM fica em ui/.
// A mesma resolução existe, resumida, em src/scripts/theme-boot.js (script clássico que roda
// antes da pintura); tests/theme-boot.test.js confere que os dois concordam.
import { customFromTheme, deriveCustomTokens, normalizeCustom } from "./custom-theme.js";
import { THEME_IDS, getTheme } from "./themes.js";

export const APPEARANCE_STORAGE_KEY = "appearance";
export const APPEARANCE_CACHE_KEY = "fakedata-appearance";
export const LEGACY_THEME_KEY = "fakedata-theme";

export const TEXT_SIZES = Object.freeze({ normal: 1, large: 1.15, larger: 1.3 });
export const SPACINGS = Object.freeze(["normal", "comfortable"]);
export const MOTIONS = Object.freeze(["system", "reduce"]);
export const THEME_CHOICES = Object.freeze(["system", ...THEME_IDS, "custom"]);

export const DEFAULT_APPEARANCE = Object.freeze({ theme: "system", custom: null, textSize: "normal", spacing: "normal", motion: "system" });

export function normalizeAppearance(raw) {
  const value = raw && typeof raw === "object" ? raw : {};
  const custom = normalizeCustom(value.custom);
  let theme = THEME_CHOICES.includes(value.theme) ? value.theme : DEFAULT_APPEARANCE.theme;
  if (theme === "custom" && !custom) theme = DEFAULT_APPEARANCE.theme;
  return {
    theme,
    custom,
    textSize: Object.prototype.hasOwnProperty.call(TEXT_SIZES, value.textSize) ? value.textSize : DEFAULT_APPEARANCE.textSize,
    spacing: SPACINGS.includes(value.spacing) ? value.spacing : DEFAULT_APPEARANCE.spacing,
    motion: MOTIONS.includes(value.motion) ? value.motion : DEFAULT_APPEARANCE.motion
  };
}

// O botão sol/lua gravava "light" ou "dark" em localStorage.fakedata-theme.
export function migrateLegacyTheme(legacy) {
  return normalizeAppearance({ theme: legacy === "light" || legacy === "dark" ? legacy : "system" });
}

export function systemThemeId(media) {
  const dark = Boolean(media && media.dark);
  if (media && media.moreContrast) return dark ? "hc-dark" : "hc-light";
  return dark ? "dark" : "light";
}

export function resolveThemeId(appearance, media) {
  const { theme, custom } = appearance;
  if (theme === "custom") return custom ? "custom" : systemThemeId(media);
  if (theme === "system" || !getTheme(theme)) return systemThemeId(media);
  return theme;
}

export function resolveAppearance(appearance, media) {
  const themeId = resolveThemeId(appearance, media);
  const derived = themeId === "custom" ? deriveCustomTokens(appearance.custom) : null;
  return {
    themeId,
    scheme: derived ? derived.scheme : getTheme(themeId).scheme,
    tokens: derived ? derived.tokens : null,
    textSize: appearance.textSize,
    spacing: appearance.spacing,
    motion: appearance.motion
  };
}

// Cores para a página testada (content script): tokens do tema resolvido e se é de alto contraste.
export function resolvePageTokens(stored, media) {
  const resolved = resolveAppearance(normalizeAppearance(stored), media);
  const theme = getTheme(resolved.themeId);
  return { tokens: resolved.tokens || theme.tokens, highContrast: Boolean(theme && theme.highContrast) };
}

export function describeSystemTheme(media) {
  return `Agora: ${getTheme(systemThemeId(media)).name}`;
}

const QUERIES = {
  dark: "(prefers-color-scheme: dark)",
  moreContrast: "(prefers-contrast: more)",
  forcedColors: "(forced-colors: active)"
};

export const SYSTEM_QUERIES = Object.freeze(Object.values(QUERIES));

export function readSystemPreferences(win) {
  const matches = (query) => Boolean(win && typeof win.matchMedia === "function" && win.matchMedia(query)?.matches);
  return Object.fromEntries(Object.entries(QUERIES).map(([name, query]) => [name, matches(query)]));
}

// Cópia síncrona (localStorage) para o theme-boot.js pintar certo de primeira, inclusive o
// personalizado, sem precisar importar módulos.
export function toCache(appearance) {
  const normalized = normalizeAppearance(appearance);
  const derived = normalized.custom ? deriveCustomTokens(normalized.custom) : null;
  return {
    theme: normalized.theme,
    textSize: normalized.textSize,
    spacing: normalized.spacing,
    motion: normalized.motion,
    customTokens: normalized.theme === "custom" && derived ? derived.tokens : null,
    customScheme: normalized.theme === "custom" && derived ? derived.scheme : null
  };
}

export { customFromTheme };
