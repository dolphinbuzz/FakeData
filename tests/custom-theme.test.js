import { describe, expect, it } from "vitest";
import { contrastRatio } from "../src/scripts/domain/contrast.js";
import {
  CUSTOM_BLOCK_RATIO,
  CUSTOM_WARN_RATIO,
  adjustCustom,
  analyzeCustom,
  customFromTheme,
  deriveCustomTokens,
  normalizeCustom
} from "../src/scripts/domain/custom-theme.js";
import { THEME_TOKENS, evaluateContrast, getTheme } from "../src/scripts/domain/themes.js";

describe("custom-theme - ponto de partida", () => {
  it("começa das quatro cores do tema de base", () => {
    expect(customFromTheme("carbon")).toEqual({
      base: "carbon",
      background: "#131a3a",
      text: "#e8ecff",
      accent: "#9db2ff",
      mark: "#f2d531"
    });
  });

  it("usa o Escuro quando a base é desconhecida", () => {
    expect(customFromTheme("nada").base).toBe("dark");
  });
});

describe("custom-theme - normalizeCustom", () => {
  it("normaliza as cores e mantém a base válida", () => {
    expect(normalizeCustom({ base: "light", background: "#FFF", text: "111111", accent: "#2450E0", mark: "#f2d531" }))
      .toEqual({ base: "light", background: "#ffffff", text: "#111111", accent: "#2450e0", mark: "#f2d531" });
  });

  it("recusa tema com cor inválida e troca base desconhecida pelo Escuro", () => {
    expect(normalizeCustom({ base: "light", background: "azul", text: "#111111", accent: "#2450e0", mark: "#f2d531" })).toBeNull();
    expect(normalizeCustom(null)).toBeNull();
    expect(normalizeCustom({ base: "x", background: "#ffffff", text: "#111111", accent: "#2450e0", mark: "#f2d531" }).base).toBe("dark");
  });
});

describe("custom-theme - deriveCustomTokens", () => {
  // Fundos claros, escuros e de meio-tom, com texto legível (>= 4,5:1).
  const samples = [
    { base: "dark", background: "#1f3a2e", text: "#e6f2ea", accent: "#e0a100", mark: "#f2d531" },
    { base: "light", background: "#fff8e7", text: "#2b1d0e", accent: "#ffd400", mark: "#ffe14d" },
    { base: "signals", background: "#ffffff", text: "#000000", accent: "#00a3ff", mark: "#f5c400" },
    { base: "carbon", background: "#3a0d3a", text: "#ffe6ff", accent: "#5a1b5a", mark: "#9a7a00" },
    { base: "greenbar", background: "#d0d0d0", text: "#111111", accent: "#d0d0d0", mark: "#d0d0d0" },
    { base: "hc-dark", background: "#000000", text: "#ffffff", accent: "#0000ff", mark: "#ff0000" }
  ];

  it("gera todos os 23 tokens", () => {
    const { tokens } = deriveCustomTokens(samples[0]);
    expect(Object.keys(tokens).sort()).toEqual([...THEME_TOKENS].sort());
  });

  it("mantém o símbolo em Urucum quando ele já se destaca do fundo", () => {
    const { tokens } = deriveCustomTokens(samples[0]);
    expect([tokens.logo, tokens["logo-on"], tokens["logo-accent"]]).toEqual(["#e5560b", "#ffffff", "#2a1209"]);
  });

  it("ajusta o símbolo num fundo de tom parecido, para ele não sumir no cabeçalho", () => {
    const { tokens } = deriveCustomTokens({ base: "dark", background: "#e0602a", text: "#000000", accent: "#000000", mark: "#f2d531" });
    expect(tokens.logo).not.toBe("#e5560b");
    expect(contrastRatio(tokens.logo, "#e0602a")).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(tokens["logo-on"], tokens.logo)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(tokens["logo-accent"], tokens.logo)).toBeGreaterThanOrEqual(3);
  });

  samples.forEach((custom) => {
    it(`passa em todos os pares da tabela com fundo ${custom.background} e ação ${custom.accent}`, () => {
      const failures = evaluateContrast(deriveCustomTokens(custom).tokens)
        .filter((result) => !result.passes)
        .map(({ label, ratio, target }) => `${label}: ${ratio.toFixed(2)} < ${target}`);
      expect(failures).toEqual([]);
    });
  });

  it("mantém as quatro cores escolhidas quando elas já são legíveis", () => {
    const custom = customFromTheme("light");
    const { tokens, scheme } = deriveCustomTokens(custom);
    expect(tokens.background).toBe(custom.background);
    expect(tokens.text).toBe(custom.text);
    expect(tokens.accent).toBe(custom.accent);
    expect(tokens.mark).toBe(custom.mark);
    expect(scheme).toBe("light");
    expect(deriveCustomTokens(customFromTheme("dark")).scheme).toBe("dark");
  });

  it("ajusta a cor de ação que some no fundo, para a aba ativa e o foco ficarem visíveis", () => {
    const custom = { ...customFromTheme("light"), accent: "#f0f0f0" };
    const { tokens } = deriveCustomTokens(custom);
    expect(contrastRatio(custom.accent, custom.background)).toBeLessThan(3);
    expect(contrastRatio(tokens.accent, tokens.background)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(tokens["focus-ring"], tokens.background)).toBeGreaterThanOrEqual(3);
  });

  it("parte do verde e do vermelho do tema de base", () => {
    const fromSignals = deriveCustomTokens({ ...customFromTheme("light"), base: "signals" }).tokens;
    // Sinais troca o vermelho por laranja (Okabe-Ito); o derivado segue a base.
    expect(fromSignals.danger).toBe(getTheme("signals").tokens.danger);
  });
});

describe("custom-theme - analyzeCustom (aviso, ajuste e bloqueio)", () => {
  it("sem problemas: nenhum aviso e pode salvar", () => {
    const report = analyzeCustom(customFromTheme("dark"));
    expect(report.issues).toEqual([]);
    expect(report.canSave).toBe(true);
    expect(report.textRatio).toBeGreaterThanOrEqual(CUSTOM_WARN_RATIO);
  });

  it("texto entre 3:1 e 4,5:1: avisa, oferece Ajustar e ainda deixa salvar", () => {
    const custom = { base: "dark", background: "#1f3a2e", text: "#7f9a8b", accent: "#e0a100", mark: "#f2d531" };
    const report = analyzeCustom(custom);
    expect(report.textRatio).toBeLessThan(CUSTOM_WARN_RATIO);
    expect(report.textRatio).toBeGreaterThanOrEqual(CUSTOM_BLOCK_RATIO);
    expect(report.issues[0]).toMatchObject({ key: "text", fixLabel: "Ajustar texto para 4,5:1" });
    expect(report.issues[0].message).toContain("4,5:1");
    expect(report.canSave).toBe(true);
  });

  it("texto abaixo de 3:1 bloqueia o Salvar e diz por quê", () => {
    const report = analyzeCustom({ base: "dark", background: "#1f3a2e", text: "#3d5a4b", accent: "#e0a100", mark: "#f2d531" });
    expect(report.textRatio).toBeLessThan(CUSTOM_BLOCK_RATIO);
    expect(report.canSave).toBe(false);
    expect(report.issues[0].message).toContain("Abaixo de 3:1 não dá para salvar");
  });

  it("avisa quando a cor de ação some no fundo", () => {
    const report = analyzeCustom({ ...customFromTheme("light"), accent: "#f0f0f0" });
    expect(report.issues.map(({ key }) => key)).toEqual(["accent"]);
    expect(report.issues[0].fixLabel).toBe("Ajustar ação para 3:1");
    expect(report.canSave).toBe(true);
  });
});

describe("custom-theme - adjustCustom", () => {
  it("leva o texto a 4,5:1 com o fundo e com o cartão", () => {
    const custom = { base: "dark", background: "#1f3a2e", text: "#3d5a4b", accent: "#e0a100", mark: "#f2d531" };
    const fixed = adjustCustom(custom, "text");
    expect(analyzeCustom(fixed).textRatio).toBeGreaterThanOrEqual(4.5);
    expect(analyzeCustom(fixed).issues).toEqual([]);
    expect(fixed.background).toBe(custom.background);
  });

  it("leva a ação a 3:1 com o fundo", () => {
    const fixed = adjustCustom({ ...customFromTheme("light"), accent: "#f0f0f0" }, "accent");
    expect(contrastRatio(fixed.accent, fixed.background)).toBeGreaterThanOrEqual(3);
  });

  it("ignora chave desconhecida", () => {
    const custom = customFromTheme("light");
    expect(adjustCustom(custom, "mark")).toEqual(custom);
  });
});
