import { describe, expect, it } from "vitest";
import {
  applyConditionalRules,
  parseConditionalRules,
  validateConditionalRules
} from "../src/scripts/domain/conditional-fill.js";

function campos() {
  return [
    { label: "Estado", value: "SP", fixed: false, fixedValue: "" },
    { label: "Cidade", value: "Santos", fixed: false, fixedValue: "" },
    { label: "Bairro", value: "", fixed: false, fixedValue: "" }
  ];
}

describe("preenchimento condicional", () => {
  it("aplica ações quando a condição é satisfeita", () => {
    const resultado = applyConditionalRules(campos(), [
      { when: { field: "Estado", equals: "SP" }, then: [{ field: "Cidade", value: "Campinas" }] }
    ]);

    expect(resultado[1].value).toBe("Campinas");
    expect(resultado[0].value).toBe("SP");
  });

  it("não altera nada quando a condição não é satisfeita", () => {
    const resultado = applyConditionalRules(campos(), [
      { when: { field: "Estado", equals: "RJ" }, then: [{ field: "Cidade", value: "Niterói" }] }
    ]);

    expect(resultado[1].value).toBe("Santos");
  });

  it("suporta operadores contains, notEquals, empty e notEmpty", () => {
    expect(applyConditionalRules(campos(), [
      { when: { field: "Cidade", operator: "contains", value: "sant" }, then: [{ field: "Bairro", value: "Centro" }] }
    ])[2].value).toBe("Centro");

    expect(applyConditionalRules(campos(), [
      { when: { field: "Estado", operator: "notEquals", value: "RJ" }, then: [{ field: "Bairro", value: "Vila" }] }
    ])[2].value).toBe("Vila");

    expect(applyConditionalRules(campos(), [
      { when: { field: "Bairro", operator: "empty" }, then: [{ field: "Cidade", value: "Vazia" }] }
    ])[1].value).toBe("Vazia");

    expect(applyConditionalRules(campos(), [
      { when: { field: "Estado", operator: "notEmpty" }, then: [{ field: "Cidade", value: "Preenchida" }] }
    ])[1].value).toBe("Preenchida");
  });

  it("considera o valor fixado como valor efetivo da condição", () => {
    const lista = campos();
    lista[0] = { ...lista[0], fixed: true, fixedValue: "CE", value: "" };

    const resultado = applyConditionalRules(lista, [
      { when: { field: "Estado", equals: "CE" }, then: [{ field: "Cidade", value: "Fortaleza" }] }
    ]);
    expect(resultado[1].value).toBe("Fortaleza");
  });

  it("ignora regras que apontam para campos inexistentes", () => {
    const resultado = applyConditionalRules(campos(), [
      { when: { field: "Inexistente", equals: "X" }, then: [{ field: "Cidade", value: "Nada" }] }
    ]);

    expect(resultado[1].value).toBe("Santos");
    expect(applyConditionalRules(campos(), [
      { when: { field: "Estado", equals: "SP" }, then: [{ field: "Inexistente", value: "Nada" }] }
    ])).toHaveLength(3);
  });

  it("não muta a lista original", () => {
    const original = campos();
    applyConditionalRules(original, [
      { when: { field: "Estado", equals: "SP" }, then: [{ field: "Cidade", value: "Campinas" }] }
    ]);

    expect(original[1].value).toBe("Santos");
  });

  it("valida o formato das regras", () => {
    expect(validateConditionalRules([])).toEqual([]);
    expect(() => validateConditionalRules({})).toThrow(TypeError);
    expect(() => validateConditionalRules([{ then: [] }])).toThrow(TypeError);
    expect(() => validateConditionalRules([{ when: {} }])).toThrow(TypeError);
    expect(() => validateConditionalRules([{ when: { field: "X", operator: "???" }, then: [{ field: "Y" }] }]))
      .toThrow(TypeError);
    expect(() => validateConditionalRules([{ when: { field: "X" }, then: [] }])).toThrow(TypeError);
    expect(() => validateConditionalRules([{ when: { field: "X" }, then: [{}] }])).toThrow(TypeError);
  });

  it("interpreta regras em JSON e rejeita JSON malformado", () => {
    const regras = parseConditionalRules(JSON.stringify([
      { when: { field: "Estado", equals: "SP" }, then: [{ field: "Cidade", value: "Campinas" }] }
    ]));
    expect(regras).toHaveLength(1);
    expect(parseConditionalRules("")).toEqual([]);
    expect(() => parseConditionalRules("{")).toThrow(SyntaxError);
  });
});
