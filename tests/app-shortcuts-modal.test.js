import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, expectSentAction } from "./helpers/interaction.js";

const STORAGE_KEY = "fakedata-shortcuts";
const $ = (selector) => document.querySelector(selector);
const keyButton = (actionId) => $(`#shortcuts-list [data-shortcut-id="${actionId}"]`);

let chromeMock;
let appUtils;

async function setup({ storedShortcuts, configure } = {}) {
  createPopupDOM();
  chromeMock = createChromeMock({ scanFields: scannedFields });
  if (storedShortcuts !== undefined) chromeMock.__testUtils.setStorageData({ [STORAGE_KEY]: storedShortcuts });
  if (configure) configure(chromeMock);
  appUtils = await loadApp(chromeMock);
  await nextTick();
}

function openModal() {
  click("#more-actions-button");
  click("#shortcuts-menu-button");
}

function press(target, props) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...props });
  target.dispatchEvent(event);
  return event;
}

// Clica no atalho da ação e pressiona a combinação.
function recordShortcut(actionId, props) {
  const button = keyButton(actionId);
  button.focus();
  button.click();
  return press(button, props);
}

afterEach(() => {
  if (appUtils) appUtils.cleanup();
  appUtils = null;
});

describe("modal de atalhos - abrir e fechar", () => {
  it("o item Atalhos de teclado abre um modal próprio, não o painel de opções", async () => {
    await setup();
    expect($("#shortcuts-modal").hidden).toBe(true);
    openModal();

    expect($("#shortcuts-modal").hidden).toBe(false);
    expect($("#fill-options-panel").hidden).toBe(true);
    expect($("#more-actions-menu").hidden).toBe(true);
    const dialog = $("#shortcuts-modal [role='dialog']");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect($(`#${dialog.getAttribute("aria-labelledby")}`).textContent).toBe("Atalhos de teclado");
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect($("#shortcuts-menu-button").getAttribute("aria-controls")).toBe("shortcuts-modal");
  });

  it("explica que os atalhos também funcionam com o foco na página testada", async () => {
    await setup();
    expect($("#shortcuts-modal-hint").textContent).toContain(
      "Os atalhos funcionam aqui e na página testada, com o FakeData aberto no painel lateral ou numa aba."
    );
  });

  it("lista uma linha por ação com o nome e o atalho atual", async () => {
    await setup();
    openModal();
    const rows = [...document.querySelectorAll("#shortcuts-list .shortcut-row")].map((row) => [
      row.querySelector(".shortcut-action").textContent,
      row.querySelector(".shortcut-key").textContent
    ]);
    expect(rows).toEqual([
      ["Escanear campos", "Alt+Shift+S"],
      ["Preencher todos", "Alt+Shift+P"],
      ["Mostrar/ocultar botões flutuantes", "Alt+Shift+F"],
      ["Salvar mapeamento", "Alt+Shift+L"],
      ["Marcar todos", "Alt+Shift+H"],
      ["Limpar preenchimentos", "Alt+Shift+C"]
    ]);
  });

  it("fecha pelo X, pelo fundo e com Esc, devolvendo o foco ao botão Mais ações", async () => {
    await setup();
    openModal();
    click("#close-shortcuts-button");
    expect($("#shortcuts-modal").hidden).toBe(true);
    expect(document.activeElement).toBe($("#more-actions-button"));

    openModal();
    click("#shortcuts-modal [data-shortcuts-modal-close]");
    expect($("#shortcuts-modal").hidden).toBe(true);

    openModal();
    press(document.activeElement, { key: "Escape" });
    expect($("#shortcuts-modal").hidden).toBe(true);
    expect(document.activeElement).toBe($("#more-actions-button"));
  });

  it("prende o foco dentro do modal com Tab e Shift+Tab", async () => {
    await setup();
    openModal();
    const focusables = [...$("#shortcuts-modal [role='dialog']").querySelectorAll("button:not([disabled])")];
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    last.focus();
    expect(press(last, { key: "Tab" }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    first.focus();
    expect(press(first, { key: "Tab", shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    // No meio da lista o Tab segue o fluxo normal.
    focusables[1].focus();
    expect(press(focusables[1], { key: "Tab" }).defaultPrevented).toBe(false);
  });

  it("não tem mais o texto de atalhos no painel Opções de preenchimento", async () => {
    await setup();
    expect($("#shortcut-help")).toBeNull();
    expect($("#fill-options-panel").textContent).not.toContain("Alt+Shift+S");
  });
});

describe("modal de atalhos - edição", () => {
  it("grava a nova combinação, persiste e passa a disparar a ação no lugar da antiga", async () => {
    await setup();
    openModal();
    const button = keyButton("scan");
    button.focus();
    button.click();
    expect(button.textContent).toBe("Pressione as teclas…");
    expect(button.getAttribute("aria-pressed")).toBe("true");

    const event = press(button, { key: "E", code: "KeyE", ctrlKey: true, shiftKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(button.textContent).toBe("Ctrl+Shift+E");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(appUtils.getStorageData()[STORAGE_KEY].scan).toBe("Ctrl+Shift+E");
    expect($("#shortcuts-status").textContent).toBe("Atalho de \"Escanear campos\" alterado para Ctrl+Shift+E.");
    // A captura não dispara nenhuma ação.
    appUtils.clearSentMessages();

    click("#close-shortcuts-button");
    press(document.body, { key: "s", code: "KeyS", altKey: true, shiftKey: true });
    await nextTick();
    expect(expectSentAction(chromeMock, ACTIONS.SCAN_FIELDS)).toBe(false);

    press(document.body, { key: "E", code: "KeyE", ctrlKey: true, shiftKey: true });
    await nextTick();
    expect(expectSentAction(chromeMock, ACTIONS.SCAN_FIELDS)).toBe(true);
  });

  it("recusa atalho já usado por outra ação e diz qual é", async () => {
    await setup();
    openModal();
    recordShortcut("scan", { key: "H", code: "KeyH", altKey: true, shiftKey: true });

    expect($("#shortcuts-status").textContent).toBe("Alt+Shift+H já é usado por \"Marcar todos\".");
    expect($("#shortcuts-status").classList.contains("is-error")).toBe(true);
    // Continua esperando outra combinação e nada é salvo.
    expect(keyButton("scan").getAttribute("aria-pressed")).toBe("true");
    expect(appUtils.getStorageData()[STORAGE_KEY]).toBeUndefined();
  });

  it("exige ao menos um modificador", async () => {
    await setup();
    openModal();
    recordShortcut("fill", { key: "e", code: "KeyE" });

    expect($("#shortcuts-status").textContent).toBe("Use ao menos um modificador (Alt, Ctrl ou Shift).");
    expect(keyButton("fill").getAttribute("aria-pressed")).toBe("true");
    expect(appUtils.getStorageData()[STORAGE_KEY]).toBeUndefined();
  });

  it("ignora tecla só de modificador e cancela com Esc sem fechar o modal", async () => {
    await setup();
    openModal();
    recordShortcut("save", { key: "Shift", code: "ShiftLeft", shiftKey: true });
    expect(keyButton("save").textContent).toBe("Pressione as teclas…");

    press(keyButton("save"), { key: "Escape", code: "Escape" });
    expect($("#shortcuts-modal").hidden).toBe(false);
    expect(keyButton("save").textContent).toBe("Alt+Shift+L");
    expect(keyButton("save").getAttribute("aria-pressed")).toBe("false");
    expect($("#shortcuts-status").textContent).toBe("Edição cancelada.");
    expect(appUtils.getStorageData()[STORAGE_KEY]).toBeUndefined();
  });

  it("cancela a captura quando o foco sai do atalho", async () => {
    await setup();
    openModal();
    keyButton("clear").focus();
    keyButton("clear").click();
    keyButton("clear").dispatchEvent(new FocusEvent("blur"));
    expect(keyButton("clear").textContent).toBe("Alt+Shift+C");
    expect(keyButton("clear").getAttribute("aria-pressed")).toBe("false");
  });

  it("Tab durante a captura cancela a edição sem gravar", async () => {
    await setup();
    openModal();
    const event = recordShortcut("fill", { key: "Tab", code: "Tab" });
    expect(event.defaultPrevented).toBe(false);
    expect(keyButton("fill").textContent).toBe("Alt+Shift+P");
    expect(keyButton("fill").getAttribute("aria-pressed")).toBe("false");
    expect(appUtils.getStorageData()[STORAGE_KEY]).toBeUndefined();
  });

  it("clicar de novo no atalho em captura cancela a edição", async () => {
    await setup();
    openModal();
    keyButton("mark").click();
    keyButton("mark").click();
    expect(keyButton("mark").textContent).toBe("Alt+Shift+H");
    expect(keyButton("mark").getAttribute("aria-pressed")).toBe("false");
  });

  it("não dispara atalhos globais com o foco dentro do modal", async () => {
    await setup();
    openModal();
    appUtils.clearSentMessages();
    press($("#restore-shortcuts-button"), { key: "S", code: "KeyS", altKey: true, shiftKey: true });
    await nextTick();
    expect(expectSentAction(chromeMock, ACTIONS.SCAN_FIELDS)).toBe(false);
  });
});

describe("modal de atalhos - textos, padrões e storage", () => {
  it("mostra o atalho escolhido nos rótulos, dicas e no menu", async () => {
    await setup({ storedShortcuts: { mark: "Ctrl+Shift+K", scan: "Alt+E", floating: "Ctrl+Alt+B", save: "Shift+F2", fill: "Alt+9", clear: "Ctrl+Shift+X" } });

    expect($("#mark-all-button kbd").textContent).toBe("Ctrl+Shift+K");
    expect($("#mark-all-button").title).toBe("Destacar todos os campos na página (Ctrl+Shift+K)");
    expect($("#mark-all-button").getAttribute("aria-label")).toBe("Marcar todos. Atalho: Ctrl+Shift+K");
    expect($("#scan-fields-button").title).toBe("Ler os campos da página (Alt+E)");
    expect($("#scan-fields-button").getAttribute("aria-label")).toBe("Escanear campos. Atalho: Alt+E");
    expect($("#fill-all-button").title).toBe("Preencher todos os campos (Alt+9)");
    expect($("#save-mappings-button").title).toBe("Salvar o mapeamento (Shift+F2)");
    expect($("#clear-all-button").title).toBe("Apagar os valores preenchidos na página (Ctrl+Shift+X)");
    expect($("#clear-all-button").getAttribute("aria-label")).toBe("Limpar preenchimentos. Atalho: Ctrl+Shift+X");
    expect($("label.floating-controls-toggle").title).toBe("Mostrar ou ocultar botões flutuantes (Ctrl+Alt+B)");
    expect($("#floating-controls-toggle").getAttribute("aria-label")).toBe("Mostrar ou ocultar botões flutuantes. Atalho: Ctrl+Alt+B");
  });

  it("atualiza os textos logo depois de gravar um atalho", async () => {
    await setup();
    openModal();
    recordShortcut("mark", { key: "K", code: "KeyK", ctrlKey: true, shiftKey: true });
    expect($("#mark-all-button kbd").textContent).toBe("Ctrl+Shift+K");
    expect($("#mark-all-button").title).toContain("(Ctrl+Shift+K)");
  });

  it("Restaurar padrões volta aos atalhos originais e grava no storage", async () => {
    await setup({ storedShortcuts: { scan: "Ctrl+Shift+E", mark: "Alt+K" } });
    openModal();
    expect(keyButton("scan").textContent).toBe("Ctrl+Shift+E");

    click("#restore-shortcuts-button");
    expect(keyButton("scan").textContent).toBe("Alt+Shift+S");
    expect(keyButton("mark").textContent).toBe("Alt+Shift+H");
    expect($("#mark-all-button kbd").textContent).toBe("Alt+Shift+H");
    expect(appUtils.getStorageData()[STORAGE_KEY]).toEqual({
      scan: "Alt+Shift+S", fill: "Alt+Shift+P", floating: "Alt+Shift+F",
      save: "Alt+Shift+L", mark: "Alt+Shift+H", clear: "Alt+Shift+C", version: 2
    });
    expect($("#shortcuts-status").textContent).toBe("Atalhos padrão restaurados.");
  });

  it("quem nunca mexeu nos atalhos passa ao novo padrão de Marcar todos", async () => {
    await setup();
    expect($("#mark-all-button kbd").textContent).toBe("Alt+Shift+H");
    appUtils.clearSentMessages();
    press(document.body, { key: "M", code: "KeyM", altKey: true, shiftKey: true });
    await nextTick();
    expect(expectSentAction(chromeMock, ACTIONS.MARK_ALL_FIELDS)).toBe(false);
    press(document.body, { key: "H", code: "KeyH", altKey: true, shiftKey: true });
    await nextTick();
    expect(expectSentAction(chromeMock, ACTIONS.MARK_ALL_FIELDS)).toBe(true);
  });

  it("quem personalizou Marcar todos no modal mantém o atalho salvo", async () => {
    await setup({ storedShortcuts: { scan: "Alt+Shift+S", fill: "Alt+Shift+P", floating: "Alt+Shift+F", save: "Alt+Shift+L", mark: "Ctrl+Shift+K", clear: "Alt+Shift+C" } });
    expect($("#mark-all-button kbd").textContent).toBe("Ctrl+Shift+K");
  });

  it("quem personalizou outra ação mantém a personalização e Marcar todos passa ao novo padrão", async () => {
    // Formato antigo: o objeto inteiro era gravado, com o Alt+Shift+M padrão junto.
    await setup({ storedShortcuts: { scan: "Ctrl+Shift+E", fill: "Alt+Shift+P", floating: "Alt+Shift+F", save: "Alt+Shift+L", mark: "Alt+Shift+M", clear: "Alt+Shift+C" } });
    expect($("#scan-fields-button").title).toContain("(Ctrl+Shift+E)");
    expect($("#mark-all-button kbd").textContent).toBe("Alt+Shift+H");
  });

  it("gravar um atalho salva o formato com versão, e Alt+Shift+M escolhido de propósito continua", async () => {
    await setup();
    openModal();
    recordShortcut("mark", { key: "M", code: "KeyM", altKey: true, shiftKey: true });
    expect(appUtils.getStorageData()[STORAGE_KEY]).toEqual({
      scan: "Alt+Shift+S", fill: "Alt+Shift+P", floating: "Alt+Shift+F",
      save: "Alt+Shift+L", mark: "Alt+Shift+M", clear: "Alt+Shift+C", version: 2
    });
    const saved = appUtils.getStorageData()[STORAGE_KEY];
    appUtils.cleanup();
    await setup({ storedShortcuts: saved });
    expect($("#mark-all-button kbd").textContent).toBe("Alt+Shift+M");
  });

  it("usa os padrões quando o storage tem dados inválidos", async () => {
    await setup({ storedShortcuts: "Alt+Shift+Z" });
    expect($("#mark-all-button kbd").textContent).toBe("Alt+Shift+H");
    appUtils.clearSentMessages();
    press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true });
    await nextTick();
    expect(expectSentAction(chromeMock, ACTIONS.SCAN_FIELDS)).toBe(true);
  });

  it("usa os padrões quando a leitura do storage falha", async () => {
    await setup({
      storedShortcuts: { scan: "Ctrl+Shift+E" },
      configure: (mock) => {
        const originalGet = mock.storage.local.get.getMockImplementation();
        mock.storage.local.get.mockImplementation((defaults, callback) => {
          if (!defaults || !(STORAGE_KEY in defaults)) return originalGet(defaults, callback);
          mock.runtime.lastError = { message: "falha de leitura" };
          callback({});
          mock.runtime.lastError = null;
        });
      }
    });
    expect($("#scan-fields-button").title).toBe("Ler os campos da página (Alt+Shift+S)");
  });

  it("mantém o atalho anterior e avisa quando não consegue salvar", async () => {
    await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    chromeMock.storage.local.set.mockImplementation((items, callback) => {
      chromeMock.runtime.lastError = { message: "QUOTA_BYTES" };
      if (callback) callback();
      chromeMock.runtime.lastError = null;
    });
    openModal();
    recordShortcut("scan", { key: "E", code: "KeyE", ctrlKey: true, shiftKey: true });

    expect($("#shortcuts-status").textContent).toBe("Não foi possível salvar o atalho.");
    expect(keyButton("scan").textContent).toBe("Alt+Shift+S");
    expect($("#scan-fields-button").title).toContain("(Alt+Shift+S)");
  });

  it("aplica mudanças feitas em outra janela da extensão (popup, painel ou aba)", async () => {
    // Outros módulos (ex.: mapeamento automático) também escutam o storage: avisa todos.
    const onChangedListeners = [];
    const onChangedListener = (changes, areaName) => onChangedListeners.forEach((listener) => listener(changes, areaName));
    await setup({
      configure: (mock) => {
        mock.storage.onChanged = { addListener: vi.fn((listener) => { onChangedListeners.push(listener); }) };
      }
    });
    onChangedListener({ [STORAGE_KEY]: { newValue: { mark: "Alt+K" } } }, "local");
    expect($("#mark-all-button kbd").textContent).toBe("Alt+K");

    // Mudanças de outra área ou de outra chave não interferem.
    onChangedListener({ [STORAGE_KEY]: { newValue: { mark: "Alt+J" } } }, "sync");
    onChangedListener({ "fakedata-floating-controls": { newValue: false } }, "local");
    expect($("#mark-all-button kbd").textContent).toBe("Alt+K");
  });
});
