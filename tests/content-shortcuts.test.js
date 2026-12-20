// Atalhos do FakeData com o foco na página testada: o content script escuta keydown na
// página, lê os atalhos configurados e pede à extensão aberta que execute a ação.
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";

const STORAGE_KEY = "fakedata-shortcuts";
const NOTICE_SELECTOR = "#fakedata-shortcut-notice";

let dom;
let storageData;
let storageChangedListeners;
let runtimeResponder;

function setupPage() {
  dom = new JSDOM(`<!doctype html><body>
    <form><input id="nome" name="nome"><textarea id="obs"></textarea></form>
  </body>`, { url: "https://sistema.example.test/cadastro", pretendToBeVisual: true });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.Element = dom.window.Element;
  globalThis.Node = dom.window.Node;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.HTMLInputElement = dom.window.HTMLInputElement;
  globalThis.HTMLSelectElement = dom.window.HTMLSelectElement;
  globalThis.HTMLTextAreaElement = dom.window.HTMLTextAreaElement;
  globalThis.Event = dom.window.Event;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent;
  globalThis.MutationObserver = dom.window.MutationObserver;
  globalThis.history = dom.window.history;
}

// Por padrão nenhuma visão da extensão responde, como o Chrome faz com o popup fechado.
function noReceiver(message, callback) {
  chrome.runtime.lastError = { message: "Could not establish connection. Receiving end does not exist." };
  callback(undefined);
  chrome.runtime.lastError = null;
}

function setupChromeMock({ withStorage = true } = {}) {
  storageData = {};
  storageChangedListeners = [];
  runtimeResponder = noReceiver;
  globalThis.chrome = {
    runtime: {
      id: "test-extension-id",
      lastError: null,
      getURL: vi.fn((filePath) => pathToFileURL(resolve(filePath)).href),
      sendMessage: vi.fn((message, callback) => runtimeResponder(message, callback)),
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() }
    }
  };
  if (withStorage) {
    chrome.storage = {
      local: {
        get: vi.fn((defaults, callback) => callback({ ...defaults, ...structuredClone(storageData) }))
      },
      onChanged: {
        addListener: vi.fn((listener) => storageChangedListeners.push(listener)),
        removeListener: vi.fn((listener) => {
          storageChangedListeners = storageChangedListeners.filter((item) => item !== listener);
        })
      }
    };
  }
}

async function loadContentScript() {
  vi.resetModules();
  await import("../src/scripts/content.js");
  await window.__fakedataContentInstalled?.ready;
  await window.__fakedataContentInstalled?.shortcutsReady;
  await new Promise((resolveTick) => setTimeout(resolveTick, 0));
}

function press(target, props) {
  const event = new dom.window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...props });
  target.dispatchEvent(event);
  return event;
}

const shortcutMessages = () => chrome.runtime.sendMessage.mock.calls
  .map(([message]) => message)
  .filter((message) => message.action === ACTIONS.PAGE_SHORTCUT_PRESSED);

async function setup(options = {}) {
  setupPage();
  setupChromeMock(options);
  if (options.stored !== undefined) storageData[STORAGE_KEY] = options.stored;
  await loadContentScript();
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (!dom) return;
  window.__fakedataContentInstalled?.dispose?.();
  dom.window.close();
  dom = null;
  delete globalThis.chrome;
});

describe("atalhos na página - contrato e manifest", () => {
  it("a action nova existe em messages.js sem renomear as antigas", () => {
    expect(ACTIONS.PAGE_SHORTCUT_PRESSED).toBe("PAGE_SHORTCUT_PRESSED");
    expect(ACTIONS.PAGE_FIELD_FILL_REQUEST).toBe("PAGE_FIELD_FILL_REQUEST");
  });

  it("keyboard-shortcuts.js é acessível à página para o import() dinâmico do content script", () => {
    const manifest = JSON.parse(readFileSync(resolve("manifest.json"), "utf8"));
    const resources = manifest.web_accessible_resources.flatMap((entry) => entry.resources);
    expect(resources).toContain("src/scripts/domain/keyboard-shortcuts.js");
  });
});

describe("atalhos na página - interceptação", () => {
  beforeEach(async () => {
    await setup();
  });

  it("um atalho padrão pressionado num campo da página é interceptado e enviado à extensão", () => {
    const event = press(document.querySelector("#nome"), { key: "S", code: "KeyS", altKey: true, shiftKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(shortcutMessages()).toEqual([{ action: ACTIONS.PAGE_SHORTCUT_PRESSED, shortcutAction: "scan" }]);
  });

  it("chega antes dos listeners da página (fase de captura) e não os deixa agir", () => {
    const pageHandler = vi.fn();
    document.querySelector("#obs").addEventListener("keydown", pageHandler);
    press(document.querySelector("#obs"), { key: "p", code: "KeyP", altKey: true, shiftKey: true });
    expect(shortcutMessages().map((message) => message.shortcutAction)).toEqual(["fill"]);
    expect(pageHandler).not.toHaveBeenCalled();
  });

  it("não intercepta combinações que não são do FakeData", () => {
    const pageHandler = vi.fn();
    document.addEventListener("keydown", pageHandler);
    const combos = [
      { key: "z", code: "KeyZ", altKey: true, shiftKey: true },
      { key: "s", code: "KeyS", ctrlKey: true },
      { key: "s", code: "KeyS" },
      { key: "S", code: "KeyS", shiftKey: true },
      { key: "s", code: "KeyS", altKey: true, shiftKey: true, metaKey: true },
      { key: "m", code: "KeyM", altKey: true, shiftKey: true }
    ];
    combos.forEach((props) => {
      expect(press(document.querySelector("#nome"), props).defaultPrevented).toBe(false);
    });
    expect(shortcutMessages()).toEqual([]);
    expect(pageHandler).toHaveBeenCalledTimes(combos.length);
  });

  it("tecla mantida pressionada (repeat) não repete a ação", () => {
    const event = press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true, repeat: true });
    expect(event.defaultPrevented).toBe(true);
    expect(shortcutMessages()).toEqual([]);
  });
});

describe("atalhos na página - atalhos configurados", () => {
  it("usa os atalhos salvos no modal e não os padrões trocados", async () => {
    await setup({ stored: { mark: "Ctrl+Shift+K", version: 2 } });
    expect(press(document.body, { key: "h", code: "KeyH", altKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    expect(press(document.body, { key: "K", code: "KeyK", ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(true);
    expect(shortcutMessages().map((message) => message.shortcutAction)).toEqual(["mark"]);
  });

  it("acompanha mudanças feitas no modal enquanto a página está aberta", async () => {
    await setup();
    storageChangedListeners.forEach((listener) => listener({ [STORAGE_KEY]: { newValue: { scan: "Alt+K", version: 2 } } }, "local"));
    expect(press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    press(document.body, { key: "k", code: "KeyK", altKey: true });
    expect(shortcutMessages().map((message) => message.shortcutAction)).toEqual(["scan"]);

    // Outra área do storage ou outra chave não mexem nos atalhos.
    storageChangedListeners.forEach((listener) => listener({ [STORAGE_KEY]: { newValue: { scan: "Alt+J" } } }, "sync"));
    storageChangedListeners.forEach((listener) => listener({ outra: { newValue: 1 } }, "local"));
    press(document.body, { key: "k", code: "KeyK", altKey: true });
    expect(shortcutMessages()).toHaveLength(2);
  });

  it("usa os padrões quando a leitura do storage falha", async () => {
    setupPage();
    setupChromeMock();
    chrome.storage.local.get.mockImplementation((defaults, callback) => {
      chrome.runtime.lastError = { message: "falha" };
      callback(undefined);
      chrome.runtime.lastError = null;
    });
    await loadContentScript();
    expect(press(document.body, { key: "C", code: "KeyC", altKey: true, shiftKey: true }).defaultPrevented).toBe(true);
    expect(shortcutMessages().map((message) => message.shortcutAction)).toEqual(["clear"]);
  });

  it("usa os padrões quando o storage não está disponível", async () => {
    await setup({ withStorage: false });
    press(document.body, { key: "L", code: "KeyL", altKey: true, shiftKey: true });
    expect(shortcutMessages().map((message) => message.shortcutAction)).toEqual(["save"]);
  });
});

describe("atalhos na página - resposta da extensão e aviso", () => {
  it("sem visão da extensão aberta, mostra um aviso curto que some sozinho", async () => {
    await setup();
    vi.useFakeTimers();
    press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true });

    const notice = document.querySelector(NOTICE_SELECTOR);
    expect(notice).not.toBeNull();
    expect(notice.getAttribute("role")).toBe("status");
    expect(notice.shadowRoot.textContent).toBe("Abra o FakeData no painel lateral para usar os atalhos.");
    // Fica fora do fluxo da página (não empurra o layout) e acima de tudo.
    expect(notice.style.getPropertyValue("position")).toBe("fixed");
    expect(notice.style.getPropertyPriority("position")).toBe("important");

    // Segundo atalho seguido reaproveita o mesmo aviso.
    press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true });
    expect(document.querySelectorAll(NOTICE_SELECTOR)).toHaveLength(1);

    vi.advanceTimersByTime(4000);
    expect(document.querySelector(NOTICE_SELECTOR)).toBeNull();
  });

  it("não mostra aviso quando a extensão aberta executa a ação", async () => {
    await setup();
    runtimeResponder = (message, callback) => callback({ received: true, executed: true });
    press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true });
    expect(document.querySelector(NOTICE_SELECTOR)).toBeNull();
  });

  it("avisa quando a extensão recebeu mas a ação não está disponível agora", async () => {
    await setup();
    runtimeResponder = (message, callback) => callback({ received: true, executed: false });
    press(document.body, { key: "L", code: "KeyL", altKey: true, shiftKey: true });
    expect(document.querySelector(NOTICE_SELECTOR).shadowRoot.textContent)
      .toBe("Essa ação não está disponível agora no FakeData.");
  });

  it("o texto do aviso não interpreta HTML", async () => {
    await setup();
    press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true });
    expect(document.querySelector(NOTICE_SELECTOR).shadowRoot.querySelector("script, img")).toBeNull();
  });
});

describe("atalhos na página - contexto invalidado e reinstalação", () => {
  it("contexto invalidado ao enviar não quebra a página e para de interceptar", async () => {
    await setup();
    chrome.runtime.sendMessage.mockImplementation(() => {
      throw new Error("Extension context invalidated.");
    });
    const first = press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true });
    expect(first.defaultPrevented).toBe(true);
    expect(document.querySelector(NOTICE_SELECTOR)).toBeNull();

    const second = press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true });
    expect(second.defaultPrevented).toBe(false);
    expect(chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("runtime sem id (extensão recarregada) não intercepta nem envia", async () => {
    await setup();
    chrome.runtime.id = undefined;
    const event = press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
  });

  it("o dispose remove o listener de teclado, o do storage e o aviso", async () => {
    await setup();
    press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true });
    expect(document.querySelector(NOTICE_SELECTOR)).not.toBeNull();
    window.__fakedataContentInstalled.dispose();

    expect(document.querySelector(NOTICE_SELECTOR)).toBeNull();
    expect(storageChangedListeners).toHaveLength(0);
    expect(press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true }).defaultPrevented).toBe(false);
  });

  it("reinstalar após contexto invalidado não duplica o envio do atalho", async () => {
    await setup();
    window.__fakedataContentInstalled = Object.assign(() => {
      throw new Error("Extension context invalidated.");
    }, { dispose: window.__fakedataContentInstalled.dispose });
    await loadContentScript();
    press(document.body, { key: "S", code: "KeyS", altKey: true, shiftKey: true });
    expect(shortcutMessages()).toHaveLength(1);
  });
});
