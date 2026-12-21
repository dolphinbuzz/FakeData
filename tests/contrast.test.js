import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  ensureContrast,
  mixColors,
  normalizeHex,
  readableOn,
  relativeLuminance
} from "../src/scripts/domain/contrast.js";

describe("contrast - luminância e razão (WCAG 2.x)", () => {
  it("usa os valores de referência da WCAG", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBe(1);
    expect(contrastRatio("#000000", "#ffffff")).toBe(21);
    // Pares clássicos: #777 sobre branco reprova por pouco e #767676 passa.
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });

  it("não depende da ordem das cores nem de maiúsculas", () => {
    expect(contrastRatio("#FFFFFF", "#2450e0")).toBeCloseTo(contrastRatio("#2450e0", "#ffffff"), 10);
  });
});

describe("contrast - normalizeHex", () => {
  it("aceita #rrggbb, rrggbb e #rgb e devolve minúsculo com 6 dígitos", () => {
    expect(normalizeHex("#AABBCC")).toBe("#aabbcc");
    expect(normalizeHex("aabbcc")).toBe("#aabbcc");
    expect(normalizeHex(" #abc ")).toBe("#aabbcc");
  });

  it("recusa o que não é cor hexadecimal", () => {
    expect(normalizeHex("#12345")).toBeNull();
    expect(normalizeHex("vermelho")).toBeNull();
    expect(normalizeHex("#gggggg")).toBeNull();
    expect(normalizeHex(null)).toBeNull();
  });
});

describe("contrast - mixColors", () => {
  it("interpola em RGB entre as duas cores", () => {
    expect(mixColors("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mixColors("#000000", "#ffffff", 1)).toBe("#ffffff");
    expect(mixColors("#000000", "#ffffff", 0.5)).toBe("#808080");
  });
});

describe("contrast - readableOn", () => {
  it("escolhe preto ou branco, o que tiver mais contraste com o fundo", () => {
    expect(readableOn("#f2d531")).toBe("#000000");
    expect(readableOn("#2450e0")).toBe("#ffffff");
    // Para qualquer fundo, a melhor das duas passa de 4,5:1.
    ["#777777", "#808080", "#e0a100", "#3fb37f", "#ff00ff"].forEach((bg) => {
      expect(contrastRatio(readableOn(bg), bg)).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe("contrast - ensureContrast", () => {
  it("devolve a própria cor quando ela já passa", () => {
    expect(ensureContrast("#1a1d22", "#ffffff", 4.5)).toBe("#1a1d22");
  });

  it("escurece sobre fundo claro até atingir o mínimo, sem passar muito dele", () => {
    const fixed = ensureContrast("#9aa3ae", "#ffffff", 4.5);
    expect(contrastRatio(fixed, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fixed, "#ffffff")).toBeLessThan(5);
    expect(relativeLuminance(fixed)).toBeLessThan(relativeLuminance("#9aa3ae"));
  });

  it("clareia sobre fundo escuro", () => {
    const fixed = ensureContrast("#2f5ef5", "#20242b", 4.5);
    expect(contrastRatio(fixed, "#20242b")).toBeGreaterThanOrEqual(4.5);
    expect(relativeLuminance(fixed)).toBeGreaterThan(relativeLuminance("#2f5ef5"));
  });

  it("aceita vários fundos e passa em todos", () => {
    const fixed = ensureContrast("#7f9a8b", ["#1f3a2e", "#2a4438"], 4.5);
    expect(contrastRatio(fixed, "#1f3a2e")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fixed, "#2a4438")).toBeGreaterThanOrEqual(4.5);
  });

  it("devolve o extremo mais legível quando o mínimo é inatingível", () => {
    expect(ensureContrast("#777777", "#777777", 21)).toBe("#000000");
  });
});
