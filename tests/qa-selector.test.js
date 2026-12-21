import { describe, expect, it } from "vitest";
import { QA_SELECTOR_PATTERN, qaSelector, qaSelectorAttr, toQaSlug } from "../src/scripts/domain/qa-selector.js";

describe("toQaSlug", () => {
  it("remove acentos e deixa só letras minúsculas, dígitos e hífen", () => {
    expect(toQaSlug("CPF")).toBe("cpf");
    expect(toQaSlug("Endereço")).toBe("endereco");
    expect(toQaSlug("Título de eleitor")).toBe("titulo-de-eleitor");
    expect(toQaSlug("Citroën")).toBe("citroen");
  });

  it("troca pontuação e espaços repetidos por um único hífen, sem hífen nas pontas", () => {
    expect(toQaSlug("Peso / Altura")).toBe("peso-altura");
    expect(toQaSlug("Cartão (teste)")).toBe("cartao-teste");
    expect(toQaSlug("PIS/PASEP")).toBe("pis-pasep");
    expect(toQaSlug("  Data nasc.  ")).toBe("data-nasc");
    expect(toQaSlug("--a__b--")).toBe("a-b");
  });

  it("não quebra palavras com maiúsculas no meio (a chave vira uma palavra só)", () => {
    expect(toQaSlug("WhatsApp")).toBe("whatsapp");
    expect(toQaSlug("E-mail")).toBe("e-mail");
  });

  it("não deixa passar caracteres que quebram HTML ou seletor CSS", () => {
    expect(toQaSlug('"><img src=x onerror=alert(1)>')).toBe("img-src-x-onerror-alert-1");
    expect(toQaSlug("a'b\"c<d>e&f")).toBe("a-b-c-d-e-f");
    expect(toQaSlug("日本")).toBe("");
  });

  it("aceita valores vazios ou não textuais sem lançar erro", () => {
    expect(toQaSlug("")).toBe("");
    expect(toQaSlug(null)).toBe("");
    expect(toQaSlug(undefined)).toBe("");
    expect(toQaSlug(2026)).toBe("2026");
  });
});

describe("qaSelector", () => {
  it("junta a base ao identificador normalizado", () => {
    expect(qaSelector("result-field-copy", "CPF")).toBe("result-field-copy-cpf");
    expect(qaSelector("vehicle-catalog-model-remove", "Fiat", "Uno Mille")).toBe("vehicle-catalog-model-remove-fiat-uno-mille");
  });

  it("usa só a base quando não há identificador aproveitável", () => {
    expect(qaSelector("fields-item-row")).toBe("fields-item-row");
    expect(qaSelector("result-field-copy", "日本")).toBe("result-field-copy");
    expect(qaSelector("result-field-copy", null, "")).toBe("result-field-copy");
  });

  it("sempre devolve um valor no padrão kebab-case com ao menos três partes", () => {
    ["result-field-copy-cpf", qaSelector("result-field-copy", "Endereço")].forEach((value) => {
      expect(value).toMatch(QA_SELECTOR_PATTERN);
    });
    expect("Result-Field").not.toMatch(QA_SELECTOR_PATTERN);
    expect("result-field").not.toMatch(QA_SELECTOR_PATTERN);
    expect("result--field-copy").not.toMatch(QA_SELECTOR_PATTERN);
    expect("result-field-copy-").not.toMatch(QA_SELECTOR_PATTERN);
    expect("result_field_copy").not.toMatch(QA_SELECTOR_PATTERN);
  });
});

describe("qaSelectorAttr", () => {
  it("monta o atributo para HTML em string, já escapado", () => {
    expect(qaSelectorAttr("result-field-copy", "CPF")).toBe(' qa-selector="result-field-copy-cpf"');
    expect(qaSelectorAttr("result-field-copy", '"><script>')).toBe(' qa-selector="result-field-copy-script"');
  });
});
