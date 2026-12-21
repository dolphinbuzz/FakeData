import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";

const SESSION_KEY = "fakedata-auto-map";
const MAPPINGS_KEY = "fakedata-field-mappings";
const SITE = "https://sistema.example.test";
const DEBOUNCE_MS = 800;
const SENHA = 'input[name="senha"][type="password"]';

let dom;
let messageListener;
let storageData;
let storageChangedListeners;

function setupPage(url = `${SITE}/clientes/42/editar?aba=1`) {
  dom = new JSDOM(`<!doctype html><body>
    <form>
      <label for="nome">Nome</label><input id="nome" name="nome">
      <label for="senha">Senha</label><input id="senha" type="password" name="senha">
      <button id="salvar" type="submit">Salvar</button>
    </form>
  </body>`, { url, pretendToBeVisual: true });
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
  dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 10, height: 10 }];
  dom.window.HTMLElement.prototype.scrollIntoView = vi.fn();
}

function emitStorageChange(changes) {
  storageChangedListeners.forEach((listener) => listener(changes, "local"));
}

function setupChrome({ session, storageAvailable = true } = {}) {
  messageListener = null;
  storageData = {};
  storageChangedListeners = [];
  if (session !== undefined) storageData[SESSION_KEY] = session;
  globalThis.chrome = {
    runtime: {
      id: "test-extension-id",
      lastError: null,
      getURL: vi.fn((filePath) => pathToFileURL(resolve(filePath)).href),
      sendMessage: vi.fn((message, callback) => {
        if (typeof callback === "function") callback(undefined);
      }),
      onMessage: {
        addListener: vi.fn((listener) => { messageListener = listener; }),
        removeListener: vi.fn((listener) => { if (messageListener === listener) messageListener = null; })
      }
    }
  };
  if (!storageAvailable) return;
  chrome.storage = {
    local: {
      get: vi.fn((defaults, callback) => callback({ ...defaults, ...structuredClone(storageData) })),
      set: vi.fn((items, callback) => {
        const changes = {};
        Object.entries(items).forEach(([key, value]) => {
          changes[key] = { oldValue: storageData[key], newValue: structuredClone(value) };
          storageData[key] = structuredClone(value);
        });
        if (typeof callback === "function") callback();
        emitStorageChange(changes);
      })
    },
    onChanged: {
      addListener: vi.fn((listener) => storageChangedListeners.push(listener)),
      removeListener: vi.fn((listener) => {
        storageChangedListeners = storageChangedListeners.filter((item) => item !== listener);
      })
    }
  };
}

async function loadContentScript() {
  vi.resetModules();
  await import("../src/scripts/content.js");
  await window.__fakedataContentInstalled?.ready;
  await window.__fakedataContentInstalled?.autoMapReady;
}

function sendContentMessage(message) {
  return new Promise((resolveMessage) => messageListener(message, {}, resolveMessage));
}

function activeSession(extra = {}) {
  return { active: true, paused: false, origin: SITE, startedAt: 1, ...extra };
}

function savedPages() {
  const site = storageData[MAPPINGS_KEY] && storageData[MAPPINGS_KEY][SITE];
  return site ? site.pages : [];
}

function indicator() {
  return document.getElementById("fakedata-auto-map-indicator");
}

function indicatorPart(selector) {
  const host = indicator();
  return host && (host.shadowRoot || host).querySelector(selector);
}

async function advance(ms = DEBOUNCE_MS) {
  await vi.advanceTimersByTimeAsync(ms);
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  try {
    window.__fakedataContentInstalled?.dispose?.();
  } catch {
    // Já descartado no teste.
  }
  dom.window.close();
  delete globalThis.chrome;
});

describe("mapeamento automático no content script", () => {
  it("com a sessão ativa, salva os campos e botões da tela como um mapeamento do caminho, sem valores", async () => {
    setupPage();
    setupChrome({ session: activeSession() });
    document.querySelector("#senha").value = "senha-digitada";
    document.querySelector("#nome").value = "Maria digitou";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await loadContentScript();
    await advance();

    const pages = savedPages();
    expect(pages).toHaveLength(1);
    expect(pages[0].autoMap.route).toBe(`${SITE}/clientes/:id/editar`);
    expect(pages[0].pageUrl).toBe(`${SITE}/clientes/42/editar`);
    expect(pages[0].fields.map((field) => field.selector)).toEqual(["#nome", SENHA, "#salvar"]);
    expect(pages[0].fields.find((field) => field.selector === "#salvar")).toMatchObject({ kind: "button", dataType: "button" });
    const json = JSON.stringify(storageData);
    expect(json).not.toContain("senha-digitada");
    expect(json).not.toContain("Maria digitou");
    expect(indicator()).not.toBeNull();
    expect(indicator().dataset.fakedataControl).toBe("true");
    expect(indicatorPart("[data-auto-map-text]").textContent).toMatch(/estado 1 · 3 elementos/);
  });

  it("acrescenta só os elementos novos quando o DOM muda pouco e cria novo estado quando muda muito", async () => {
    setupPage();
    setupChrome({ session: activeSession() });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await loadContentScript();
    await advance();

    document.querySelector("form").insertAdjacentHTML("beforeend", '<input id="apelido" name="apelido">');
    await advance(100);
    // Debounce: outra mudança antes do fim da espera adia a captura.
    document.querySelector("form").insertAdjacentHTML("beforeend", '<input id="cidade" name="cidade">');
    await advance(DEBOUNCE_MS - 100);
    expect(savedPages()[0].fields).toHaveLength(3);
    await advance(100);
    expect(savedPages()).toHaveLength(1);
    expect(savedPages()[0].fields.map((field) => field.selector)).toEqual(["#nome", SENHA, "#salvar", "#apelido", "#cidade"]);

    document.querySelector("form").innerHTML = `
      <input id="cartao" name="cartao"><input id="validade" name="validade">
      <input id="cvv" name="cvv"><button id="pagar" type="button">Pagar</button>`;
    await advance();
    expect(savedPages()).toHaveLength(2);
    expect(savedPages()[1].autoMap.state).toBe(2);
    expect(savedPages()[1].fields.map((field) => field.selector)).toEqual(["#cartao", "#validade", "#cvv", "#pagar"]);
  });

  it("ignora mudanças nos próprios controles da extensão", async () => {
    setupPage();
    setupChrome({ session: activeSession() });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await loadContentScript();
    await advance();
    const writes = chrome.storage.local.set.mock.calls.length;

    document.body.insertAdjacentHTML("beforeend", '<div data-fakedata-control="true"><button id="extensao">x</button></div>');
    await advance();
    expect(chrome.storage.local.set.mock.calls.length).toBe(writes);
  });

  it("não faz nada sem sessão, com sessão finalizada ou de outra origem", async () => {
    setupPage();
    setupChrome({ session: activeSession({ origin: "https://outro.example.test" }) });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await loadContentScript();
    await advance();
    expect(savedPages()).toHaveLength(0);
    expect(indicator()).toBeNull();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it("pausa e retoma pelo indicador da página, e finalizar remove o indicador", async () => {
    setupPage();
    setupChrome({ session: activeSession() });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await loadContentScript();
    await advance();

    const pageClick = vi.fn();
    document.addEventListener("click", pageClick);
    indicatorPart('[data-auto-map-action="pause"]').click();
    expect(storageData[SESSION_KEY].paused).toBe(true);
    expect(indicatorPart("[data-auto-map-text]").textContent).toMatch(/pausado/i);
    expect(indicatorPart('[data-auto-map-action="pause"]').textContent).toBe("Retomar");
    expect(pageClick).not.toHaveBeenCalled();

    document.querySelector("form").insertAdjacentHTML("beforeend", '<input id="pausado" name="pausado">');
    await advance();
    expect(savedPages()[0].fields.map((field) => field.selector)).not.toContain("#pausado");

    indicatorPart('[data-auto-map-action="pause"]').click();
    expect(storageData[SESSION_KEY].paused).toBe(false);
    await advance();
    expect(savedPages()[0].fields.map((field) => field.selector)).toContain("#pausado");

    indicatorPart('[data-auto-map-action="finish"]').click();
    expect(storageData[SESSION_KEY].active).toBe(false);
    expect(indicator()).toBeNull();
  });

  it("começa quando a sessão é ativada depois da injeção (storage.onChanged)", async () => {
    setupPage();
    setupChrome({ session: null });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await loadContentScript();
    expect(indicator()).toBeNull();

    chrome.storage.local.set({ [SESSION_KEY]: activeSession() });
    await advance();
    expect(savedPages()).toHaveLength(1);
    // Outra área do storage não mexe no mapeamento.
    storageChangedListeners.forEach((listener) => listener({ [SESSION_KEY]: { newValue: null } }, "sync"));
    expect(indicator()).not.toBeNull();
  });

  it("AUTO_MAP_SYNC relê a sessão e devolve o estado na página", async () => {
    setupPage();
    setupChrome({ session: null });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await loadContentScript();
    storageData[SESSION_KEY] = activeSession();

    const response = await sendContentMessage({ action: ACTIONS.AUTO_MAP_SYNC });
    expect(response).toMatchObject({ active: true, paused: false, path: "/clientes/:id/editar" });
    await advance();
    const after = await sendContentMessage({ action: ACTIONS.AUTO_MAP_SYNC });
    expect(after.outcome).toMatchObject({ status: "created", state: 1, elementCount: 3 });
  });

  it("não sobrescreve perfis no formato antigo (lista) e avisa no indicador", async () => {
    setupPage();
    setupChrome({ session: activeSession() });
    storageData[MAPPINGS_KEY] = { [SITE]: [{ selector: "#antigo" }] };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await loadContentScript();
    await advance();
    expect(storageData[MAPPINGS_KEY][SITE]).toEqual([{ selector: "#antigo" }]);
    expect(indicatorPart("[data-auto-map-text]").textContent).toMatch(/abra o fakedata/i);
  });

  it("mostra aviso quando o storage recusa a gravação e tenta de novo na próxima mudança", async () => {
    setupPage();
    setupChrome({ session: activeSession() });
    const originalSet = chrome.storage.local.set.getMockImplementation();
    chrome.storage.local.set.mockImplementation((items, callback) => {
      if (!items[MAPPINGS_KEY]) return originalSet(items, callback);
      chrome.runtime.lastError = { message: "QUOTA_BYTES quota exceeded" };
      callback();
      chrome.runtime.lastError = null;
      return undefined;
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await loadContentScript();
    await advance();
    expect(indicator().title).toMatch(/não foi possível salvar/i);

    chrome.storage.local.set.mockImplementation(originalSet);
    document.querySelector("form").insertAdjacentHTML("beforeend", '<span>mudou</span>');
    await advance();
    expect(savedPages()).toHaveLength(1);
  });

  it("o dispose para o observador, remove o indicador e o listener do storage", async () => {
    setupPage();
    setupChrome({ session: activeSession() });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await loadContentScript();
    await advance();
    window.__fakedataContentInstalled.dispose();
    expect(indicator()).toBeNull();
    expect(storageChangedListeners).toHaveLength(0);
    const writes = chrome.storage.local.set.mock.calls.length;
    document.querySelector("form").insertAdjacentHTML("beforeend", '<input id="x1"><input id="x2"><input id="x3">');
    await advance();
    expect(chrome.storage.local.set.mock.calls.length).toBe(writes);
  });

  it("contexto invalidado ao gravar a sessão descarta a instalação sem quebrar a página", async () => {
    setupPage();
    setupChrome({ session: activeSession() });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await loadContentScript();
    await advance();
    chrome.storage.local.set.mockImplementation(() => {
      throw new Error("Extension context invalidated.");
    });
    expect(() => indicatorPart('[data-auto-map-action="pause"]').click()).not.toThrow();
    expect(indicator()).toBeNull();
  });

  it("sem chrome.storage o content script carrega e responde inativo", async () => {
    setupPage();
    setupChrome({ storageAvailable: false });
    await loadContentScript();
    const response = await sendContentMessage({ action: ACTIONS.AUTO_MAP_SYNC });
    expect(response).toMatchObject({ active: false });
  });
});

describe("preenchimento nunca aciona botões", () => {
  it("FILL_FIELD em botão devolve falso sem clicar", async () => {
    setupPage();
    setupChrome({ session: null });
    await loadContentScript();
    const click = vi.fn((event) => event.preventDefault());
    document.querySelector("#salvar").addEventListener("click", click);
    const response = await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#salvar", value: "x" });
    expect(response).toEqual({ filled: false });
    expect(click).not.toHaveBeenCalled();
  });
});
