import { afterEach, describe, expect, it } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";
import { validarCPF } from "../src/scripts/generators.js";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createContentPageDOM, createPopupDOM } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, getLastSentMessage } from "./helpers/interaction.js";

const PAGE_URL = "https://sistema.example.test/cadastro";

const scanned = (selector, label, inferredType, inputType = "text") => ({
  key: `${selector}::0`,
  selector,
  label,
  inferredType,
  tagName: "input",
  inputType,
  selectorRule: "id",
  selectorStatus: "stable",
  selectorSuggestion: "",
  locatorName: ""
});

// Formulário do critério de aceite: CPF, e-mail e confirmação, Pix e senha e confirmação.
const formFields = [
  scanned("#cpf", "CPF", "cpf"),
  scanned("#email", "E-mail", "email", "email"),
  scanned("#email-confirm", "Confirmar e-mail", "email", "email"),
  scanned("#pix", "Chave Pix", "pixKey"),
  scanned("#senha", "Senha", "password", "password"),
  scanned("#senha-confirm", "Confirmar senha", "password", "password"),
  scanned("#cpf-conjuge", "CPF do cônjuge", "cpf")
];

let appUtils;
let chromeMock;

async function setup(overrides = {}) {
  createPopupDOM();
  chromeMock = createChromeMock({ scanFields: formFields, activeTab: { id: 10, url: PAGE_URL }, ...overrides });
  appUtils = await loadApp(chromeMock);
  document.querySelector("#pix-type").value = "cpf";
}

afterEach(() => {
  appUtils.cleanup();
});

const row = (selector) => [...document.querySelectorAll(".page-field")]
  .find((item) => item.querySelector(".page-field-selector").value === selector);

function fillAllValues() {
  appUtils.clearSentMessages();
  click("#fill-all-button");
  const message = getLastSentMessage(chromeMock, ACTIONS.FILL_ALL);
  return Object.fromEntries(message.fields.map((field) => [field.selector, field.value]));
}

function toggle(element, checked) {
  element.checked = checked;
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

const ownValueToggle = (selector) => row(selector).querySelector(".page-field-own-value-toggle");
const sameValueToggle = () => document.querySelector("#same-value-toggle");

describe("Preencher todos coerente", () => {
  it("usa o mesmo CPF, e-mail e senha na execução, e a chave Pix sai do CPF", async () => {
    await setup();

    const values = fillAllValues();

    expect(validarCPF(values["#cpf"])).toBe(true);
    expect(values["#cpf-conjuge"]).toBe(values["#cpf"]);
    expect(values["#pix"]).toBe(values["#cpf"].replace(/\D/g, ""));
    expect(values["#email-confirm"]).toBe(values["#email"]);
    expect(values["#senha-confirm"]).toBe(values["#senha"]);
  });

  it("sorteia de novo a cada clique", async () => {
    await setup();
    const first = fillAllValues();
    const second = fillAllValues();
    expect(second["#senha"]).not.toBe(first["#senha"]);
  });

  it("gera valor próprio no campo marcado com Valor próprio", async () => {
    await setup();
    toggle(ownValueToggle("#cpf-conjuge"), true);

    const values = fillAllValues();

    expect(values["#cpf-conjuge"]).not.toBe(values["#cpf"]);
    expect(validarCPF(values["#cpf-conjuge"])).toBe(true);
    expect(values["#pix"]).toBe(values["#cpf"].replace(/\D/g, ""));
  });

  it("gera um valor por campo com a opção desligada, mas a confirmação continua igual", async () => {
    await setup();
    expect(sameValueToggle().checked).toBe(true);
    toggle(sameValueToggle(), false);

    const values = fillAllValues();

    expect(values["#cpf-conjuge"]).not.toBe(values["#cpf"]);
    expect(values["#senha-confirm"]).toBe(values["#senha"]);
  });

  it("mantém o valor do campo fixado", async () => {
    await setup();
    const cpfRow = row("#cpf");
    toggle(cpfRow.querySelector(".page-field-fixed-toggle"), true);
    const input = cpfRow.querySelector(".page-field-fixed-value");
    input.value = "529.982.247-25";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    const values = fillAllValues();

    expect(values["#cpf"]).toBe("529.982.247-25");
    expect(validarCPF(values["#cpf-conjuge"])).toBe(true);
  });
});

describe("Preencher da linha de confirmação", () => {
  it("copia o valor atual do campo de origem", async () => {
    await setup();
    click(`.page-field[data-index="4"] [data-action='fill']`);
    const source = getLastSentMessage(chromeMock, ACTIONS.FILL_FIELD);
    expect(source.selector).toBe("#senha");

    appUtils.clearSentMessages();
    row("#senha-confirm").querySelector("[data-action='fill']").click();
    const confirmation = getLastSentMessage(chromeMock, ACTIONS.FILL_FIELD);

    expect(confirmation.selector).toBe("#senha-confirm");
    expect(confirmation.value).toBe(source.value);
  });

  it("gera um valor quando a origem ainda não tem valor", async () => {
    await setup();
    row("#email-confirm").querySelector("[data-action='fill']").click();
    const message = getLastSentMessage(chromeMock, ACTIONS.FILL_FIELD);
    expect(message.value).toMatch(/@/);
  });

  it("mostra a etiqueta Repete com o nome da origem só nas confirmações", async () => {
    await setup();
    const chip = row("#senha-confirm").querySelector(".chip-repeats");
    expect(chip.hidden).toBe(false);
    expect(chip.textContent.trim()).toBe("Repete: Senha");
    expect(row("#senha").querySelector(".chip-repeats").hidden).toBe(true);

    toggle(ownValueToggle("#senha-confirm"), true);
    expect(row("#senha-confirm").querySelector(".chip-repeats").hidden).toBe(true);
  });

  it("esconde a etiqueta quando a origem deixa de ser do mesmo tipo", async () => {
    await setup();
    const senhaRow = row("#senha");
    senhaRow.querySelector(".page-field-type").click();
    senhaRow.querySelector('.page-field-type-option[value="username"]').click();

    expect(row("#senha-confirm").querySelector(".chip-repeats").hidden).toBe(true);
  });

  it("atualiza o nome da origem na etiqueta ao renomear o campo", async () => {
    await setup();
    const senhaRow = row("#senha");
    senhaRow.querySelector(".page-field-edit-label").click();
    const editor = senhaRow.querySelector(".page-field-label-editor");
    editor.value = "Senha de acesso";
    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

    expect(row("#senha-confirm").querySelector(".chip-repeats").textContent.trim()).toBe("Repete: Senha de acesso");
  });
});

describe("Persistência da opção e do Valor próprio", () => {
  const savedProfile = (extra = {}) => ({
    id: "perfil-1",
    name: "Cadastro",
    pageUrl: PAGE_URL,
    fields: formFields.map((field) => ({ ...field, dataType: field.inferredType, fixed: false, fixedValue: "" })),
    ...extra
  });
  const storedProfile = () => appUtils.getStorageData()["fakedata-field-mappings"]["https://sistema.example.test"].pages[0];

  it("liga a opção em perfis antigos, sem o campo salvo", async () => {
    await setup({ profiles: [savedProfile()] });
    expect(sameValueToggle().checked).toBe(true);
    expect(ownValueToggle("#cpf-conjuge").checked).toBe(false);
  });

  it("restaura a opção e o Valor próprio do perfil", async () => {
    const profile = savedProfile({ sameValueByType: false });
    profile.fields[6].ownValue = true;
    await setup({ profiles: [profile] });

    expect(sameValueToggle().checked).toBe(false);
    expect(ownValueToggle("#cpf-conjuge").checked).toBe(true);
  });

  it("salva o Valor próprio e a opção no mapeamento", async () => {
    await setup({ profiles: [savedProfile()] });
    toggle(ownValueToggle("#cpf-conjuge"), true);

    click("#save-mappings-button");

    const stored = storedProfile();
    expect(stored.fields.find((field) => field.selector === "#cpf-conjuge").ownValue).toBe(true);
    expect(stored.fields.find((field) => field.selector === "#cpf").ownValue).toBe(false);
    expect(stored.sameValueByType).toBe(true);
  });

  it("avisa quando não consegue salvar o mapeamento", async () => {
    await setup({ profiles: [savedProfile()] });
    chromeMock.storage.local.set.mockImplementation((items, callback = () => {}) => {
      chromeMock.runtime.lastError = { message: "QUOTA_BYTES quota exceeded" };
      try { callback(); } finally { chromeMock.runtime.lastError = null; }
    });

    click("#save-mappings-button");

    expect(document.querySelector("#page-fields-status").textContent).toBe("Não foi possível salvar o mapeamento.");
  });

  it("não grava nada ao mudar a opção sem perfil selecionado", async () => {
    await setup();
    chromeMock.storage.local.set.mockClear();

    toggle(sameValueToggle(), false);

    expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
    expect(fillAllValues()["#cpf-conjuge"]).not.toBe(undefined);
  });

  it("grava a opção no perfil selecionado assim que muda", async () => {
    await setup({ profiles: [savedProfile()] });

    toggle(sameValueToggle(), false);
    await nextTick();

    expect(storedProfile().sameValueByType).toBe(false);
  });

  it("avisa quando não consegue gravar a opção", async () => {
    await setup({ profiles: [savedProfile()] });
    const originalSet = chromeMock.storage.local.set.getMockImplementation();
    chromeMock.storage.local.set.mockImplementation((items, callback = () => {}) => {
      chromeMock.runtime.lastError = { message: "QUOTA_BYTES quota exceeded" };
      try { callback(); } finally { chromeMock.runtime.lastError = null; }
    });

    toggle(sameValueToggle(), false);
    await nextTick();

    expect(document.querySelector("#page-fields-status").textContent).toBe("Não foi possível salvar a opção no mapeamento.");
    chromeMock.storage.local.set.mockImplementation(originalSet);
  });
});

// Página real lida pelo selector-engine, como o content script faz, e entregue ao popup.
async function setupFromPage(html, overrides = {}) {
  createContentPageDOM({ html: `<!doctype html><body>${html}</body>` });
  const { scan } = await import("../src/scripts/selector-engine.js");
  const scanFields = scan();
  await setup({ scanFields, ...overrides });
  return scanFields;
}

describe("Campos lidos da página: e-mail secundário", () => {
  const page = `
    <label for="m1">E-mail</label><input id="m1" type="email">
    <label for="m2">E-mail secundário</label><input id="m2" type="email">
    <label for="m3">Confirme o e-mail</label><input id="m3" type="email">`;

  it("recebe outro endereço, e a confirmação copia o principal", async () => {
    await setupFromPage(page);

    const values = fillAllValues();

    expect(values["#m2"]).toMatch(/@/);
    expect(values["#m2"]).not.toBe(values["#m1"]);
    expect(values["#m3"]).toBe(values["#m1"]);
  });

  it("a confirmação copia o principal também com a opção desligada", async () => {
    await setupFromPage(page);
    toggle(sameValueToggle(), false);

    const values = fillAllValues();

    expect(values["#m3"]).toBe(values["#m1"]);
    expect(values["#m2"]).not.toBe(values["#m1"]);
  });
});

describe("Campos lidos da página: rótulo só por aria-label", () => {
  const page = `
    <input id="e1" type="email" aria-label="E-mail">
    <input id="e2" type="email" aria-label="Confirme o e-mail">`;

  it("mostra o aria-label como nome e a etiqueta Repete", async () => {
    await setupFromPage(page);

    expect(row("#e2").querySelector(".page-field-label").textContent).toBe("Confirme o e-mail");
    expect(row("#e2").querySelector(".chip-repeats").hidden).toBe(false);
    expect(row("#e2").querySelector(".chip-repeats").textContent.trim()).toBe("Repete: E-mail");
    expect(row("#e1").querySelector(".chip-repeats").hidden).toBe(true);
  });

  it.each([true, false])("a confirmação copia a origem com a opção de mesmo valor em %s", async (sameValue) => {
    await setupFromPage(page);
    toggle(sameValueToggle(), sameValue);

    const values = fillAllValues();

    expect(values["#e1"]).toMatch(/@/);
    expect(values["#e2"]).toBe(values["#e1"]);
  });

  it("reconhece a confirmação por aria-labelledby", async () => {
    await setupFromPage(`
      <b id="t1">E-mail</b><b id="t2">Confirme o e-mail</b><br>
      <input id="e1" type="email" aria-labelledby="t1"><br>
      <input id="e2" type="email" aria-labelledby="t2">`);
    expect(row("#e2").querySelector(".chip-repeats").textContent.trim()).toBe("Repete: E-mail");
  });

  it("mapeamento salvo antes mantém o nome salvo e passa a reconhecer a confirmação", async () => {
    const savedField = (selector, label) => ({
      ...scanned(selector, label, "email", "email"), dataType: "email", fixed: false, fixedValue: "",
      locatorName: `cadastro-${label.replace(" ", "-")}-email`
    });
    await setupFromPage(page, {
      profiles: [{ id: "antigo", name: "Cadastro", pageUrl: PAGE_URL, fields: [savedField("#e1", "input 1"), savedField("#e2", "input 2")] }]
    });
    toggle(sameValueToggle(), false);

    expect(row("#e2").querySelector(".page-field-label").textContent).toBe("input 2");
    const values = fillAllValues();
    expect(values["#e2"]).toBe(values["#e1"]);
  });
});
