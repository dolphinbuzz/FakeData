import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, type, getLastSentMessage } from "./helpers/interaction.js";
import { ACTIONS } from "../src/scripts/messages.js";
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

describe("popup app - Editar seletores", () => {
  it("fica ao lado de Testar seletor e alterna os painéis das subabas", async () => {
    await setup();
    const tabs = [...document.querySelectorAll(".mapping-subtabs .mapping-subtab")].map((tab) => tab.textContent.trim());
    expect(tabs).toEqual(["Campos", "Testar seletor", "Editar seletores"]);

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
      .toEqual(["Salvar alterações", "Copiar JSON"]);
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

describe("isValidCssSelector", () => {
  it("aceita seletores válidos e recusa sintaxe quebrada", () => {
    expect(isValidCssSelector("#email")).toBe(true);
    expect(isValidCssSelector("form input[name='cpf']:not([disabled])")).toBe(true);
    expect(isValidCssSelector("input[name=")).toBe(false);
    expect(isValidCssSelector("##")).toBe(false);
  });
});
