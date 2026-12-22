import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM } from "./fixtures/dom-factory.js";
import { loadApp } from "./helpers/app-loader.js";

// O jsdom não calcula layout: aqui se confere a estrutura do cartão e as regras de quebra.
// As larguras reais só podem ser conferidas no navegador.
const MIN_VALUE_WIDTH = 138;

let appUtils;
let style;

beforeEach(async () => {
  createPopupDOM();
  // Só as regras fora de at-rules: valem em qualquer largura de janela.
  style = document.createElement("style");
  style.textContent = readFileSync(resolve("src/styles/popup.css"), "utf8");
  document.head.append(style);
  [...style.sheet.cssRules].forEach((rule, index, all) => {
    const position = all.length - 1 - index;
    if (!style.sheet.cssRules[position].selectorText) style.sheet.deleteRule(position);
  });
  appUtils = await loadApp(createChromeMock({
    scanFields: [{
      key: "#cpf::0", selector: "#cpf", label: "CPF", inferredType: "cpf", tagName: "input",
      inputType: "text", selectorRule: "id", selectorStatus: "stable", selectorSuggestion: "", locatorName: ""
    }]
  }));
});

afterEach(() => {
  appUtils.cleanup();
  style.remove();
});

const valueRow = () => document.querySelector(".page-field .page-field-value-row");

describe("cartão de campo - largura do valor", () => {
  it("o valor reserva ao menos 138 px e a linha quebra quando não cabe, sem depender da janela", () => {
    const value = getComputedStyle(valueRow().querySelector(".page-field-fixed-value"));

    expect(getComputedStyle(valueRow()).flexWrap).toBe("wrap");
    expect(parseFloat(value.flexBasis)).toBeGreaterThanOrEqual(MIN_VALUE_WIDTH);
    expect(value.flexBasis).toMatch(/px$/);
  });

  it("Fixar, Valor próprio e Preencher descem juntos e também quebram entre si", () => {
    const controls = valueRow().lastElementChild;

    expect([...valueRow().children].map((child) => child.className)).toEqual([
      "page-field-fixed-value",
      "page-field-value-controls"
    ]);
    expect(controls.querySelectorAll(".page-field-fixed-toggle, .page-field-own-value-toggle, .page-field-fill")).toHaveLength(3);
    expect(getComputedStyle(controls).flexWrap).toBe("wrap");
  });

  it("mantém a ordem do Tab: valor, Fixar, Valor próprio, Preencher", () => {
    const order = [...valueRow().querySelectorAll("input, button")].map((item) => item.getAttribute("qa-selector"));

    expect(order).toEqual([
      "fields-item-input-value",
      "fields-item-checkbox-fixed",
      "fields-item-checkbox-own-value",
      "fields-item-button-fill"
    ]);
  });
});
