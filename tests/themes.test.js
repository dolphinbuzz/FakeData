import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../src/scripts/domain/contrast.js";
import {
  CONTRAST_CHECKS,
  THEMES,
  THEME_IDS,
  THEME_TOKENS,
  evaluateContrast,
  getTheme
} from "../src/scripts/domain/themes.js";

const readCss = (file) => readFileSync(resolve(file), "utf8");

// Extrai as declarações "--token: valor" de um bloco "seletor { ... }" do CSS.
function tokensOf(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`));
  if (!match) return null;
  return Object.fromEntries([...match[2].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

describe("themes - catálogo", () => {
  it("tem os sete temas da proposta, na ordem do menu", () => {
    expect(THEMES.map(({ id, name }) => [id, name])).toEqual([
      ["light", "Claro"],
      ["dark", "Escuro"],
      ["hc-light", "Alto contraste claro"],
      ["hc-dark", "Alto contraste escuro"],
      ["signals", "Sinais"],
      ["carbon", "Carbono"],
      ["greenbar", "Formulário contínuo"]
    ]);
    expect(THEME_IDS).toEqual(THEMES.map(({ id }) => id));
    expect(getTheme("carbon").scheme).toBe("dark");
    expect(getTheme("inexistente")).toBeNull();
  });

  it("todo tema define os 23 tokens com cor hexadecimal válida", () => {
    expect(THEME_TOKENS).toHaveLength(23);
    expect(THEME_TOKENS).toEqual(expect.arrayContaining(["logo", "logo-on", "logo-accent"]));
    expect(THEME_TOKENS).toContain("mark-edge");
    expect(THEME_TOKENS).toContain("control-border");
    THEMES.forEach((theme) => {
      expect(Object.keys(theme.tokens).sort()).toEqual([...THEME_TOKENS].sort());
      Object.values(theme.tokens).forEach((value) => expect(value).toMatch(/^#[0-9a-f]{6}$/));
    });
  });

  it("marca como alto contraste só os dois temas AAA", () => {
    expect(THEMES.filter((theme) => theme.highContrast).map(({ id }) => id)).toEqual(["hc-light", "hc-dark"]);
  });
});

describe("themes - contraste dos pares da proposta", () => {
  it("confere os 18 pares da tabela", () => {
    expect(CONTRAST_CHECKS).toHaveLength(18);
    expect(CONTRAST_CHECKS.filter(({ kind }) => kind === "text")).toHaveLength(10);
  });

  THEMES.forEach((theme) => {
    it(`${theme.name}: nenhum par abaixo do mínimo${theme.highContrast ? " (texto em 7:1)" : ""}`, () => {
      const failures = evaluateContrast(theme.tokens, { highContrast: theme.highContrast })
        .filter((result) => !result.passes)
        .map(({ label, ratio, target }) => `${label}: ${ratio.toFixed(2)} < ${target}`);
      expect(failures).toEqual([]);
    });
  });

  it("usa 7:1 de texto nos temas de alto contraste e 4,5:1 nos demais", () => {
    const text = CONTRAST_CHECKS.findIndex(({ kind }) => kind === "text");
    expect(evaluateContrast(getTheme("hc-light").tokens, { highContrast: true })[text].target).toBe(7);
    expect(evaluateContrast(getTheme("light").tokens)[text].target).toBe(4.5);
  });

  it("reprova um par que cai abaixo do mínimo", () => {
    const broken = { ...getTheme("light").tokens, muted: "#9aa3ae" };
    const muted = evaluateContrast(broken).find(({ label }) => label === "Texto secundário / cartão");
    expect(muted.passes).toBe(false);
    expect(muted.ratio).toBeCloseTo(contrastRatio("#9aa3ae", "#ffffff"), 5);
  });

  // As sete falhas do popup.css anterior, medidas na proposta, agora passam.
  it("corrige as sete falhas de contraste do Claro e do Escuro", () => {
    const light = getTheme("light").tokens;
    const dark = getTheme("dark").tokens;
    expect(contrastRatio("#f2d531", "#ffffff")).toBeLessThan(3);
    expect(contrastRatio(light["mark-edge"], light.surface)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio("#17805a", "#dff3ea")).toBeLessThan(4.5);
    expect(contrastRatio(light.success, light["ok-soft"])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(light["control-border"], light.surface)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio("#e5534b", "#3a1f1e")).toBeLessThan(4.5);
    expect(contrastRatio(dark.danger, dark["danger-soft"])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dark.danger, dark.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#4a74f7", "#20242b")).toBeLessThan(4.5);
    expect(contrastRatio(dark["accent-light"], dark.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dark["control-border"], dark.surface)).toBeGreaterThanOrEqual(3);
  });

  // Faixa de resultado de "Conferir documento": texto do estado sobre o fundo suave do estado.
  it("o resultado da conferência de documento é legível em todos os temas", () => {
    THEMES.forEach(({ id, tokens }) => {
      expect(contrastRatio(tokens.success, tokens["ok-soft"]), `${id} válido`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens.danger, tokens["danger-soft"]), `${id} inválido`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens.text, tokens["surface-soft"]), `${id} neutro`).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe("themes - cores do símbolo (ADR 018)", () => {
  const URUCUM = { logo: "#e5560b", "logo-on": "#ffffff", "logo-accent": "#2a1209" };
  const logoOf = ({ tokens }) => ({ logo: tokens.logo, "logo-on": tokens["logo-on"], "logo-accent": tokens["logo-accent"] });

  it("usa a paleta Urucum nos cinco temas que não são de alto contraste", () => {
    THEMES.filter((theme) => !theme.highContrast).forEach((theme) => {
      expect(logoOf(theme), theme.id).toEqual(URUCUM);
    });
  });

  it("nos de alto contraste usa a versão de uma cor, com as cores de texto e fundo do tema", () => {
    expect(logoOf(getTheme("hc-light"))).toEqual({ logo: "#000000", "logo-on": "#ffffff", "logo-accent": "#ffffff" });
    expect(logoOf(getTheme("hc-dark"))).toEqual({ logo: "#ffffff", "logo-on": "#000000", "logo-accent": "#000000" });
  });

  THEMES.forEach((theme) => {
    it(`${theme.name}: símbolo com 3:1 contra o fundo do cabeçalho e entre as partes`, () => {
      const { tokens } = theme;
      expect(contrastRatio(tokens.logo, tokens.background)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(tokens["logo-on"], tokens.logo)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(tokens["logo-accent"], tokens.logo)).toBeGreaterThanOrEqual(3);
    });
  });

  it("a tabela de contraste inclui os três pares do símbolo como não texto (3:1)", () => {
    const logoChecks = CONTRAST_CHECKS.filter(({ fg }) => fg.startsWith("logo"));
    expect(logoChecks.map(({ fg, bg, min, kind }) => [fg, bg, min, kind])).toEqual([
      ["logo", "background", 3, "non-text"],
      ["logo-on", "logo", 3, "non-text"],
      ["logo-accent", "logo", 3, "non-text"]
    ]);
  });
});

describe("themes - CSS", () => {
  const themesCss = readCss("src/styles/themes.css");

  it("themes.css tem um bloco por tema com exatamente as cores do catálogo", () => {
    THEMES.forEach((theme) => {
      const tokens = tokensOf(themesCss, `[data-theme="${theme.id}"]`);
      expect(tokens, theme.id).not.toBeNull();
      const colors = Object.fromEntries(Object.entries(tokens).filter(([name]) => THEME_TOKENS.includes(name)));
      expect(colors, theme.id).toEqual(theme.tokens);
    });
  });

  it("sem data-theme (antes do boot) valem as cores do Escuro", () => {
    const root = tokensOf(themesCss, ":root");
    const colors = Object.fromEntries(Object.entries(root).filter(([name]) => THEME_TOKENS.includes(name)));
    expect(colors).toEqual(getTheme("dark").tokens);
  });

  it("popup.css, performance.css e privacy.css não têm cores fixas: só tokens de themes.css", () => {
    ["src/styles/popup.css", "src/styles/performance.css", "src/styles/privacy.css"].forEach((file) => {
      // Só os corpos das regras (declarações): seletores como #add-selector-button não contam.
      const bodies = [...readCss(file).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\{([^{}]*)\}/g)].map(([, body]) => body).join("\n");
      expect(bodies.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g), file).toBeNull();
    });
  });

  it("popup.html e privacy.html carregam themes.css antes da folha da página", () => {
    [["src/popup.html", "popup.css"], ["src/privacy.html", "privacy.css"]].forEach(([file, sheet]) => {
      const html = readCss(file);
      expect(html.indexOf("styles/themes.css"), file).toBeGreaterThan(-1);
      expect(html.indexOf("styles/themes.css"), file).toBeLessThan(html.indexOf(`styles/${sheet}`));
    });
  });
});
