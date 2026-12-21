import { describe, expect, it } from "vitest";
import {
  APPEARANCE_CACHE_KEY,
  APPEARANCE_STORAGE_KEY,
  DEFAULT_APPEARANCE,
  LEGACY_THEME_KEY,
  TEXT_SIZES,
  describeSystemTheme,
  migrateLegacyTheme,
  normalizeAppearance,
  readSystemPreferences,
  resolveAppearance,
  resolvePageTokens,
  resolveThemeId,
  toCache
} from "../src/scripts/domain/appearance.js";
import { customFromTheme, deriveCustomTokens } from "../src/scripts/domain/custom-theme.js";
import { getTheme } from "../src/scripts/domain/themes.js";

const LIGHT = { dark: false, moreContrast: false };
const DARK = { dark: true, moreContrast: false };

describe("appearance - chaves e padrão", () => {
  it("usa a chave appearance no storage e uma cópia síncrona no localStorage", () => {
    expect(APPEARANCE_STORAGE_KEY).toBe("appearance");
    expect(APPEARANCE_CACHE_KEY).toBe("fakedata-appearance");
    expect(LEGACY_THEME_KEY).toBe("fakedata-theme");
  });

  it("quem instala começa seguindo o sistema, com texto e espaçamento normais", () => {
    expect(DEFAULT_APPEARANCE).toEqual({ theme: "system", custom: null, textSize: "normal", spacing: "normal", motion: "system" });
    expect(TEXT_SIZES).toEqual({ normal: 1, large: 1.15, larger: 1.3 });
  });
});

describe("appearance - normalizeAppearance", () => {
  it("completa o que falta com o padrão", () => {
    expect(normalizeAppearance({ theme: "carbon" })).toEqual({ ...DEFAULT_APPEARANCE, theme: "carbon" });
    expect(normalizeAppearance(null)).toEqual(DEFAULT_APPEARANCE);
  });

  it("descarta valores desconhecidos", () => {
    expect(normalizeAppearance({ theme: "rosa", textSize: "enorme", spacing: "x", motion: "y" })).toEqual(DEFAULT_APPEARANCE);
  });

  it("guarda o personalizado normalizado e volta a seguir o sistema se ele for inválido", () => {
    const custom = customFromTheme("light");
    expect(normalizeAppearance({ theme: "custom", custom }).custom).toEqual(custom);
    expect(normalizeAppearance({ theme: "custom", custom: { base: "light" } })).toEqual(DEFAULT_APPEARANCE);
  });
});

describe("appearance - migrateLegacyTheme (escolha antiga do botão sol/lua)", () => {
  it("mantém Claro ou Escuro de quem já tinha escolhido", () => {
    expect(migrateLegacyTheme("light")).toEqual({ ...DEFAULT_APPEARANCE, theme: "light" });
    expect(migrateLegacyTheme("dark")).toEqual({ ...DEFAULT_APPEARANCE, theme: "dark" });
  });

  it("sem escolha antiga, segue o sistema", () => {
    expect(migrateLegacyTheme(null)).toEqual(DEFAULT_APPEARANCE);
    expect(migrateLegacyTheme("roxo")).toEqual(DEFAULT_APPEARANCE);
  });
});

describe("appearance - resolveThemeId (Seguir o sistema)", () => {
  const system = DEFAULT_APPEARANCE;

  it("segue prefers-color-scheme", () => {
    expect(resolveThemeId(system, LIGHT)).toBe("light");
    expect(resolveThemeId(system, DARK)).toBe("dark");
  });

  it("prefers-contrast: more leva ao alto contraste do mesmo esquema", () => {
    expect(resolveThemeId(system, { dark: false, moreContrast: true })).toBe("hc-light");
    expect(resolveThemeId(system, { dark: true, moreContrast: true })).toBe("hc-dark");
  });

  it("com um tema escolhido, a preferência do sistema é ignorada", () => {
    expect(resolveThemeId({ ...system, theme: "greenbar" }, { dark: true, moreContrast: true })).toBe("greenbar");
  });

  it("personalizado só vale quando há cores salvas", () => {
    expect(resolveThemeId({ ...system, theme: "custom", custom: customFromTheme("light") }, DARK)).toBe("custom");
    expect(resolveThemeId({ ...system, theme: "custom", custom: null }, DARK)).toBe("dark");
  });

  it("sem informação do sistema, usa o Claro (padrão do navegador)", () => {
    expect(resolveThemeId(system, undefined)).toBe("light");
  });
});

describe("appearance - resolveAppearance", () => {
  it("devolve o que a página precisa marcar no <html>", () => {
    expect(resolveAppearance({ ...DEFAULT_APPEARANCE, theme: "carbon", textSize: "larger", spacing: "comfortable", motion: "reduce" }, LIGHT))
      .toEqual({ themeId: "carbon", scheme: "dark", tokens: null, textSize: "larger", spacing: "comfortable", motion: "reduce" });
  });

  it("no personalizado, inclui os tokens calculados", () => {
    const custom = customFromTheme("greenbar");
    const resolved = resolveAppearance({ ...DEFAULT_APPEARANCE, theme: "custom", custom }, DARK);
    expect(resolved.themeId).toBe("custom");
    expect(resolved.scheme).toBe("light");
    expect(resolved.tokens).toEqual(deriveCustomTokens(custom).tokens);
  });
});

describe("appearance - describeSystemTheme", () => {
  it("diz qual tema o sistema está pedindo agora", () => {
    expect(describeSystemTheme(DARK)).toBe("Agora: Escuro");
    expect(describeSystemTheme({ dark: false, moreContrast: true })).toBe("Agora: Alto contraste claro");
  });
});

describe("appearance - readSystemPreferences", () => {
  it("lê as media queries pela janela informada", () => {
    const win = { matchMedia: (query) => ({ matches: query === "(prefers-color-scheme: dark)" || query === "(forced-colors: active)" }) };
    expect(readSystemPreferences(win)).toEqual({ dark: true, moreContrast: false, forcedColors: true });
  });

  it("sem matchMedia, considera claro e sem preferências", () => {
    expect(readSystemPreferences({})).toEqual({ dark: false, moreContrast: false, forcedColors: false });
  });
});

describe("appearance - toCache (cópia para a primeira pintura)", () => {
  it("leva as escolhas e, no personalizado, os tokens já calculados", () => {
    const custom = customFromTheme("dark");
    const cache = toCache({ ...DEFAULT_APPEARANCE, theme: "custom", custom, textSize: "large" });
    expect(cache).toMatchObject({ theme: "custom", textSize: "large", spacing: "normal", motion: "system" });
    expect(cache.customTokens).toEqual(deriveCustomTokens(custom).tokens);
    expect(cache.customScheme).toBe("dark");
    expect(toCache(DEFAULT_APPEARANCE).customTokens).toBeNull();
  });
});

describe("appearance - resolvePageTokens (página testada)", () => {
  it("devolve as cores do tema resolvido e se ele é de alto contraste", () => {
    expect(resolvePageTokens({ theme: "hc-light" }, LIGHT)).toEqual({ tokens: getTheme("hc-light").tokens, highContrast: true });
    expect(resolvePageTokens(null, DARK)).toEqual({ tokens: getTheme("dark").tokens, highContrast: false });
  });

  it("no personalizado, devolve as cores calculadas", () => {
    const custom = customFromTheme("carbon");
    expect(resolvePageTokens({ theme: "custom", custom }, LIGHT).tokens).toEqual(deriveCustomTokens(custom).tokens);
  });
});
