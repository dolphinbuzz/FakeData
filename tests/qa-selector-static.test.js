import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { createPopupDOM } from "./fixtures/dom-factory.js";
import { findDuplicates, findInvalidQaValues, findMissingQaSelectors, qa, qaValues } from "./helpers/qa-selector.js";

function loadPrivacyDocument() {
  return new JSDOM(readFileSync(resolve("src/privacy.html"), "utf8")).window.document;
}

function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listFiles(join(dir, entry.name)) : [join(dir, entry.name)]);
}

describe("qa-selector - popup.html estático", () => {
  it("todo elemento interativo ou contêiner de asserção tem qa-selector", () => {
    createPopupDOM();
    expect(findMissingQaSelectors(document)).toEqual([]);
  });

  it("não repete valores entre elementos estáticos", () => {
    createPopupDOM();
    expect(findDuplicates(qaValues(document))).toEqual([]);
  });

  it("usa só valores em kebab-case com ao menos três partes", () => {
    createPopupDOM();
    expect(qaValues(document).length).toBeGreaterThan(100);
    expect(findInvalidQaValues(document)).toEqual([]);
  });

  it("dá os nomes documentados aos controles principais", () => {
    createPopupDOM();
    expect(qa("generator-button-generate").id).toBe("generate-button");
    expect(qa("fields-button-fill-all").id).toBe("fill-all-button");
    expect(qa("fields-button-scan").id).toBe("scan-fields-button");
    expect(qa("app-tab-mapping").id).toBe("mapping-tab");
    expect(qa("app-tab-generator").id).toBe("generator-tab");
    expect(qa("mapping-tab-selector-editor").id).toBe("selector-edition-mapping-tab");
    expect(qa("generator-button-type-vehicle").dataset.type).toBe("vehicle");
    expect(qa("result-list-fields").id).toBe("result-fields");
    expect(qa("shortcuts-modal-dialog").getAttribute("role")).toBe("dialog");
  });
});

describe("qa-selector - privacy.html", () => {
  it("cobre os controles da página de privacidade sem repetir valores", () => {
    const doc = loadPrivacyDocument();
    expect(findMissingQaSelectors(doc)).toEqual([]);
    expect(findDuplicates(qaValues(doc))).toEqual([]);
    expect(findInvalidQaValues(doc)).toEqual([]);
    expect(qaValues(doc)).toEqual(["privacy-button-theme", "privacy-link-brasilapi", "privacy-link-repository"]);
  });
});

describe("qa-selector - só para testes", () => {
  it("nenhum CSS e nenhuma lógica da aplicação busca elementos pelo qa-selector", () => {
    const offenders = listFiles(resolve("src"))
      .filter((file) => /\.(css|js)$/.test(file))
      .filter((file) => /\[qa-selector|getAttribute\(["']qa-selector|dataset\.qa/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("o content script não marca a página testada com qa-selector", () => {
    expect(readFileSync(resolve("src/scripts/content.js"), "utf8")).not.toContain("qa-selector");
  });
});
