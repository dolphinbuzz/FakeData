import { afterEach, describe, expect, it } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, type } from "./helpers/interaction.js";
import { isValidCssSelector } from "../src/scripts/ui/selector-editor.js";

const SITE = "https://sistema.example.test";
const OTHER_SITE = "https://outro.example.test";

const profile = {
  id: "perfil-cadastro",
  name: "Cadastro de cliente",
  pageUrl: `${SITE}/cadastro`,
  fields: [
    { ...scannedFields[0], dataType: "email", selectorRule: "id", selectorSuggestion: "" },
    { ...scannedFields[1], dataType: "cpf", selectorStatus: "fragile", selectorSuggestion: "Adicione data-cy ao CPF." }
  ]
};
const otherProfile = {
  id: "perfil-outro",
  name: "Login",
  pageUrl: `${OTHER_SITE}/login`,
  fields: [{ key: "#user::0", selector: "#user", label: "Usuário", dataType: "auto" }]
};

let appUtils;
let chromeMock;

async function setup({ profiles = [profile], extraSites = {}, windowType = "tab" } = {}) {
  chromeMock = createChromeMock({ scanFields: scannedFields, profiles, windowType });
  const mappings = chromeMock.__testUtils.getStorageData()["fakedata-field-mappings"];
  chromeMock.__testUtils.setStorageData({ "fakedata-field-mappings": { ...mappings, ...extraSites } });
  createPopupDOM();
  appUtils = await loadApp(chromeMock);
}

async function openSelectorEdition() {
  click("#selector-edition-mapping-tab");
  await nextTick();
}

function profileArticle(id) {
  return document.querySelector(`.selector-editor-profile[data-profile-id="${id}"]`);
}

function storedProfile(baseUrl, id) {
  return appUtils.getStorageData()["fakedata-field-mappings"][baseUrl].pages.find((item) => item.id === id);
}

afterEach(() => {
  appUtils.cleanup();
});

describe("popup app - Selector Edition", () => {
  it("fica ao lado de Playground e alterna os painéis das subabas", async () => {
    await setup();
    const tabs = [...document.querySelectorAll(".mapping-subtabs .mapping-subtab")].map((tab) => tab.textContent.trim());
    expect(tabs).toEqual(["Automático", "Playground", "Selector Edition"]);

    await openSelectorEdition();
    expect(document.querySelector("#selector-edition-mapping-panel").hidden).toBe(false);
    expect(document.querySelector("#automatic-mapping-panel").hidden).toBe(true);
    expect(document.querySelector("#playground-mapping-panel").hidden).toBe(true);
    expect(document.querySelector("#selector-edition-mapping-tab").getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector("#automatic-mapping-tab").getAttribute("aria-selected")).toBe("false");

    click("#automatic-mapping-tab");
    expect(document.querySelector("#selector-edition-mapping-panel").hidden).toBe(true);
    expect(document.querySelector("#automatic-mapping-panel").hidden).toBe(false);
  });

  it("orienta o usuário quando não há seletores salvos", async () => {
    await setup({ profiles: [] });
    await openSelectorEdition();
    expect(document.querySelector("#selector-editor-status").textContent).toContain("Nenhum seletor salvo");
    expect(document.querySelectorAll(".selector-editor-profile")).toHaveLength(0);
  });

  it("lista os mapeamentos salvos de todos os sites, agrupados por site", async () => {
    await setup({ extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    await openSelectorEdition();

    expect([...document.querySelectorAll(".selector-editor-site")].map((el) => el.textContent)).toEqual([OTHER_SITE, SITE]);
    expect([...document.querySelectorAll(".selector-editor-name")].map((el) => el.textContent)).toEqual(["Login", "Cadastro de cliente"]);
    expect(profileArticle("perfil-cadastro").querySelector(".selector-editor-meta").textContent).toContain("2 campo(s)");
    expect(document.querySelector("#selector-editor-status").textContent).toContain("2 mapeamento(s) salvo(s)");
  });

  it("ao clicar num mapeamento mostra o seletor CSS e, ao lado, o tipo de cada campo", async () => {
    await setup();
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');

    const article = profileArticle("perfil-cadastro");
    expect(article.querySelector(".selector-editor-toggle").getAttribute("aria-expanded")).toBe("true");
    const rows = [...article.querySelectorAll(".selector-editor-field")].map((row) => ({
      label: row.querySelector(".selector-editor-field-label").textContent,
      selector: row.querySelector(".selector-editor-selector").value,
      type: row.querySelector(".selector-editor-type").value
    }));
    expect(rows).toEqual([
      { label: "E-mail", selector: "#email", type: "email" },
      { label: "CPF", selector: "#cpf", type: "cpf" }
    ]);
    // Seletor e tipo ficam lado a lado, no mesmo contêiner.
    const controls = article.querySelector(".selector-editor-field-controls");
    expect([...controls.children].map((el) => el.className)).toEqual(["selector-editor-selector", "selector-editor-type"]);

    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    expect(profileArticle("perfil-cadastro").querySelector(".selector-editor-field")).toBeNull();
  });

  it("salva o seletor e o tipo editados sem mexer no restante do mapeamento", async () => {
    await setup({ extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');

    type('.selector-editor-field[data-index="1"] .selector-editor-selector', "  [data-cy='cpf']  ");
    document.querySelector('.selector-editor-field[data-index="0"] .selector-editor-type').value = "name";
    click(".selector-editor-save");
    await nextTick();

    const saved = storedProfile(SITE, "perfil-cadastro");
    expect(saved.name).toBe("Cadastro de cliente");
    expect(saved.fields[0]).toMatchObject({ selector: "#email", dataType: "name", selectorRule: "id", label: "E-mail" });
    // Seletor alterado: vira manual e a sugestão do seletor antigo é descartada.
    expect(saved.fields[1]).toMatchObject({
      selector: "[data-cy='cpf']",
      dataType: "cpf",
      selectorRule: "manual",
      selectorSuggestion: "",
      key: "#cpf::1",
      locatorName: "cadastro-cpf-text"
    });
    expect(saved.audit.map((item) => item.seletorGerado)).toEqual(["#email", "[data-cy='cpf']"]);
    expect(storedProfile(OTHER_SITE, "perfil-outro")).toEqual(otherProfile);
    expect(document.querySelector("#selector-editor-status").textContent).toBe('Seletores de "Cadastro de cliente" salvos.');
    expect(profileArticle("perfil-cadastro").querySelector(".selector-editor-field")).toBeNull();
  });

  it("não salva seletor vazio nem com sintaxe CSS inválida", async () => {
    await setup();
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');

    type('.selector-editor-field[data-index="0"] .selector-editor-selector', "input[name=");
    click(".selector-editor-save");
    await nextTick();
    const invalidInput = document.querySelector('.selector-editor-field[data-index="0"] .selector-editor-selector');
    expect(document.querySelector(".selector-editor-error").textContent).toBe('Seletor CSS inválido em "E-mail".');
    expect(invalidInput.getAttribute("aria-invalid")).toBe("true");
    expect(storedProfile(SITE, "perfil-cadastro").fields[0].selector).toBe("#email");

    type('.selector-editor-field[data-index="0"] .selector-editor-selector', "   ");
    click(".selector-editor-save");
    await nextTick();
    expect(document.querySelector(".selector-editor-error").textContent).toBe('Informe o seletor CSS de "E-mail".');
    expect(storedProfile(SITE, "perfil-cadastro").fields[0].selector).toBe("#email");
  });

  it("Descartar fecha o mapeamento sem gravar as alterações", async () => {
    await setup();
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    type('.selector-editor-field[data-index="0"] .selector-editor-selector', "#outro");
    click(".selector-editor-discard");
    await nextTick();

    expect(storedProfile(SITE, "perfil-cadastro").fields[0].selector).toBe("#email");
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    expect(document.querySelector('.selector-editor-field[data-index="0"] .selector-editor-selector').value).toBe("#email");
  });

  it("atualiza o mapeamento carregado na aba Automático depois de salvar", async () => {
    await setup();
    const select = document.querySelector("#saved-mappings-select");
    select.value = "perfil-cadastro";
    select.dispatchEvent(new Event("change"));
    expect([...document.querySelectorAll(".page-field-selector")].map((input) => input.value)).toEqual(["#email", "#cpf"]);

    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    type('.selector-editor-field[data-index="0"] .selector-editor-selector', "input[type='email']");
    click(".selector-editor-save");
    await nextTick();

    expect([...document.querySelectorAll(".page-field-selector")].map((input) => input.value))
      .toEqual(["input[type='email']", "#cpf"]);
  });

  it("relê o storage ao abrir a aba, mostrando mapeamentos salvos depois", async () => {
    await setup({ profiles: [] });
    await openSelectorEdition();
    expect(document.querySelectorAll(".selector-editor-profile")).toHaveLength(0);

    chromeMock.__testUtils.setStorageData({ "fakedata-field-mappings": { [OTHER_SITE]: { pages: [otherProfile] } } });
    click("#automatic-mapping-tab");
    await openSelectorEdition();
    expect([...document.querySelectorAll(".selector-editor-name")].map((el) => el.textContent)).toEqual(["Login"]);
  });

  it("escapa nomes, rótulos e seletores vindos do storage", async () => {
    await setup({
      profiles: [{
        ...profile,
        name: "<img src=x onerror=alert(1)>",
        fields: [{ ...profile.fields[0], label: "<b>E-mail</b>", selector: "input[value=\"<x>\"]" }]
      }]
    });
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');

    expect(document.querySelector("#selector-editor-list img")).toBeNull();
    expect(document.querySelector("#selector-editor-list b")).toBeNull();
    expect(document.querySelector(".selector-editor-name").textContent).toBe("<img src=x onerror=alert(1)>");
    expect(document.querySelector(".selector-editor-selector").value).toBe("input[value=\"<x>\"]");
  });

  it("fica escondida no pop-up compacto, como o Playground", async () => {
    await setup({ windowType: "popup" });
    expect(document.querySelector("#selector-edition-mapping-tab").hidden).toBe(true);
    expect(document.querySelector("#selector-edition-mapping-panel").hidden).toBe(true);
  });
});

describe("isValidCssSelector", () => {
  it("aceita seletores válidos e recusa sintaxe quebrada", () => {
    expect(isValidCssSelector("#email")).toBe(true);
    expect(isValidCssSelector("form input[name='cpf']:not([disabled])")).toBe(true);
    expect(isValidCssSelector("input[name=")).toBe(false);
    expect(isValidCssSelector("##")).toBe(false);
  });
});
