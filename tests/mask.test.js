import { describe, expect, it } from "vitest";
import { applyMask, generateMaskedValue, validateMask } from "../src/scripts/domain/mask.js";

describe("máscara customizada", () => {
  it("aplica máscara com dígitos, letras e alfanuméricos", () => {
    expect(applyMask("12345678900", "###.###.###-##")).toBe("123.456.789-00");
    expect(applyMask("abcDEF123", "AAA-***")).toBe("abc-DEF");
    expect(applyMask("123", "(##) ####")).toBe("(12) 3");
  });

  it("trunca valores maiores que a máscara", () => {
    expect(applyMask("123456", "##-##")).toBe("12-34");
  });

  it("gera valores mascarados usando a fonte aleatória", () => {
    const valores = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9];
    let indice = 0;
    const random = () => valores[indice++ % valores.length];

    expect(generateMaskedValue("##.##", random)).toMatch(/^\d{2}\.\d{2}$/);
    expect(generateMaskedValue("AAA", random)).toMatch(/^[a-z]{3}$/);
    expect(generateMaskedValue("***", random)).toMatch(/^[a-z0-9]{3}$/);
  });

  it("mantém literais da máscara", () => {
    expect(generateMaskedValue("(##) ####-####", () => 0)).toBe("(00) 0000-0000");
  });

  it("valida máscaras vazias ou sem placeholders", () => {
    expect(validateMask("##")).toBe("##");
    expect(() => validateMask("")).toThrow(TypeError);
    expect(() => validateMask("   ")).toThrow(TypeError);
    expect(() => validateMask("abc")).toThrow(TypeError);
    expect(() => applyMask("1", "")).toThrow(TypeError);
  });
});
