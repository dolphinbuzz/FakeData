import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, expectSentAction, getLastSentMessage, getPageFieldsStatus } from "./helpers/interaction.js";

let chromeMock;
let appUtils;

beforeEach(async () => {
  createPopupDOM();
  chromeMock = createChromeMock({ scanFields: scannedFields });
  appUtils = await loadApp(chromeMock);
});

afterEach(() => {
  appUtils.cleanup();
});

describe("popup app - ações da lista de campos", () => {
  it("remapeia todos os campos quando solicitado", async () => {
    appUtils.clearSentMessages();

    click("#remap-all-button");
    await nextTick();

    expect(expectSentAction(chromeMock, ACTIONS.SCAN_FIELDS)).toBe(true);
    expect(getPageFieldsStatus()).toBe("2 campo(s) encontrado(s). Selecione o tipo e ajuste o seletor se necessário.");
  });

  it("confirma a edição do nome do campo com Enter", () => {
    click(".page-field-edit-label");
    const editor = document.querySelector(".page-field-label-editor");
    editor.value = "Nome confirmado";

    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

    expect(document.querySelector(".page-field-label").textContent).toBe("Nome confirmado");
  });

  it("reporta seletor não encontrado e alterna a marcação do campo", () => {
    chromeMock.tabs.sendMessage.mockImplementation((tabId, message, callback) => {
      if (message.action === ACTIONS.MARK_FIELD) callback({ marked: false });
      else callback({});
    });

    click(".page-field [data-action='highlight']");
    expect(getPageFieldsStatus()).toBe("Seletor não encontrado na página. Ajuste o seletor e tente novamente.");

    chromeMock.tabs.sendMessage.mockImplementation((tabId, message, callback) => {
      if (message.action === ACTIONS.MARK_FIELD) callback({ marked: true });
      else if (message.action === ACTIONS.UNMARK_FIELD) callback({ unmarked: true });
      else callback({});
    });

    click(".page-field [data-action='highlight']");
    expect(getPageFieldsStatus()).toBe("E-mail marcado.");

    click(".page-field [data-action='highlight']");
    expect(getPageFieldsStatus()).toBe("E-mail desmarcado.");
  });

  it("refaz o escaneamento ao adicionar seletor sem página acessível", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({
      scanFields: scannedFields,
      openTabs: [{ id: 1, url: "chrome://settings/", active: true }],
    });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    chromeMock.tabs.query.mockClear();
    appUtils.clearSentMessages();

    click("#add-selector-button");
    await nextTick();

    expect(chromeMock.tabs.query).toHaveBeenCalled();
    expect(expectSentAction(chromeMock, ACTIONS.CAPTURE_NEXT_CLICK)).toBe(false);
    expect(getPageFieldsStatus()).toBe("A página ativa não permite acesso a formulários.");
  });

  it("adiciona um novo seletor capturado à lista de campos", async () => {
    chromeMock.tabs.sendMessage.mockImplementation((tabId, message, callback) => {
      if (message.action === ACTIONS.SCAN_FIELDS) callback({ fields: scannedFields });
      else if (message.action === ACTIONS.CAPTURE_NEXT_CLICK) {
        callback({ captured: true, field: { selector: "#novo", label: "Novo campo", inferredType: "phone" } });
      } else callback({});
    });

    click("#add-selector-button");
    await nextTick();

    expect(document.querySelectorAll(".page-field")).toHaveLength(3);
    expect([...document.querySelectorAll(".page-field-selector")].pop().value).toBe("#novo");
    expect(getPageFieldsStatus()).toBe("Seletor adicionado. Salve os seletores para mantê-lo no perfil.");
  });

  it("informa ausência de campos ao marcar todos", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({ scanFields: [] });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    click("#mark-all-button");

    expect(getPageFieldsStatus()).toBe("Nenhum campo encontrado para marcar.");
  });

  it("informa quando nenhum campo possui seletor utilizável", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({ scanFields: [{ ...scannedFields[0], selector: "" }] });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    click("#mark-all-button");

    expect(getPageFieldsStatus()).toBe("Nenhum campo possui seletor utilizável para marcar.");
  });

  it("reporta falha de comunicação ao marcar todos os campos", async () => {
    chromeMock.tabs.sendMessage.mockImplementation((tabId, message, callback) => {
      chromeMock.runtime.lastError = { message: "Receiver unavailable" };
      callback();
      chromeMock.runtime.lastError = null;
    });
    chromeMock.scripting.executeScript.mockImplementation((details, callback) => {
      chromeMock.runtime.lastError = { message: "Cannot access contents" };
      callback();
      chromeMock.runtime.lastError = null;
    });

    click("#mark-all-button");
    await nextTick();

    expect(getPageFieldsStatus()).toBe("Não foi possível atualizar as marcações.");
  });

  it("limpa os valores preenchidos de todos os campos na página", async () => {
    click("#fill-all-button");
    const filledValues = [...document.querySelectorAll(".page-field-fixed-value")].map((input) => input.value);
    expect(filledValues.every((value) => value.length > 0)).toBe(true);

    appUtils.clearSentMessages();
    click("#clear-all-button");
    await nextTick();

    expect(getLastSentMessage(chromeMock, ACTIONS.CLEAR_PAGE_FIELDS)).toMatchObject({ selectors: ["#email", "#cpf"] });
    expect(getPageFieldsStatus()).toBe("2 campo(s) limpado(s).");
    expect([...document.querySelectorAll(".page-field-fixed-value")].map((input) => input.value)).toEqual(["", ""]);
  });

  it("preserva os valores quando a limpeza na página falha", async () => {
    click("#fill-all-button");
    const filledValues = [...document.querySelectorAll(".page-field-fixed-value")].map((input) => input.value);

    chromeMock.tabs.sendMessage.mockImplementation((tabId, message, callback) => {
      if (message.action === ACTIONS.CLEAR_PAGE_FIELDS) {
        chromeMock.runtime.lastError = { message: "Receiver unavailable" };
        callback();
        chromeMock.runtime.lastError = null;
        return;
      }
      callback({});
    });

    click("#clear-all-button");
    await nextTick();

    expect(getPageFieldsStatus()).toBe("Não foi possível limpar os campos desta página.");
    expect([...document.querySelectorAll(".page-field-fixed-value")].map((input) => input.value)).toEqual(filledValues);
  });

  it("limpa apenas os campos que o content script confirmou", async () => {
    const rows = document.querySelectorAll(".page-field");
    [["a@b.com"], ["123"]].forEach(([value], index) => {
      const row = rows[index];
      const toggle = row.querySelector(".page-field-fixed-toggle");
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
      const input = row.querySelector(".page-field-fixed-value");
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    chromeMock.tabs.sendMessage.mockImplementation((tabId, message, callback) => {
      if (message.action === ACTIONS.CLEAR_PAGE_FIELDS) {
        callback({ cleared: 1, total: 2, failed: [{ selector: "#cpf", error: "Elemento não encontrado" }] });
        return;
      }
      callback({});
    });

    click("#clear-all-button");
    await nextTick();

    expect(getPageFieldsStatus()).toBe("1 campo(s) limpado(s); 1 não foi(ram) limpo(s): CPF.");
    expect(document.querySelector(".page-field[data-index='0'] .page-field-fixed-value").value).toBe("");
    expect(document.querySelector(".page-field[data-index='1'] .page-field-fixed-value").value).toBe("123");
  });

  it("informa quando não há preenchimentos para limpar", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({ scanFields: [] });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    click("#clear-all-button");

    expect(getPageFieldsStatus()).toBe("Nenhum preenchimento para limpar.");
  });

  it("volta os botões de marcação ao estado desmarcado após limpar todos", async () => {
    click("#mark-all-button");
    await nextTick();
    expect(document.querySelector("#mark-all-button span").textContent).toBe("Desmarcar todos");
    expect([...document.querySelectorAll(".page-field [data-action='highlight']")].map((button) => button.textContent.trim()))
      .toEqual(["Desmarcar", "Desmarcar"]);

    click("#clear-all-button");
    await nextTick();

    expect(document.querySelector("#mark-all-button span").textContent).toBe("Marcar todos");
    expect([...document.querySelectorAll(".page-field [data-action='highlight']")].map((button) => button.textContent.trim()))
      .toEqual(["Marcar", "Marcar"]);
  });

  it("preserva campo sem seletor que o content script reportou como falha", async () => {
    const rows = document.querySelectorAll(".page-field");
    const selectorInput = rows[0].querySelector(".page-field-selector");
    selectorInput.value = "";
    selectorInput.dispatchEvent(new Event("input", { bubbles: true }));
    const toggle = rows[0].querySelector(".page-field-fixed-toggle");
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));
    const valueInput = rows[0].querySelector(".page-field-fixed-value");
    valueInput.value = "a@b.com";
    valueInput.dispatchEvent(new Event("input", { bubbles: true }));

    chromeMock.tabs.sendMessage.mockImplementation((tabId, message, callback) => {
      if (message.action === ACTIONS.CLEAR_PAGE_FIELDS) {
        callback({ cleared: 1, total: 2, failed: [{ selector: "", error: "Seletor inválido: valor vazio" }] });
        return;
      }
      callback({});
    });

    click("#clear-all-button");
    await nextTick();

    expect(document.querySelector(".page-field[data-index='0'] .page-field-fixed-value").value).toBe("a@b.com");
    expect(document.querySelector(".page-field[data-index='1'] .page-field-fixed-value").value).toBe("");
  });

  it("não reconstrói a linha ao alternar o valor fixo (A7)", () => {
    const row = document.querySelector(".page-field");
    const toggle = row.querySelector(".page-field-fixed-toggle");
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));

    expect(document.querySelector(".page-field")).toBe(row);
  });
});

describe("popup app - etiqueta Preenchido", () => {
  const rows = () => [...document.querySelectorAll(".page-field")];
  const filledChip = (row) => row.querySelector(".chip-filled");
  const isFilled = (row) => row.classList.contains("is-filled") && !filledChip(row).hidden;

  // Responde às ações pedidas e deixa as demais (ex.: SCAN_FIELDS) com o mock padrão.
  function respondTo(handlers) {
    const original = chromeMock.tabs.sendMessage.getMockImplementation();
    chromeMock.tabs.sendMessage.mockImplementation((tabId, message, callback) => {
      const handler = handlers[message.action];
      if (handler) callback(handler(message));
      else original(tabId, message, callback);
    });
  }

  const fillAll = () => respondTo({
    [ACTIONS.FILL_ALL]: (message) => ({ filled: message.fields.length, total: message.fields.length, failed: [] })
  });

  it("começa sem a etiqueta e mostra Preenchido no campo preenchido com Preencher", () => {
    expect(rows().every((row) => !isFilled(row))).toBe(true);
    respondTo({ [ACTIONS.FILL_FIELD]: () => ({ filled: true }) });

    click(".page-field [data-action='fill']");

    expect(isFilled(rows()[0])).toBe(true);
    expect(filledChip(rows()[0]).textContent.trim()).toBe("Preenchido");
    expect(isFilled(rows()[1])).toBe(false);
  });

  it("não mostra a etiqueta quando o preenchimento falha", () => {
    respondTo({ [ACTIONS.FILL_FIELD]: () => ({ filled: false }) });
    click(".page-field [data-action='fill']");
    expect(isFilled(rows()[0])).toBe(false);
  });

  it("Preencher todos marca só os campos que não falharam", () => {
    respondTo({
      [ACTIONS.FILL_ALL]: (message) => ({
        filled: message.fields.length - 1,
        total: message.fields.length,
        failed: [{ selector: message.fields[1].selector, error: "não encontrado" }]
      })
    });

    click("#fill-all-button");

    expect(isFilled(rows()[0])).toBe(true);
    expect(isFilled(rows()[1])).toBe(false);
  });

  it("Limpar e Desfazer preenchimento tiram a etiqueta", () => {
    respondTo({
      [ACTIONS.FILL_ALL]: (message) => ({ filled: message.fields.length, total: message.fields.length, failed: [] }),
      [ACTIONS.CLEAR_PAGE_FIELDS]: (message) => ({ cleared: message.selectors.length, failed: [] }),
      [ACTIONS.UNDO_FILL]: () => ({ restored: 2, total: 2, failed: [] })
    });

    click("#fill-all-button");
    expect(rows().every(isFilled)).toBe(true);
    click("#clear-all-button");
    expect(rows().some(isFilled)).toBe(false);

    click("#fill-all-button");
    click("#undo-fill-button");
    expect(rows().some(isFilled)).toBe(false);
  });

  it("Desfazer mantém a etiqueta do campo que não voltou e avisa quantos ficaram", () => {
    const stuck = rows()[1].querySelector("[qa-selector='fields-item-input-selector'], .page-field-selector").value;
    respondTo({
      [ACTIONS.FILL_ALL]: (message) => ({ filled: message.fields.length, total: message.fields.length, failed: [] }),
      [ACTIONS.UNDO_FILL]: () => ({ restored: 1, total: 2, failed: [{ selector: stuck, error: "O valor anterior não pôde ser restaurado." }] })
    });

    click("#fill-all-button");
    click("#undo-fill-button");

    expect(rows().map(isFilled)).toEqual([false, true]);
    expect(document.querySelector("#page-fields-status").textContent)
      .toBe("1 de 2 campo(s) restaurado(s). 1 não foi(ram) restaurado(s).");
  });

  // Bug: Limpar durante o Preencher todos; a resposta atrasada do preenchimento
  // trazia de volta a etiqueta e o status, embora a página estivesse limpa.
  it("a resposta atrasada do Preencher todos não devolve a etiqueta depois do Limpar", async () => {
    let answerFillAll;
    const original = chromeMock.tabs.sendMessage.getMockImplementation();
    chromeMock.tabs.sendMessage.mockImplementation((tabId, message, callback) => {
      if (message.action === ACTIONS.FILL_ALL) {
        answerFillAll = () => callback({ filled: message.fields.length, total: message.fields.length, failed: [] });
      } else if (message.action === ACTIONS.CLEAR_PAGE_FIELDS) {
        callback({ cleared: message.selectors.length, total: message.selectors.length, failed: [] });
      } else original(tabId, message, callback);
    });

    click("#fill-all-button");
    click("#clear-all-button");
    answerFillAll();
    await nextTick();

    expect(rows().some(isFilled)).toBe(false);
    expect(getPageFieldsStatus()).toBe("2 campo(s) limpado(s).");

    // Uma releitura dos campos também não pode trazer a etiqueta de volta.
    chromeMock.tabs.onActivated.addListener.mock.calls[0][0]();
    await nextTick();
    expect(rows().some(isFilled)).toBe(false);
  });

  it("Preencher todos interrompido pelo Limpar não marca campos", () => {
    respondTo({
      [ACTIONS.FILL_ALL]: (message) => ({ filled: 0, total: message.fields.length, failed: [], cancelled: true })
    });
    click("#fill-all-button");
    expect(rows().some(isFilled)).toBe(false);
  });

  it("informa quais campos não puderam ser limpos e mantém a etiqueta só neles", () => {
    respondTo({
      [ACTIONS.FILL_ALL]: (message) => ({ filled: message.fields.length, total: message.fields.length, failed: [] }),
      [ACTIONS.CLEAR_PAGE_FIELDS]: () => ({ cleared: 1, total: 2, failed: [{ selector: "#cpf", error: "Elemento não encontrado: #cpf" }] })
    });
    click("#fill-all-button");
    click("#clear-all-button");

    expect(getPageFieldsStatus()).toBe("1 campo(s) limpado(s); 1 não foi(ram) limpo(s): CPF.");
    expect(isFilled(rows()[0])).toBe(false);
    expect(isFilled(rows()[1])).toBe(true);
  });

  // Card reaberto: a etiqueta sumia quando a extensão relia os campos sozinha.
  it("mantém a etiqueta quando a extensão relê os campos ao voltar para a aba", async () => {
    fillAll();
    click("#fill-all-button");
    expect(rows().every(isFilled)).toBe(true);

    chromeMock.tabs.onActivated.addListener.mock.calls[0][0]();
    await nextTick();

    expect(rows().length).toBeGreaterThan(0);
    expect(rows().every(isFilled)).toBe(true);
  });

  it("mantém a etiqueta quando a página muda depois de preenchida", async () => {
    fillAll();
    click("#fill-all-button");
    const listener = appUtils.getAppMessageListener();
    listener(
      { action: ACTIONS.PAGE_CONTENT_CHANGED, changeType: "dom", url: "https://sistema.example.test/cadastro?etapa=1#dados" },
      { tab: { id: 10, url: "https://sistema.example.test/cadastro?etapa=1#dados" } }
    );
    await nextTick();
    expect(rows().every(isFilled)).toBe(true);
  });

  // Guarda a última mensagem de cada action respondida (respondTo substitui o mock que grava).
  function recordFills() {
    const last = {};
    respondTo({
      [ACTIONS.FILL_ALL]: (message) => {
        last.fillAll = message;
        return { filled: message.fields.length, total: message.fields.length, failed: [] };
      },
      [ACTIONS.FILL_FIELD]: (message) => {
        last.fillField = message;
        return { filled: true };
      }
    });
    return last;
  }

  it("a seed de Gerar dados não vale no preenchimento: Preencher todos sorteia de novo a cada clique", () => {
    const last = recordFills();
    document.querySelector("#seed-value").value = "qa-2026";
    const picks = [0.1, 0.9];
    vi.spyOn(Math, "random").mockImplementation(() => picks[0]);
    click("#fill-all-button");
    const first = last.fillAll.fields.map((field) => field.optionPick);
    Math.random.mockImplementation(() => picks[1]);
    click("#fill-all-button");
    const second = last.fillAll.fields.map((field) => field.optionPick);
    expect(first).toEqual([0.1, 0.1]);
    expect(second).toEqual([0.9, 0.9]);
  });

  it("a seed de Gerar dados não vale em Preencher de um campo nem no botão da página", () => {
    const last = recordFills();
    document.querySelector("#seed-value").value = "qa-2026";
    vi.spyOn(Math, "random").mockReturnValue(0.42);
    click(".page-field [data-action='fill']");
    expect(last.fillField.optionPick).toBe(0.42);
    appUtils.getAppMessageListener()({ action: ACTIONS.PAGE_FIELD_FILL_REQUEST, key: "#email::0", selector: "#email" }, { tab: { id: 10 } }, () => {});
    expect(last.fillField.optionPick).toBe(0.42);
  });

  it("sem seed, a escolha de opção vem da fonte random() do domínio", () => {
    const last = recordFills();
    vi.spyOn(Math, "random").mockReturnValue(0.75);
    click("#fill-all-button");
    expect(last.fillAll.fields.map((field) => field.optionPick)).toEqual([0.75, 0.75]);
  });

  it("mostra a etiqueta ao preencher pelo botão flutuante da página", () => {
    const listener = appUtils.getAppMessageListener();
    listener({ action: ACTIONS.PAGE_FIELD_FILL_REQUEST, key: "#email::0", selector: "#email" }, { tab: { id: 10 } }, () => {});
    const row = rows().find((item) => item.querySelector(".page-field-selector").value === "#email");
    expect(isFilled(row)).toBe(true);
  });

  it("tira a etiqueta quando a página é recarregada", async () => {
    fillAll();
    click("#fill-all-button");
    chromeMock.tabs.onUpdated.addListener.mock.calls[0][0](10, { status: "complete" });
    await nextTick();
    expect(rows().length).toBeGreaterThan(0);
    expect(rows().some(isFilled)).toBe(false);
  });
});
