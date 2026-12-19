import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { createPopupDOM } from "./fixtures/dom-factory.js";
import { MAPPING_TYPES } from "../src/scripts/data/mapping-types.js";
import { displayResultLabel } from "../src/scripts/domain/result-groups.js";

// Palavras em inglês que já apareceram na interface. Termos técnicos que o QA usa em inglês
// (CSS, JSON, CSV, SQL, XML, ID, URL, seed, XPath) ficam de fora de propósito.
const ENGLISH_WORDS = [
  "Selector", "Edition", "Playground", "Copy", "Save", "Delete", "Remove", "Edit", "Cancel",
  "Close", "Open", "Clear", "Fill", "Scan", "Mark", "Undo", "Export", "Import", "Settings",
  "Options", "Loading", "Search", "Email", "Checkbox", "Radio", "address", "inputs", "selects",
  "textareas", "locators?", "analytics", "race conditions?", "API key", "User agent"
];
const ENGLISH_PATTERN = new RegExp(`\\b(${ENGLISH_WORDS.join("|")})\\b`, "i");

// Junta o texto visível e os atributos lidos pelo usuário ou pelo leitor de tela.
function visibleTexts(document) {
  const texts = [];
  const walker = document.createTreeWalker(document.body, document.defaultView.NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement.closest("script, style, svg")) continue;
    const text = node.textContent.replace(/\s+/g, " ").trim();
    if (text) texts.push(text);
  }
  document.querySelectorAll("[title], [aria-label], [placeholder], [alt]").forEach((element) => {
    ["title", "aria-label", "placeholder", "alt"].forEach((attribute) => {
      const value = element.getAttribute(attribute);
      if (value) texts.push(value);
    });
  });
  texts.push(document.title);
  return texts;
}

function englishOccurrences(texts) {
  return texts.filter((text) => ENGLISH_PATTERN.test(text));
}

describe("interface em português brasileiro", () => {
  it("o popup não tem textos visíveis, títulos ou rótulos acessíveis em inglês", () => {
    const { document } = createPopupDOM().window;
    expect(englishOccurrences(visibleTexts(document))).toEqual([]);
  });

  it("a subaba de edição de seletores se chama Editar seletores", () => {
    const { document } = createPopupDOM().window;
    expect(document.getElementById("selector-edition-mapping-tab").textContent.trim()).toBe("Editar seletores");
  });

  it("a política de privacidade não tem termos em inglês", () => {
    const html = readFileSync(resolve("src/privacy.html"), "utf8");
    const { document } = new JSDOM(html).window;
    expect(englishOccurrences(visibleTexts(document))).toEqual([]);
  });

  it("os rótulos dos tipos de mapeamento estão em português", () => {
    const labels = MAPPING_TYPES.map(([, label]) => label);
    expect(englishOccurrences(labels)).toEqual([]);
  });

  it("os nomes exibidos no resultado de Gerar dados estão em português", () => {
    // As chaves continuam as mesmas (são as colunas do JSON/CSV exportado); só a exibição muda.
    const shown = ["API key", "User agent", "MAC", "Nome", "E-mail"].map(displayResultLabel);
    expect(englishOccurrences(shown)).toEqual([]);
    expect(shown).toEqual(["Chave de API", "User-Agent", "MAC", "Nome", "E-mail"]);
  });
});
