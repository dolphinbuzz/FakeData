import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, type, getLastSentMessage } from "./helpers/interaction.js";
import { ACTIONS } from "../src/scripts/messages.js";
import { isValidCssSelector, isValidSelector, isXPathSelector } from "../src/scripts/ui/selector-editor.js";
import { auditJson } from "../src/scripts/domain/mapping-audit.js";
import { formatLocalDate } from "../src/scripts/domain/selector-export.js";
import { readZipArchive } from "./helpers/zip-reader.js";
import { toQaSlug } from "../src/scripts/domain/qa-selector.js";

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

describe("popup app - Editar seletores", () => {
  it("fica ao lado de Testar seletor e alterna os painéis das subabas", async () => {
    await setup();
    const tabs = [...document.querySelectorAll(".mapping-subtabs .mapping-subtab")].map((tab) => tab.textContent.trim());
    expect(tabs).toEqual(["Campos", "Testar seletor", "Editar seletores", "Endpoints"]);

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
    expect(document.querySelector("#selector-editor-status").textContent).toBe(
      'Nenhum seletor salvo ainda. Mapeie uma página na subaba "Campos" e clique em "Salvar".'
    );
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
    // Na mesma linha: [seletor][tipo][Marcar].
    const controls = article.querySelector(".selector-editor-field-controls");
    expect([...controls.children].map((el) => el.className)).toEqual(["selector-editor-selector", "selector-editor-type", "selector-editor-mark"]);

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
    expect(document.querySelector("#selector-editor-status").textContent).toBe('Mapeamento "Cadastro de cliente" salvo.');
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

  it("mostra Salvar no topo e Excluir mapeamento no fim, só com o mapeamento aberto", async () => {
    await setup();
    await openSelectorEdition();
    expect(document.querySelector(".selector-editor-save")).toBeNull();
    expect(document.querySelector(".selector-editor-discard")).toBeNull();

    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    const article = profileArticle("perfil-cadastro");
    const order = [...article.children].map((el) => el.className.split(" ")[0]);
    expect(order.indexOf("selector-editor-actions")).toBeLessThan(order.indexOf("selector-editor-fields"));
    expect(order.indexOf("selector-editor-toggle")).toBeLessThan(order.indexOf("selector-editor-actions"));
    // Excluir fica no rodapé do cartão, depois dos campos e longe do Salvar.
    expect(order.at(-1)).toBe("selector-editor-footer");
    expect(article.querySelector(".selector-editor-actions .selector-editor-discard")).toBeNull();
    expect(article.querySelector(".selector-editor-footer .selector-editor-discard").textContent).toBe("Excluir mapeamento");
  });

  it("habilita Salvar só quando algum campo muda e desabilita ao voltar ao original", async () => {
    await setup();
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    const save = () => document.querySelector(".selector-editor-save");
    expect(save().disabled).toBe(true);
    expect(document.querySelector(".selector-editor-discard").disabled).toBe(false);

    type('.selector-editor-field[data-index="0"] .selector-editor-selector', "#outro");
    expect(save().disabled).toBe(false);
    type('.selector-editor-field[data-index="0"] .selector-editor-selector', " #email ");
    expect(save().disabled).toBe(true);

    type('.selector-editor-field[data-index="1"] .selector-editor-type', "cnpj");
    expect(save().disabled).toBe(false);
    type('.selector-editor-field[data-index="1"] .selector-editor-type', "cpf");
    expect(save().disabled).toBe(true);

    type(".selector-editor-name-input", "Outro nome");
    expect(save().disabled).toBe(false);
  });

  it("edita o nome do mapeamento e atualiza o select de Seletores salvos", async () => {
    await setup();
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    expect(document.querySelector(".selector-editor-name-input").value).toBe("Cadastro de cliente");

    type(".selector-editor-name-input", "  Cadastro PF  ");
    click(".selector-editor-save");
    await nextTick();

    const saved = storedProfile(SITE, "perfil-cadastro");
    expect(saved.name).toBe("Cadastro PF");
    expect(saved.fields.map((field) => field.selector)).toEqual(["#email", "#cpf"]);
    expect(document.querySelector(".selector-editor-name").textContent).toBe("Cadastro PF");
    expect(document.querySelector("#selector-editor-status").textContent).toBe('Mapeamento "Cadastro PF" salvo.');
    const option = document.querySelector('#saved-mappings-select option[value="perfil-cadastro"]');
    expect(option.textContent).toContain("Cadastro PF");
  });

  it("não salva o mapeamento com nome vazio", async () => {
    await setup();
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    type(".selector-editor-name-input", "   ");
    click(".selector-editor-save");
    await nextTick();
    expect(document.querySelector(".selector-editor-error").textContent).toBe("Informe um nome para o mapeamento.");
    expect(document.querySelector(".selector-editor-name-input").getAttribute("aria-invalid")).toBe("true");
    expect(storedProfile(SITE, "perfil-cadastro").name).toBe("Cadastro de cliente");
  });

  it("Copiar JSON copia { locator: seletor } de todo o perfil salvo", async () => {
    await setup({
      profiles: [{
        ...profile,
        fields: [
          ...profile.fields,
          { key: "#obs::2", selector: "#obs", label: "Observação", dataType: "text" }
        ]
      }]
    });
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    const article = profileArticle("perfil-cadastro");
    expect([...article.querySelectorAll(".selector-editor-actions button")].map((b) => b.textContent))
      .toEqual(["Salvar alterações", "Copiar JSON", "Adicionar seletor"]);
    // Como na proposta: todos os botões do cartão aberto têm ícone, e o cabeçalho tem a seta.
    const iconButtons = [
      ...article.querySelectorAll(".selector-editor-actions button, .selector-editor-mark, .selector-editor-discard")
    ];
    expect(iconButtons.length).toBeGreaterThan(3);
    expect(iconButtons.every((button) => button.querySelector("svg"))).toBe(true);
    expect(article.querySelector(".selector-editor-toggle svg.selector-editor-chevron")).not.toBeNull();

    // Edição não salva não entra: o JSON vem do perfil salvo.
    type('.selector-editor-field[data-index="0"] .selector-editor-selector', "#nao-salvo");
    click(".selector-editor-copy-json");
    await nextTick();

    const copied = navigator.clipboard.writeText.mock.calls.at(-1)[0];
    expect(JSON.parse(copied)).toEqual({
      "cadastro-e-mail-email": "#email",
      "cadastro-cpf-text": "#cpf"
    });
  });

  it("Copiar JSON tem o mesmo resultado nas subabas Campos e Editar seletores", async () => {
    await setup();
    const select = document.querySelector("#saved-mappings-select");
    select.value = "perfil-cadastro";
    select.dispatchEvent(new Event("change"));
    click("#copy-audit-button");
    await nextTick();
    const fromAutomatic = navigator.clipboard.writeText.mock.calls.at(-1)[0];

    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    click(".selector-editor-copy-json");
    await nextTick();
    expect(navigator.clipboard.writeText.mock.calls.at(-1)[0]).toBe(fromAutomatic);
    // Mesma função de cópia: a mesma confirmação "✓" nos dois botões.
    for (const button of [document.querySelector("#copy-audit-button"), document.querySelector(".selector-editor-copy-json")]) {
      expect(button.classList.contains("copied")).toBe(true);
      expect(button.textContent).toBe("✓");
    }
  });

  it("Copiar JSON usa o perfil recém-salvo", async () => {
    await setup();
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    type('.selector-editor-field[data-index="1"] .selector-editor-selector', "[data-cy='cpf']");
    click(".selector-editor-save");
    await nextTick();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    click(".selector-editor-copy-json");
    await nextTick();
    expect(JSON.parse(navigator.clipboard.writeText.mock.calls.at(-1)[0])).toEqual({
      "cadastro-e-mail-email": "#email",
      "cadastro-cpf-text": "[data-cy='cpf']"
    });
  });

  it("Excluir mapeamento apaga o mapeamento depois de confirmar, mesmo sem alterações", async () => {
    await setup({ extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    const select = document.querySelector("#saved-mappings-select");
    select.value = "perfil-cadastro";
    select.dispatchEvent(new Event("change"));
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');

    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    click(".selector-editor-discard");
    await nextTick();
    expect(confirmSpy).toHaveBeenCalledWith('Excluir o mapeamento "Cadastro de cliente"? Esta ação não pode ser desfeita.');
    expect(storedProfile(SITE, "perfil-cadastro")).toBeDefined();

    confirmSpy.mockReturnValue(true);
    click(".selector-editor-discard");
    await nextTick();
    expect(appUtils.getStorageData()["fakedata-field-mappings"][SITE].pages).toEqual([]);
    expect(storedProfile(OTHER_SITE, "perfil-outro")).toEqual(otherProfile);
    expect(profileArticle("perfil-cadastro")).toBeNull();
    expect([...document.querySelectorAll(".selector-editor-site")].map((el) => el.textContent)).toEqual([OTHER_SITE]);
    expect(document.querySelector("#selector-editor-status").textContent).toBe('Mapeamento "Cadastro de cliente" excluído.');
    // Some também do select de Seletores salvos, que fica sem seleção.
    expect(document.querySelector('#saved-mappings-select option[value="perfil-cadastro"]')).toBeNull();
    expect(select.value).toBe("");
  });

  it("atualiza o mapeamento carregado na subaba Campos depois de salvar", async () => {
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

  it("marca e desmarca o elemento na página pelo botão ao lado de cada campo", async () => {
    await setup();
    const select = document.querySelector("#saved-mappings-select");
    select.value = "perfil-cadastro";
    select.dispatchEvent(new Event("change"));
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    const markButton = () => document.querySelector('.selector-editor-field[data-index="1"] .selector-editor-mark');
    const feedback = () => document.querySelector(".selector-editor-feedback").textContent;
    expect(markButton().textContent).toBe("Marcar");
    expect(markButton().disabled).toBe(false);

    markButton().click();
    await nextTick();
    expect(getLastSentMessage(chromeMock, ACTIONS.MARK_FIELD)).toMatchObject({ selector: "#cpf" });
    expect(markButton().textContent).toBe("Desmarcar");
    expect(feedback()).toBe("CPF marcado.");
    // O estado é o mesmo da subaba Campos.
    click("#automatic-mapping-tab");
    const autoButtons = [...document.querySelectorAll('.page-field [data-action="highlight"]')].map((b) => b.textContent.trim());
    expect(autoButtons).toEqual(["Marcar", "Desmarcar"]);

    // Ao voltar, o mapeamento continua aberto e o botão reflete o estado atual.
    await openSelectorEdition();
    expect(markButton().textContent).toBe("Desmarcar");
    markButton().click();
    await nextTick();
    expect(getLastSentMessage(chromeMock, ACTIONS.UNMARK_FIELD)).toMatchObject({ selector: "#cpf" });
    expect(markButton().textContent).toBe("Marcar");
    expect(feedback()).toBe("CPF desmarcado.");
  });

  it("marca o seletor digitado, mesmo antes de salvar, e recusa seletor inválido", async () => {
    await setup();
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    const row = '.selector-editor-field[data-index="0"]';

    type(`${row} .selector-editor-selector`, "input[type='email']");
    click(`${row} .selector-editor-mark`);
    await nextTick();
    expect(getLastSentMessage(chromeMock, ACTIONS.MARK_FIELD)).toMatchObject({ selector: "input[type='email']" });
    expect(document.querySelector(`${row} .selector-editor-mark`).textContent).toBe("Desmarcar");
    // Mudou o seletor: o botão volta a "Marcar", pois o novo seletor não está marcado.
    type(`${row} .selector-editor-selector`, "#email");
    expect(document.querySelector(`${row} .selector-editor-mark`).textContent).toBe("Marcar");

    appUtils.clearSentMessages();
    type(`${row} .selector-editor-selector`, "input[");
    click(`${row} .selector-editor-mark`);
    await nextTick();
    expect(getLastSentMessage(chromeMock, ACTIONS.MARK_FIELD)).toBeUndefined();
    expect(document.querySelector(".selector-editor-feedback").textContent).toContain("Seletor CSS inválido");
  });

  it("avisa quando o seletor não é encontrado na página", async () => {
    await setup();
    chromeMock.tabs.sendMessage.mockImplementation((tabId, message, callback) => {
      callback(message.action === ACTIONS.MARK_FIELD ? { marked: false } : {});
    });
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    click('.selector-editor-field[data-index="0"] .selector-editor-mark');
    await nextTick();
    expect(document.querySelector(".selector-editor-feedback").textContent).toBe("Seletor não encontrado na página. Ajuste o seletor e tente novamente.");
    expect(document.querySelector('.selector-editor-field[data-index="0"] .selector-editor-mark').textContent).toBe("Marcar");
  });

  it("desativa o botão de marcar em mapeamentos de outro site", async () => {
    await setup({ extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-outro"] .selector-editor-toggle');
    const button = document.querySelector('.selector-editor-profile[data-profile-id="perfil-outro"] .selector-editor-mark');
    expect(button.disabled).toBe(true);
    expect(button.title).toBe("Abra uma página deste site para marcar o campo");
  });

  it("fica escondida no pop-up compacto, como o Testar seletor", async () => {
    await setup({ windowType: "popup" });
    expect(document.querySelector("#selector-edition-mapping-tab").hidden).toBe(true);
    expect(document.querySelector("#selector-edition-mapping-panel").hidden).toBe(true);
  });
});

describe("popup app - Selector Edition: Adicionar seletor", () => {
  const addForm = () => document.querySelector(".selector-editor-add-form");
  const insertButton = () => document.querySelector(".selector-editor-add-insert");
  const addError = () => document.querySelector(".selector-editor-add-error").textContent;

  async function openProfile(id = "perfil-cadastro") {
    await openSelectorEdition();
    click(`.selector-editor-profile[data-profile-id="${id}"] .selector-editor-toggle`);
  }

  function fillAddForm({ name = "", selector = "", dataType = "" } = {}) {
    type(".selector-editor-add-name", name);
    type(".selector-editor-add-selector", selector);
    type(".selector-editor-add-type", dataType);
  }

  it("fica à direita de Copiar JSON, com ícone, e o formulário começa escondido", async () => {
    await setup();
    await openProfile();
    const buttons = [...profileArticle("perfil-cadastro").querySelectorAll(".selector-editor-actions button")];
    expect(buttons.map((button) => button.textContent)).toEqual(["Salvar alterações", "Copiar JSON", "Adicionar seletor"]);
    const addButton = buttons[2];
    expect(addButton.classList.contains("selector-editor-add")).toBe(true);
    expect(addButton.querySelector("svg")).not.toBeNull();
    expect(addButton.querySelector("span").textContent).toBe("Adicionar seletor");
    expect(addButton.disabled).toBe(false);
    expect(addButton.getAttribute("aria-expanded")).toBe("false");
    expect(addForm().hidden).toBe(true);
    // O formulário fica logo abaixo da linha de botões.
    expect(document.querySelector(".selector-editor-actions").nextElementSibling).toBe(addForm());
  });

  it("abre o formulário vazio com Nome do campo, Seletor e o mesmo dropdown de tipos", async () => {
    await setup();
    await openProfile();
    click(".selector-editor-add");

    expect(addForm().hidden).toBe(false);
    expect(document.querySelector(".selector-editor-add").getAttribute("aria-expanded")).toBe("true");
    const labels = [...addForm().querySelectorAll("label > span")].map((span) => span.textContent);
    expect(labels).toEqual(["Nome do campo", "Seletor", "Tipo de dado"]);
    expect(document.querySelector(".selector-editor-add-name").value).toBe("");
    expect(document.querySelector(".selector-editor-add-selector").value).toBe("");
    expect(document.querySelector(".selector-editor-add-type").value).toBe("");
    expect(document.activeElement).toBe(document.querySelector(".selector-editor-add-name"));
    // Mesmas opções do tipo de dado de cada campo, mais o "Selecione" vazio no início.
    const rowOptions = [...document.querySelector(".selector-editor-field .selector-editor-type").options].map((o) => o.value);
    const addOptions = [...document.querySelector(".selector-editor-add-type").options].map((o) => o.value);
    expect(addOptions).toEqual(["", ...rowOptions]);
    expect(insertButton().textContent).toBe("Inserir");
    expect(insertButton().disabled).toBe(true);
  });

  it("só habilita Inserir com nome, seletor e tipo preenchidos", async () => {
    await setup();
    await openProfile();
    click(".selector-editor-add");

    type(".selector-editor-add-name", "Telefone");
    expect(insertButton().disabled).toBe(true);
    type(".selector-editor-add-selector", "#telefone");
    expect(insertButton().disabled).toBe(true);
    type(".selector-editor-add-type", "phone");
    expect(insertButton().disabled).toBe(false);
    type(".selector-editor-add-name", "   ");
    expect(insertButton().disabled).toBe(true);
    type(".selector-editor-add-name", "Telefone");
    type(".selector-editor-add-selector", "  ");
    expect(insertButton().disabled).toBe(true);
    // Adicionar não conta como alteração dos campos existentes.
    expect(document.querySelector(".selector-editor-save").disabled).toBe(true);
  });

  it("clicar de novo em Adicionar seletor ou em Cancelar fecha e limpa o formulário", async () => {
    await setup();
    await openProfile();
    click(".selector-editor-add");
    fillAddForm({ name: "Telefone", selector: "input[", dataType: "phone" });
    click(".selector-editor-add-insert");
    expect(addError()).not.toBe("");

    click(".selector-editor-add");
    expect(addForm().hidden).toBe(true);
    expect(document.querySelector(".selector-editor-add").getAttribute("aria-expanded")).toBe("false");
    click(".selector-editor-add");
    expect(document.querySelector(".selector-editor-add-name").value).toBe("");
    expect(document.querySelector(".selector-editor-add-selector").value).toBe("");
    expect(document.querySelector(".selector-editor-add-type").value).toBe("");
    expect(addError()).toBe("");
    expect(insertButton().disabled).toBe(true);

    fillAddForm({ name: "Telefone", selector: "#telefone", dataType: "phone" });
    click(".selector-editor-add-cancel");
    expect(addForm().hidden).toBe(true);
    click(".selector-editor-add");
    expect(document.querySelector(".selector-editor-add-name").value).toBe("");
    expect(storedProfile(SITE, "perfil-cadastro").fields).toHaveLength(2);
  });

  it("recusa seletor CSS ou XPath inválido sem salvar", async () => {
    await setup();
    await openProfile();
    click(".selector-editor-add");

    fillAddForm({ name: "Telefone", selector: "input[name=", dataType: "phone" });
    click(".selector-editor-add-insert");
    await nextTick();
    expect(addError()).toBe('Seletor inválido. Use um seletor CSS (ex.: #telefone) ou um XPath que comece com "/" ou "(".');
    expect(document.querySelector(".selector-editor-add-selector").getAttribute("aria-invalid")).toBe("true");
    expect(storedProfile(SITE, "perfil-cadastro").fields).toHaveLength(2);

    type(".selector-editor-add-selector", "//input[@name=");
    click(".selector-editor-add-insert");
    await nextTick();
    expect(addError()).toContain("Seletor inválido");
    expect(storedProfile(SITE, "perfil-cadastro").fields).toHaveLength(2);
    expect(addForm().hidden).toBe(false);
  });

  it("recusa seletor que já está no mapeamento", async () => {
    await setup();
    await openProfile();
    click(".selector-editor-add");
    fillAddForm({ name: "CPF de novo", selector: "  #cpf  ", dataType: "cpf" });
    click(".selector-editor-add-insert");
    await nextTick();
    expect(addError()).toBe('O seletor "#cpf" já está neste mapeamento, no campo "CPF".');
    expect(storedProfile(SITE, "perfil-cadastro").fields).toHaveLength(2);
  });

  it("insere o seletor no mesmo mapeamento, mostra na lista e fecha o formulário", async () => {
    await setup({ extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    await openProfile();
    click(".selector-editor-add");
    fillAddForm({ name: "  Telefone celular  ", selector: "  [data-cy='celular']  ", dataType: "phone" });
    click(".selector-editor-add-insert");
    await nextTick();

    const saved = storedProfile(SITE, "perfil-cadastro");
    expect(saved.name).toBe("Cadastro de cliente");
    expect(saved.fields.slice(0, 2)).toEqual(profile.fields);
    expect(saved.fields[2]).toMatchObject({
      label: "Telefone celular",
      selector: "[data-cy='celular']",
      dataType: "phone",
      fixed: false,
      fixedValue: "",
      selectorRule: "manual",
      selectorSuggestion: "",
      locatorName: "cadastro-telefone-celular-phone"
    });
    expect(saved.fields[2].key).toMatch(/^\[data-cy='celular'\]::manual-/);
    expect(saved.audit.map((item) => item.seletorGerado)).toEqual(["#email", "#cpf", "[data-cy='celular']"]);
    expect(storedProfile(OTHER_SITE, "perfil-outro")).toEqual(otherProfile);

    // O mapeamento continua aberto, agora com o novo campo; o formulário fecha limpo.
    const rows = [...profileArticle("perfil-cadastro").querySelectorAll(".selector-editor-field")];
    expect(rows.map((row) => row.querySelector(".selector-editor-selector").value)).toEqual(["#email", "#cpf", "[data-cy='celular']"]);
    expect(rows[2].querySelector(".selector-editor-field-label").textContent).toBe("Telefone celular");
    expect(rows[2].querySelector(".selector-editor-type").value).toBe("phone");
    expect(profileArticle("perfil-cadastro").querySelector(".selector-editor-meta").textContent).toContain("3 campo(s)");
    expect(addForm().hidden).toBe(true);
    expect(document.querySelector(".selector-editor-add-name").value).toBe("");
    expect(document.querySelector("#selector-editor-status").textContent)
      .toBe('Seletor "Telefone celular" adicionado ao mapeamento "Cadastro de cliente".');

    // Entra no Copiar JSON do mapeamento.
    click(".selector-editor-copy-json");
    await nextTick();
    expect(JSON.parse(navigator.clipboard.writeText.mock.calls.at(-1)[0])["cadastro-telefone-celular-phone"]).toBe("[data-cy='celular']");
  });

  it("aceita XPath, que continua válido ao salvar o mapeamento depois", async () => {
    await setup();
    await openProfile();
    click(".selector-editor-add");
    fillAddForm({ name: "Observação", selector: "//textarea[@name='obs']", dataType: "text" });
    click(".selector-editor-add-insert");
    await nextTick();
    expect(storedProfile(SITE, "perfil-cadastro").fields[2].selector).toBe("//textarea[@name='obs']");

    type(".selector-editor-name-input", "Cadastro com XPath");
    click(".selector-editor-save");
    await nextTick();
    expect(document.querySelector(".selector-editor-error")).toBeNull();
    expect(storedProfile(SITE, "perfil-cadastro").name).toBe("Cadastro com XPath");
    expect(storedProfile(SITE, "perfil-cadastro").fields[2].selector).toBe("//textarea[@name='obs']");
  });

  it("Enter no formulário insere quando os três campos estão preenchidos", async () => {
    await setup();
    await openProfile();
    click(".selector-editor-add");
    type(".selector-editor-add-name", "Telefone");
    type(".selector-editor-add-selector", "#telefone");
    const enter = () => document.querySelector(".selector-editor-add-selector")
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    enter();
    await nextTick();
    expect(storedProfile(SITE, "perfil-cadastro").fields).toHaveLength(2);

    type(".selector-editor-add-type", "phone");
    enter();
    await nextTick();
    expect(storedProfile(SITE, "perfil-cadastro").fields.map((field) => field.selector)).toEqual(["#email", "#cpf", "#telefone"]);
  });

  it("mantém as edições ainda não salvas dos outros campos ao inserir", async () => {
    await setup();
    await openProfile();
    type('.selector-editor-field[data-index="0"] .selector-editor-selector', "#email-novo");
    type(".selector-editor-name-input", "Nome em edição");
    click(".selector-editor-add");
    fillAddForm({ name: "Telefone", selector: "#telefone", dataType: "phone" });
    click(".selector-editor-add-insert");
    await nextTick();

    // No storage entra só o novo campo; a edição pendente fica na tela, com Salvar habilitado.
    const saved = storedProfile(SITE, "perfil-cadastro");
    expect(saved.name).toBe("Cadastro de cliente");
    expect(saved.fields.map((field) => field.selector)).toEqual(["#email", "#cpf", "#telefone"]);
    expect(document.querySelector('.selector-editor-field[data-index="0"] .selector-editor-selector').value).toBe("#email-novo");
    expect(document.querySelector(".selector-editor-name-input").value).toBe("Nome em edição");
    expect(document.querySelector(".selector-editor-save").disabled).toBe(false);
  });

  it("atualiza a lista de Campos quando o mapeamento está carregado", async () => {
    await setup();
    const select = document.querySelector("#saved-mappings-select");
    select.value = "perfil-cadastro";
    select.dispatchEvent(new Event("change"));
    await openProfile();
    click(".selector-editor-add");
    fillAddForm({ name: "Telefone", selector: "#telefone", dataType: "phone" });
    click(".selector-editor-add-insert");
    await nextTick();
    expect([...document.querySelectorAll(".page-field-selector")].map((input) => input.value))
      .toEqual(["#email", "#cpf", "#telefone"]);
  });

  it("permite adicionar o primeiro seletor a um mapeamento sem campos", async () => {
    await setup({ profiles: [{ ...profile, fields: [] }] });
    await openProfile();
    expect(document.querySelector(".selector-editor-empty").textContent).toContain("Adicionar seletor");
    click(".selector-editor-add");
    fillAddForm({ name: "E-mail", selector: "#email", dataType: "email" });
    click(".selector-editor-add-insert");
    await nextTick();
    expect(storedProfile(SITE, "perfil-cadastro").fields.map((field) => field.selector)).toEqual(["#email"]);
    expect(document.querySelector(".selector-editor-empty")).toBeNull();
    expect(document.querySelector('.selector-editor-field[data-index="0"] .selector-editor-selector').value).toBe("#email");
  });

  it("gera locator único quando o nome já existe no mapeamento", async () => {
    await setup();
    await openProfile();
    click(".selector-editor-add");
    fillAddForm({ name: "CPF", selector: "[data-cy='cpf']", dataType: "text" });
    click(".selector-editor-add-insert");
    await nextTick();
    // "cadastro-cpf-text" já é o locator do campo CPF existente.
    expect(storedProfile(SITE, "perfil-cadastro").fields[2].locatorName).toBe("cadastro-cpf-text-2");
  });

  it("escapa o nome do novo campo ao mostrar na lista", async () => {
    await setup();
    await openProfile();
    click(".selector-editor-add");
    fillAddForm({ name: "<img src=x onerror=alert(1)>", selector: "#telefone", dataType: "phone" });
    click(".selector-editor-add-insert");
    await nextTick();
    expect(document.querySelector("#selector-editor-list img")).toBeNull();
    expect(document.querySelector('.selector-editor-field[data-index="2"] .selector-editor-field-label').textContent)
      .toBe("<img src=x onerror=alert(1)>");
  });
});

describe("popup app - Selector Edition: Excluir seletor", () => {
  const sameSiteProfile = {
    id: "perfil-contato",
    name: "Contato",
    pageUrl: `${SITE}/cadastro`,
    fields: [{ ...scannedFields[1], dataType: "cpf" }]
  };
  const removeButton = (index) => document.querySelector(`.selector-editor-field[data-index="${index}"] .selector-editor-remove-field`);
  const rowSelectors = (id = "perfil-cadastro") => [...profileArticle(id).querySelectorAll(".selector-editor-selector")]
    .map((input) => input.value);

  async function openProfile(id = "perfil-cadastro") {
    await openSelectorEdition();
    click(`.selector-editor-profile[data-profile-id="${id}"] .selector-editor-toggle`);
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("mostra Excluir com lixeira em cada linha de seletor, no vermelho de excluir", async () => {
    await setup();
    await openProfile();
    const buttons = [...profileArticle("perfil-cadastro").querySelectorAll(".selector-editor-field .selector-editor-remove-field")];
    expect(buttons).toHaveLength(2);
    buttons.forEach((button) => {
      expect(button.classList.contains("danger-link")).toBe(true);
      expect(button.querySelector("svg")).not.toBeNull();
      expect(button.querySelector("span").textContent).toBe("Excluir");
      expect(button.getAttribute("type")).toBe("button");
    });
    expect(buttons[1].title).toBe("Excluir seletor");
    expect(buttons[1].getAttribute("aria-label")).toBe("Excluir o seletor do campo CPF");
  });

  it("pede confirmação citando campo e seletor; cancelar não exclui nada", async () => {
    await setup();
    await openProfile();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    removeButton(1).click();
    await nextTick();

    expect(confirmSpy).toHaveBeenCalledWith('Excluir o seletor "#cpf" do campo "CPF"? Esta ação não pode ser desfeita.');
    expect(storedProfile(SITE, "perfil-cadastro")).toEqual(profile);
    expect(rowSelectors()).toEqual(["#email", "#cpf"]);
  });

  it("ao confirmar, apaga só aquele seletor do mapeamento certo e atualiza lista, contagem e Copiar JSON", async () => {
    await setup({ profiles: [profile, sameSiteProfile], extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    await openProfile();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    removeButton(1).click();
    await nextTick();

    const saved = storedProfile(SITE, "perfil-cadastro");
    expect(saved.name).toBe("Cadastro de cliente");
    expect(saved.fields).toEqual([profile.fields[0]]);
    expect(saved.audit.map((item) => item.seletorGerado)).toEqual(["#email"]);
    // O outro mapeamento do mesmo site (com o mesmo #cpf) e o de outro site não mudam.
    expect(storedProfile(SITE, "perfil-contato")).toEqual(sameSiteProfile);
    expect(storedProfile(OTHER_SITE, "perfil-outro")).toEqual(otherProfile);

    // O mapeamento continua aberto, sem a linha excluída.
    expect(profileArticle("perfil-cadastro").classList.contains("is-open")).toBe(true);
    expect(rowSelectors()).toEqual(["#email"]);
    expect(profileArticle("perfil-cadastro").querySelector(".selector-editor-meta").textContent).toContain("1 campo(s)");
    expect(document.querySelector("#selector-editor-status").textContent)
      .toBe('Seletor "#cpf" excluído do mapeamento "Cadastro de cliente".');

    click(".selector-editor-copy-json");
    await nextTick();
    expect(JSON.parse(navigator.clipboard.writeText.mock.calls.at(-1)[0])).toEqual({ "cadastro-e-mail-email": "#email" });
  });

  it("atualiza a subaba Campos quando o mapeamento está carregado lá", async () => {
    await setup();
    const select = document.querySelector("#saved-mappings-select");
    select.value = "perfil-cadastro";
    select.dispatchEvent(new Event("change"));
    await openProfile();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    removeButton(0).click();
    await nextTick();

    expect([...document.querySelectorAll(".page-field-selector")].map((input) => input.value)).toEqual(["#cpf"]);
    expect(select.value).toBe("perfil-cadastro");
  });

  it("desmarca na página o campo excluído que estava marcado", async () => {
    await setup();
    const select = document.querySelector("#saved-mappings-select");
    select.value = "perfil-cadastro";
    select.dispatchEvent(new Event("change"));
    await openProfile();
    click('.selector-editor-field[data-index="1"] .selector-editor-mark');
    await nextTick();
    expect(getLastSentMessage(chromeMock, ACTIONS.MARK_FIELD)).toMatchObject({ selector: "#cpf" });

    vi.spyOn(window, "confirm").mockReturnValue(true);
    removeButton(1).click();
    await nextTick();
    expect(getLastSentMessage(chromeMock, ACTIONS.UNMARK_FIELD)).toMatchObject({ selector: "#cpf" });

    // Nada fica marcado: o botão Marcar/Desmarcar tudo da subaba Campos volta ao estado inicial.
    click("#automatic-mapping-tab");
    const autoButtons = [...document.querySelectorAll('.page-field [data-action="highlight"]')].map((b) => b.textContent.trim());
    expect(autoButtons).toEqual(["Marcar"]);
  });

  it("não manda desmarcar quando o campo excluído não estava marcado", async () => {
    await setup();
    await openProfile();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    removeButton(1).click();
    await nextTick();
    expect(getLastSentMessage(chromeMock, ACTIONS.UNMARK_FIELD)).toBeUndefined();
  });

  it("mantém na tela as edições não salvas das outras linhas", async () => {
    await setup();
    await openProfile();
    type('.selector-editor-field[data-index="1"] .selector-editor-selector', "#cpf-novo");
    type('.selector-editor-field[data-index="1"] .selector-editor-type', "text");
    type(".selector-editor-name-input", "Nome em edição");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    removeButton(0).click();
    await nextTick();

    // No storage sai só o e-mail; o CPF e o nome continuam como estavam salvos.
    const saved = storedProfile(SITE, "perfil-cadastro");
    expect(saved.name).toBe("Cadastro de cliente");
    expect(saved.fields).toEqual([profile.fields[1]]);
    // A edição pendente do CPF (que agora é a linha 0) continua na tela, com Salvar habilitado.
    const row = '.selector-editor-field[data-index="0"]';
    expect(document.querySelector(`${row} .selector-editor-field-label`).textContent).toBe("CPF");
    expect(document.querySelector(`${row} .selector-editor-selector`).value).toBe("#cpf-novo");
    expect(document.querySelector(`${row} .selector-editor-type`).value).toBe("text");
    expect(document.querySelector(".selector-editor-name-input").value).toBe("Nome em edição");
    expect(document.querySelector(".selector-editor-save").disabled).toBe(false);
  });

  it("cita o seletor salvo na confirmação, mesmo com edição pendente na própria linha", async () => {
    await setup();
    await openProfile();
    type('.selector-editor-field[data-index="1"] .selector-editor-selector', "#cpf-digitado");
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    removeButton(1).click();
    await nextTick();
    expect(confirmSpy).toHaveBeenCalledWith('Excluir o seletor "#cpf" do campo "CPF"? Esta ação não pode ser desfeita.');
    expect(storedProfile(SITE, "perfil-cadastro").fields).toEqual([profile.fields[0]]);
  });

  it("excluir o último seletor deixa o mapeamento vazio, com Adicionar seletor disponível", async () => {
    await setup({ profiles: [sameSiteProfile] });
    await openProfile("perfil-contato");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    removeButton(0).click();
    await nextTick();

    const saved = storedProfile(SITE, "perfil-contato");
    expect(saved).toBeDefined();
    expect(saved.fields).toEqual([]);
    expect(profileArticle("perfil-contato").classList.contains("is-open")).toBe(true);
    expect(document.querySelectorAll(".selector-editor-field")).toHaveLength(0);
    expect(document.querySelector(".selector-editor-empty").textContent).toContain("Adicionar seletor");
    expect(document.querySelector(".selector-editor-add").disabled).toBe(false);
    expect(document.querySelector("#selector-editor-status").textContent)
      .toBe('Seletor "#cpf" excluído do mapeamento "Contato".');
  });

  it("escapa rótulo e seletor vindos do storage no botão de excluir", async () => {
    await setup({ profiles: [{ ...profile, fields: [{ ...profile.fields[0], label: "<img src=x onerror=alert(1)>" }] }] });
    await openProfile();
    expect(document.querySelector("#selector-editor-list img")).toBeNull();
    expect(removeButton(0).getAttribute("aria-label")).toBe("Excluir o seletor do campo <img src=x onerror=alert(1)>");
  });
});

describe("isValidSelector", () => {
  it("aceita CSS e XPath válidos e recusa os quebrados", () => {
    expect(isXPathSelector("//input[@id='cpf']")).toBe(true);
    expect(isXPathSelector("(//input)[2]")).toBe(true);
    expect(isXPathSelector("#cpf")).toBe(false);
    expect(isValidSelector("#cpf")).toBe(true);
    expect(isValidSelector("//input[@id='cpf']")).toBe(true);
    expect(isValidSelector("(//input)[2]")).toBe(true);
    expect(isValidSelector("//input[")).toBe(false);
    expect(isValidSelector("input[")).toBe(false);
    expect(isValidSelector("   ")).toBe(false);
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

describe("popup app - Selector Edition: lixeira em cada mapeamento", () => {
  // Segundo mapeamento do mesmo site e da mesma página, como os do mapeamento automático.
  const secondProfile = {
    id: "perfil-automatico",
    name: "Automático /cadastro · estado 1",
    pageUrl: `${SITE}/cadastro`,
    fields: [{ key: "#nome::0", selector: "#nome", label: "Nome", dataType: "auto" }]
  };
  const trashButton = (id) => profileArticle(id).querySelector(".selector-editor-trash");

  it("mostra a lixeira em cada mapeamento recolhido, fora do botão que abre o cartão", async () => {
    await setup({ profiles: [profile, secondProfile], extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    await openSelectorEdition();

    for (const item of [profile, secondProfile, otherProfile]) {
      const button = trashButton(item.id);
      expect(button).not.toBeNull();
      expect(button.tagName).toBe("BUTTON");
      expect(button.getAttribute("type")).toBe("button");
      expect(button.getAttribute("aria-label")).toBe(`Excluir mapeamento ${item.name}`);
      expect(button.title).toBe("Excluir mapeamento");
      expect(button.getAttribute("qa-selector")).toBe(`selector-editor-button-trash-${item.id}`);
      // Irmã do botão de alternar: nunca um botão dentro de outro.
      expect(button.closest(".selector-editor-toggle")).toBeNull();
      expect(button.querySelector("button")).toBeNull();
      expect(button.parentElement).toBe(profileArticle(item.id).querySelector(".selector-editor-toggle").parentElement);
      expect(button.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    }
    // Recolhido: o cartão não precisa ser aberto para a lixeira aparecer.
    expect(document.querySelector(".selector-editor-profile.is-open")).toBeNull();
  });

  it("cancelar a confirmação não exclui nem abre o cartão", async () => {
    await setup({ profiles: [profile, secondProfile] });
    await openSelectorEdition();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);

    trashButton("perfil-automatico").click();
    await nextTick();
    expect(confirmSpy).toHaveBeenCalledWith('Excluir o mapeamento "Automático /cadastro · estado 1"? Esta ação não pode ser desfeita.');
    expect(storedProfile(SITE, "perfil-automatico")).toEqual(secondProfile);
    expect(profileArticle("perfil-automatico")).not.toBeNull();
    expect(profileArticle("perfil-automatico").classList.contains("is-open")).toBe(false);
    expect(profileArticle("perfil-automatico").querySelector(".selector-editor-toggle").getAttribute("aria-expanded")).toBe("false");
  });

  it("confirmar exclui só o mapeamento certo e atualiza lista, select, status e foco", async () => {
    await setup({ profiles: [profile, secondProfile], extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    const select = document.querySelector("#saved-mappings-select");
    select.value = "perfil-cadastro";
    select.dispatchEvent(new Event("change"));
    await openSelectorEdition();
    expect([...select.options].map((option) => option.value)).toEqual(["", "perfil-cadastro", "perfil-automatico"]);
    vi.spyOn(window, "confirm").mockReturnValue(true);

    trashButton("perfil-cadastro").click();
    await nextTick();

    expect(storedProfile(SITE, "perfil-cadastro")).toBeUndefined();
    expect(storedProfile(SITE, "perfil-automatico")).toEqual(secondProfile);
    expect(storedProfile(OTHER_SITE, "perfil-outro")).toEqual(otherProfile);
    expect(profileArticle("perfil-cadastro")).toBeNull();
    expect([...document.querySelectorAll(".selector-editor-name")].map((el) => el.textContent))
      .toEqual(["Login", "Automático /cadastro · estado 1"]);
    expect(document.querySelector("#selector-editor-status").textContent).toBe('Mapeamento "Cadastro de cliente" excluído.');
    // Subaba Campos: some do select Mapeamento, que fica sem seleção.
    expect([...select.options].map((option) => option.value)).toEqual(["", "perfil-automatico"]);
    expect(select.value).toBe("");
    // O foco vai para o próximo mapeamento da lista.
    expect(document.activeElement).toBe(profileArticle("perfil-automatico").querySelector(".selector-editor-toggle"));
  });

  it("não fecha nem perde a edição do cartão aberto ao excluir outro mapeamento", async () => {
    await setup({ profiles: [profile, secondProfile] });
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    type('.selector-editor-field[data-index="0"] .selector-editor-selector', "input[type='email']");
    vi.spyOn(window, "confirm").mockReturnValue(true);

    trashButton("perfil-automatico").click();
    await nextTick();

    expect(profileArticle("perfil-automatico")).toBeNull();
    const article = profileArticle("perfil-cadastro");
    expect(article.classList.contains("is-open")).toBe(true);
    expect(article.querySelector('.selector-editor-field[data-index="0"] .selector-editor-selector').value).toBe("input[type='email']");
    expect(article.querySelector(".selector-editor-save").disabled).toBe(false);
  });

  it("excluir o último mapeamento leva o foco para a lista e mostra a orientação de lista vazia", async () => {
    await setup();
    await openSelectorEdition();
    vi.spyOn(window, "confirm").mockReturnValue(true);

    trashButton("perfil-cadastro").click();
    await nextTick();

    expect(document.querySelectorAll(".selector-editor-profile")).toHaveLength(0);
    expect(document.querySelector("#selector-editor-status").textContent).toBe(
      'Nenhum seletor salvo ainda. Mapeie uma página na subaba "Campos" e clique em "Salvar".'
    );
    expect(document.activeElement).toBe(document.querySelector("#selector-editor-list"));
  });

  it("sem próximo item, o foco vai para o mapeamento anterior", async () => {
    await setup({ profiles: [profile, secondProfile] });
    await openSelectorEdition();
    vi.spyOn(window, "confirm").mockReturnValue(true);

    trashButton("perfil-automatico").click();
    await nextTick();
    expect(document.activeElement).toBe(profileArticle("perfil-cadastro").querySelector(".selector-editor-toggle"));
  });

  it("escapa o nome do mapeamento na lixeira", async () => {
    const name = '"><img src=x onerror=alert(1)>';
    await setup({ profiles: [{ ...profile, name }] });
    await openSelectorEdition();
    const button = trashButton("perfil-cadastro");
    expect(document.querySelector("#selector-editor-list img")).toBeNull();
    expect(button.getAttribute("aria-label")).toBe(`Excluir mapeamento ${name}`);
    expect(profileArticle("perfil-cadastro").querySelector(".selector-editor-name").textContent).toBe(name);
  });
});

describe("popup app - Editar seletores: Exportar todos os seletores", () => {
  const autoProfile = {
    id: `auto::${SITE}/clientes/:id::1`,
    name: "Automático /clientes/:id · estado 1",
    pageUrl: `${SITE}/clientes/42`,
    fields: [{ key: "auto::#salvar", selector: "#salvar", label: "Salvar", dataType: "button", kind: "button", locatorName: "clientes-salvar-button" }],
    autoMap: { route: `${SITE}/clientes/:id`, path: "/clientes/:id", state: 1, createdAt: 1, updatedAt: 1 }
  };
  let downloads;

  async function setupExport(options = {}) {
    await setup(options);
    chromeMock.runtime.getManifest = vi.fn(() => ({ version: "9.8.7" }));
    downloads = [];
    URL.createObjectURL = vi.fn((blob) => {
      downloads.push(blob);
      return "blob:seletores";
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(window.HTMLAnchorElement.prototype, "click").mockImplementation(function registrar() {
      downloads[downloads.length - 1].filename = this.download;
    });
    await openSelectorEdition();
  }

  async function exportAll() {
    click("#selector-editor-export-all");
    for (let index = 0; index < 5; index += 1) await nextTick();
  }

  async function downloadedZip() {
    expect(downloads).toHaveLength(1);
    return readZipArchive(new Uint8Array(await downloads[0].arrayBuffer()));
  }

  const button = () => document.querySelector("#selector-editor-export-all");
  const hint = () => document.querySelector("#selector-editor-export-hint").textContent;
  const status = () => document.querySelector("#selector-editor-status").textContent;

  it("fica no topo de Editar seletores, com ícone, texto e qa-selector, e explica o que exporta", async () => {
    await setupExport({ profiles: [profile, autoProfile], extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    const panel = document.querySelector("#selector-edition-mapping-panel");
    expect(panel.contains(button())).toBe(true);
    expect(button().getAttribute("qa-selector")).toBe("selector-editor-button-export-all");
    expect(button().querySelector("svg.button-icon")).not.toBeNull();
    expect(button().querySelector("span").textContent).toBe("Exportar todos os seletores");
    expect(button().disabled).toBe(false);
    // Conta só os mapeamentos do site da página monitorada, não os de outros sites.
    expect(hint()).toBe(`Baixa um ZIP com os 2 mapeamento(s) de ${SITE}, um arquivo JSON por página.`);
    expect(button().getAttribute("aria-describedby")).toBe("selector-editor-export-hint");
  });

  it("fica desativado, com a dica explicando, quando o site monitorado não tem mapeamento salvo", async () => {
    await setupExport({ profiles: [], extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    expect(button().disabled).toBe(true);
    expect(hint()).toBe(`Nenhum mapeamento salvo para ${SITE}. Salve um mapeamento na subaba "Campos" para exportar.`);
    expect(button().title).toBe(hint());
  });

  it("baixa um ZIP com index.json e um arquivo por mapeamento do site, inclusive os automáticos", async () => {
    await setupExport({ profiles: [profile, autoProfile], extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    await exportAll();

    expect(downloads[0].type).toBe("application/zip");
    expect(downloads[0].filename).toBe(`fakedata-seletores-sistema.example.test-${formatLocalDate(new Date())}.zip`);
    const archive = await downloadedZip();
    expect(archive.entries.map((entry) => entry.name)).toEqual([
      "index.json",
      "cadastro__cadastro-de-cliente.json",
      "clientes-id__automatico-clientes-id-estado-1.json"
    ]);
    const index = JSON.parse(archive.text("index.json"));
    expect(index).toMatchObject({ site: SITE, pageCount: 2, extensionVersion: "9.8.7" });
    expect(index.pages.map((page) => page.mapping)).toEqual(["Cadastro de cliente", "Automático /clientes/:id · estado 1"]);

    // Mesmo conteúdo do Copiar JSON do editor.
    const page = JSON.parse(archive.text("cadastro__cadastro-de-cliente.json"));
    expect(page.selectors).toEqual(JSON.parse(auditJson(profile.fields)));
    expect(page.meta).toMatchObject({ mapping: "Cadastro de cliente", path: "/cadastro", fields: { "cadastro-cpf-text": { label: "CPF", type: "cpf" } } });
    expect(status()).toBe(`2 página(s) de ${SITE} exportada(s) em ${downloads[0].filename}.`);
  });

  it("lê o storage na hora de exportar, incluindo mapeamentos salvos depois de abrir a subaba", async () => {
    await setupExport();
    const stored = appUtils.getStorageData()["fakedata-field-mappings"];
    chromeMock.__testUtils.setStorageData({
      "fakedata-field-mappings": { ...stored, [SITE]: { pages: [...stored[SITE].pages, autoProfile] } }
    });
    await exportAll();
    const index = JSON.parse((await downloadedZip()).text("index.json"));
    expect(index.pageCount).toBe(2);
  });

  it("exporta o que está salvo e avisa quando o mapeamento aberto tem alterações não salvas", async () => {
    await setupExport();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    type('.selector-editor-field[data-index="1"] .selector-editor-selector', "[data-cy='cpf-novo']");
    await exportAll();

    const page = JSON.parse((await downloadedZip()).text("cadastro__cadastro-de-cliente.json"));
    expect(page.selectors["cadastro-cpf-text"]).toBe("#cpf");
    expect(status()).toBe(
      `1 página(s) de ${SITE} exportada(s) em ${downloads[0].filename}. ` +
      'O mapeamento "Cadastro de cliente" tem alterações não salvas, que não entraram no ZIP: clique em Salvar alterações e exporte de novo.'
    );
    // A edição continua na tela.
    expect(document.querySelector('.selector-editor-field[data-index="1"] .selector-editor-selector').value).toBe("[data-cy='cpf-novo']");
  });

  it("mostra erro sem quebrar quando o download falha", async () => {
    await setupExport();
    URL.createObjectURL = vi.fn(() => { throw new Error("sem memória"); });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await exportAll();
    expect(status()).toBe("Não foi possível exportar os seletores. Tente novamente.");
    expect(button().disabled).toBe(false);
  });

  it("mostra erro quando a leitura do storage falha", async () => {
    await setupExport();
    const originalGet = chromeMock.storage.local.get;
    chromeMock.storage.local.get = vi.fn((keys, callback) => {
      chromeMock.runtime.lastError = { message: "falhou" };
      callback({});
      chromeMock.runtime.lastError = null;
    });
    await exportAll();
    chromeMock.storage.local.get = originalGet;
    expect(downloads).toHaveLength(0);
    expect(status()).toBe("Não foi possível ler os mapeamentos salvos. Tente novamente.");
  });

  it("atualiza a contagem e desativa o botão ao excluir pela lixeira, com outro site na lista", async () => {
    await setupExport({ profiles: [profile, autoProfile], extraSites: { [OTHER_SITE]: { pages: [otherProfile] } } });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    document.querySelector(`[qa-selector="selector-editor-button-trash-${toQaSlug(autoProfile.id)}"]`).click();
    await nextTick();
    expect(button().disabled).toBe(false);
    expect(hint()).toBe(`Baixa um ZIP com os 1 mapeamento(s) de ${SITE}, um arquivo JSON por página.`);
    document.querySelector('[qa-selector="selector-editor-button-trash-perfil-cadastro"]').click();
    await nextTick();
    // O outro site continua na lista, mas o site monitorado ficou sem mapeamento.
    expect(document.querySelector('.selector-editor-profile[data-profile-id="perfil-outro"]')).not.toBeNull();
    expect(button().disabled).toBe(true);
    expect(hint()).toContain(`Nenhum mapeamento salvo para ${SITE}`);
  });

  it("desativa o botão ao excluir o último mapeamento do site", async () => {
    await setupExport();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    click(".selector-editor-discard");
    await nextTick();
    expect(button().disabled).toBe(true);
  });
});
