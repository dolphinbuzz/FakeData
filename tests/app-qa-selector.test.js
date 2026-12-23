import { afterEach, describe, expect, it } from "vitest";
import { MAPPING_TYPES } from "../src/scripts/data/mapping-types.js";
import { SHORTCUT_ACTIONS } from "../src/scripts/domain/keyboard-shortcuts.js";
import { QA_SELECTOR_PATTERN, toQaSlug } from "../src/scripts/domain/qa-selector.js";
import { ENDPOINT_REQUEST_PREFIX, ENDPOINT_SESSION_KEY, sanitizeCapturedRequest } from "../src/scripts/domain/endpoint-capture.js";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click } from "./helpers/interaction.js";
import { findDuplicates, findInvalidQaValues, findMissingQaSelectors, qa, qaAll, qaValues } from "./helpers/qa-selector.js";

const SITE = "https://sistema.example.test";
const profile = {
  id: "perfil-cadastro",
  name: "Cadastro de cliente",
  pageUrl: `${SITE}/cadastro`,
  fields: [
    { ...scannedFields[0], dataType: "email", selectorRule: "id", selectorSuggestion: "" },
    { ...scannedFields[1], dataType: "cpf", selectorRule: "id", selectorSuggestion: "" }
  ]
};

let appUtils;

async function setup({ profiles = [], vehicleCatalog = [] } = {}) {
  createPopupDOM();
  const chromeMock = createChromeMock({ scanFields: scannedFields, profiles, vehicleCatalog });
  appUtils = await loadApp(chromeMock);
  await nextTick();
}

// Valores com chave (ex.: result-field-copy-cpf) não podem se repetir dentro da mesma lista.
function keyedValues(root, prefix) {
  return qaValues(root).filter((value) => value.startsWith(prefix));
}

afterEach(() => {
  if (appUtils) appUtils.cleanup();
  appUtils = null;
});

describe("qa-selector - linhas de campos mapeados", () => {
  it("cada linha tem o valor base e os controles de linha, sem índice no valor", async () => {
    await setup();
    const rows = qaAll("fields-item-row");
    expect(rows).toHaveLength(scannedFields.length);
    rows.forEach((row) => {
      expect(row.classList.contains("page-field")).toBe(true);
      expect(qa("fields-item-input-label", row).classList.contains("page-field-label-editor")).toBe(true);
      expect(qa("fields-item-button-edit-label", row)).not.toBeNull();
      expect(qa("fields-item-button-type", row).getAttribute("role")).toBe("combobox");
      expect(qa("fields-item-input-type-search", row)).not.toBeNull();
      expect(qa("fields-item-list-types", row).getAttribute("role")).toBe("listbox");
      expect(qa("fields-item-input-selector", row).classList.contains("page-field-selector")).toBe(true);
      expect(qa("fields-item-input-value", row)).not.toBeNull();
      expect(qa("fields-item-checkbox-fixed", row).type).toBe("checkbox");
      expect(qa("fields-item-button-fill", row).dataset.action).toBe("fill");
      expect(qa("fields-item-button-mark", row).dataset.action).toBe("highlight");
      expect(qa("fields-item-button-locate", row).dataset.action).toBe("locate");
      expect(qa("fields-item-button-capture", row).dataset.action).toBe("target");
      expect(qaValues(row).every((value) => !/\d+$/.test(value) || value.startsWith("fields-item-option-type-"))).toBe(true);
    });
    expect(findMissingQaSelectors(document.querySelector("#page-fields"))).toEqual([]);
    expect(findInvalidQaValues(document.querySelector("#page-fields"))).toEqual([]);
  });

  it("as opções de tipo usam o identificador do tipo de mapeamento, também depois de filtrar", async () => {
    await setup();
    const row = qaAll("fields-item-row")[1];
    const options = [...row.querySelectorAll(".page-field-type-option")];
    expect(options.map((option) => option.getAttribute("qa-selector")))
      .toEqual(options.map((option) => `fields-item-option-type-${toQaSlug(option.value)}`));
    expect(findDuplicates(keyedValues(row, "fields-item-option-type-"))).toEqual([]);
    expect(options).toHaveLength(MAPPING_TYPES.length);

    qa("fields-item-button-type", row).click();
    const search = qa("fields-item-input-type-search", row);
    search.value = "cpf";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(qa("fields-item-option-type-cpf", row).value).toBe("cpf");
    expect(qa("fields-item-text-no-types", row).hidden).toBe(true);
  });
});

describe("qa-selector - resultado de Gerar dados e histórico", () => {
  it.each(["person", "vehicle", "company"])("identifica cada campo de %s pela chave do dado", async (type) => {
    await setup();
    click("#generator-tab");
    click(`[data-type='${type}']`);
    click("#generate-button");
    await nextTick();

    const resultList = qa("result-list-fields");
    const rows = qaAll("result-field-row", resultList);
    expect(rows.length).toBeGreaterThan(3);
    rows.forEach((row) => {
      const copy = row.querySelector(".copy-field-button");
      const key = copy.getAttribute("qa-selector").replace("result-field-copy-", "");
      expect(copy.getAttribute("qa-selector")).toMatch(QA_SELECTOR_PATTERN);
      expect(qa(`result-field-value-${key}`, row).textContent).toBe(copy.dataset.value);
      expect(qa(`result-field-label-${key}`, row)).not.toBeNull();
    });
    expect(findDuplicates(keyedValues(resultList, "result-field-"))
      .filter((value) => value !== "result-field-row")).toEqual([]);
    expect(findMissingQaSelectors(resultList)).toEqual([]);
    expect(findInvalidQaValues(resultList)).toEqual([]);
  });

  it("CPF de Pessoa fica em result-field-copy-cpf e os grupos pelo título", async () => {
    await setup();
    click("#generator-tab");
    click("#generate-button");
    await nextTick();

    const copy = qa("result-field-copy-cpf");
    expect(copy.getAttribute("aria-label")).toBe("Copiar CPF");
    expect(qa("result-field-value-cpf").textContent).toMatch(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
    // A chave exportada é "Endereço" (exibida como "Rua"): o valor segue a chave, não o rótulo.
    expect(qa("result-field-label-endereco").textContent).toBe("Rua");
    expect(qaAll("result-group-section").length).toBeGreaterThan(1);
    expect(qa("result-group-summary-identificacao").closest("details").dataset.group).toBe("Identificação");
    expect(qa("result-group-summary-endereco")).not.toBeNull();
  });

  it("as entradas do histórico têm valor base e o item vazio tem o próprio valor", async () => {
    await setup();
    click("#generator-tab");
    click("#generate-button");
    await nextTick();
    click("#generate-button");
    await nextTick();

    const history = qa("history-select-entries");
    expect(qa("history-option-placeholder", history).value).toBe("");
    const entries = qaAll("history-option-entry", history);
    expect(entries).toHaveLength(2);
    entries.forEach((entry) => expect(entry.value).not.toBe(""));
  });
});

describe("qa-selector - editor de seletores", () => {
  it("marca perfis, campos e o formulário de Adicionar seletor", async () => {
    await setup({ profiles: [profile] });
    click("#selector-edition-mapping-tab");
    await nextTick();

    const list = qa("selector-editor-list-profiles");
    expect(qaAll("selector-editor-item-site", list)).toHaveLength(1);
    expect(qaAll("selector-editor-item-profile", list)).toHaveLength(1);
    // A lixeira da linha usa o id do mapeamento, como o botão de abrir.
    expect(qa("selector-editor-button-trash-perfil-cadastro", list).getAttribute("aria-label")).toBe("Excluir mapeamento Cadastro de cliente");
    qa("selector-editor-button-toggle-perfil-cadastro", list).click();
    await nextTick();

    ["selector-editor-button-save", "selector-editor-button-copy-as", "selector-editor-menu-copy",
      "selector-editor-menuitem-copy-json", "selector-editor-menuitem-copy-playwright", "selector-editor-button-add",
      "selector-editor-form-add", "selector-editor-input-add-name", "selector-editor-input-add-selector",
      "selector-editor-select-add-type", "selector-editor-text-add-error", "selector-editor-button-add-insert",
      "selector-editor-button-add-cancel", "selector-editor-input-name", "selector-editor-text-error",
      "selector-editor-text-feedback", "selector-editor-button-delete-profile"]
      .forEach((value) => expect(qaAll(value, list), value).toHaveLength(1));

    const fields = qaAll("selector-editor-item-field", list);
    expect(fields).toHaveLength(2);
    expect(qa("selector-editor-input-selector", fields[1]).value).toBe("#cpf");
    expect(qa("selector-editor-select-type", fields[1]).value).toBe("cpf");
    expect(qa("selector-editor-button-remove-field", fields[1])).not.toBeNull();
    expect(qa("selector-editor-button-mark", fields[1])).not.toBeNull();
    expect(findMissingQaSelectors(list)).toEqual([]);
    expect(findInvalidQaValues(list)).toEqual([]);
  });

  it("mapeamento sem campos mostra a mensagem com valor próprio", async () => {
    await setup({ profiles: [{ ...profile, fields: [] }] });
    click("#selector-edition-mapping-tab");
    await nextTick();
    qa("selector-editor-button-toggle-perfil-cadastro").click();
    await nextTick();
    expect(qa("selector-editor-text-empty").textContent).toContain("não tem campos");
  });
});

describe("qa-selector - catálogo de veículos", () => {
  it("identifica marcas e modelos pelo nome normalizado", async () => {
    await setup({ vehicleCatalog: [{ marca: "Citroën Café", modelos: ["C4 Cactus"] }] });
    click("#generator-tab");
    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");
    await nextTick();

    const list = qa("vehicle-catalog-list-brands");
    const brands = qaAll("vehicle-catalog-item-brand", list);
    expect(brands.length).toBeGreaterThan(5);
    const custom = qa("vehicle-catalog-brand-summary-citroen-cafe", list).closest("details");
    expect(qa("vehicle-catalog-brand-edit-citroen-cafe", custom).dataset.editBrand).toBe("Citroën Café");
    expect(qa("vehicle-catalog-brand-remove-citroen-cafe", custom).dataset.removeBrand).toBe("Citroën Café");
    expect(qa("vehicle-catalog-model-edit-citroen-cafe-c4-cactus", custom).dataset.model).toBe("C4 Cactus");
    expect(qa("vehicle-catalog-model-remove-citroen-cafe-c4-cactus", custom).dataset.model).toBe("C4 Cactus");
    expect(qa("vehicle-catalog-brand-summary-fiat", list)).not.toBeNull();
    expect(findDuplicates(keyedValues(list, "vehicle-catalog-brand-"))).toEqual([]);
    expect(findDuplicates(keyedValues(list, "vehicle-catalog-model-"))).toEqual([]);
    expect(findMissingQaSelectors(list)).toEqual([]);
    expect(findInvalidQaValues(list)).toEqual([]);
  });

  it("nome com HTML vira só letras e hífens no valor, sem injetar elementos", async () => {
    await setup({ vehicleCatalog: [{ marca: "\"><img src=x>", modelos: ["A'B"] }] });
    click("#generator-tab");
    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");
    await nextTick();

    const list = qa("vehicle-catalog-list-brands");
    expect(list.querySelector("img")).toBeNull();
    expect(qa("vehicle-catalog-brand-summary-img-src-x", list)).not.toBeNull();
    expect(qa("vehicle-catalog-model-remove-img-src-x-a-b", list)).not.toBeNull();
    expect(findInvalidQaValues(list)).toEqual([]);
  });
});

describe("qa-selector - modal de atalhos", () => {
  it("cada atalho é identificado pelo id da ação", async () => {
    await setup();
    click("#more-actions-button");
    click("#shortcuts-menu-button");

    const list = qa("shortcuts-modal-list-items");
    expect(qaAll("shortcuts-modal-item-row", list)).toHaveLength(SHORTCUT_ACTIONS.length);
    SHORTCUT_ACTIONS.forEach(({ id }) => {
      expect(qa(`shortcuts-modal-button-key-${id}`, list).dataset.shortcutId).toBe(id);
    });
    expect(findMissingQaSelectors(list)).toEqual([]);
  });
});

describe("qa-selector - endpoints", () => {
  it("cada requisição tem o valor base e os controles da linha e dos detalhes, sem índice no valor", async () => {
    createPopupDOM();
    const chromeMock = createChromeMock({ windowType: "tab", activeTab: { id: 10, url: `${SITE}/cadastro`, active: true } });
    const record = (id, overrides) => ({
      ...sanitizeCapturedRequest({ type: "fetch", method: "GET", headers: [["Accept", "application/json"]], ...overrides }),
      id,
      capturedAt: Number(id.slice(1))
    });
    chromeMock.__testUtils.setSessionData({
      [ENDPOINT_SESSION_KEY]: { active: false, tabId: 10, origin: SITE },
      [`${ENDPOINT_REQUEST_PREFIX}r1`]: record("r1", { method: "POST", url: `${SITE}/api/login`, body: '{"a":1}' }),
      [`${ENDPOINT_REQUEST_PREFIX}r2`]: record("r2", { url: `${SITE}/api/me` })
    });
    appUtils = await loadApp(chromeMock);
    await nextTick();
    click("#endpoint-mapping-tab");
    for (let index = 0; index < 5; index += 1) await nextTick();

    const list = qa("endpoints-list-requests");
    const rows = qaAll("endpoints-item-row", list);
    expect(rows).toHaveLength(2);
    rows.forEach((row) => qa("endpoints-item-button-expand", row).click());
    const textarea = qa("endpoints-item-input-curl", qaAll("endpoints-item-row", list)[0]);
    textarea.value = "curl 'https://sem-fechar";
    qa("endpoints-item-button-save", qaAll("endpoints-item-row", list)[0]).click();
    await nextTick();

    const first = qaAll("endpoints-item-row", list)[0];
    [
      "endpoints-item-button-expand", "endpoints-item-button-curl", "endpoints-item-button-remove",
      "endpoints-item-panel-detail", "endpoints-item-text-method", "endpoints-item-text-url",
      "endpoints-item-list-headers", "endpoints-item-text-body", "endpoints-item-input-curl",
      "endpoints-item-text-error", "endpoints-item-text-notice", "endpoints-item-button-save",
      "endpoints-item-button-restore"
    ].forEach((value) => expect(qa(value, first), value).not.toBeNull());
    expect(findMissingQaSelectors(list)).toEqual([]);
    expect(findInvalidQaValues(list)).toEqual([]);
    expect(qaValues(list).filter((value) => /\d/.test(value))).toEqual([]);
  });
});

describe("qa-selector - tela inteira depois de usar a extensão", () => {
  it("nenhum elemento interativo fica sem qa-selector e nenhum valor sai do padrão", async () => {
    await setup({ profiles: [profile], vehicleCatalog: [{ marca: "Troller", modelos: ["T4"] }] });
    qa("fields-item-button-type").click();
    click("#selector-edition-mapping-tab");
    await nextTick();
    qa("selector-editor-button-toggle-perfil-cadastro").click();
    await nextTick();
    click("#generator-tab");
    click("#generate-button");
    await nextTick();
    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");
    click("#more-actions-button");
    click("#shortcuts-menu-button");

    expect(findMissingQaSelectors(document)).toEqual([]);
    expect(findInvalidQaValues(document)).toEqual([]);
  });
});
