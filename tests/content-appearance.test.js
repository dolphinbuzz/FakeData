import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";
import { deriveCustomTokens } from "../src/scripts/domain/custom-theme.js";
import { getTheme } from "../src/scripts/domain/themes.js";

// A marcação e o botão flutuante na página testada seguem a aparência escolhida na extensão,
// lida de chrome.storage.local ("appearance") e acompanhada por storage.onChanged.
let dom;
let messageListener;
let storageListeners;

function setupPage() {
  dom = new JSDOM(`<!doctype html><body><form>
    <label for="email">E-mail</label><input id="email" type="email">
    <label for="cpf">CPF</label><input id="cpf" name="cpf">
  </form></body>`, { url: "https://sistema.example.test/cadastro", pretendToBeVisual: true });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    Node: dom.window.Node,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLSelectElement: dom.window.HTMLSelectElement,
    HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
    Event: dom.window.Event,
    KeyboardEvent: dom.window.KeyboardEvent,
    MutationObserver: dom.window.MutationObserver,
    history: dom.window.history
  });
  dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 10, height: 10 }];
  dom.window.HTMLElement.prototype.scrollIntoView = vi.fn();
}

function setupChrome(appearance) {
  messageListener = null;
  storageListeners = [];
  globalThis.chrome = {
    runtime: {
      id: "test-extension-id",
      lastError: null,
      getURL: vi.fn((filePath) => pathToFileURL(resolve(filePath)).href),
      sendMessage: vi.fn(),
      onMessage: { addListener: vi.fn((listener) => { messageListener = listener; }), removeListener: vi.fn() }
    },
    storage: {
      local: { get: vi.fn((defaults, callback) => callback({ ...defaults, ...(appearance ? { appearance } : {}) })) },
      onChanged: { addListener: vi.fn((listener) => storageListeners.push(listener)), removeListener: vi.fn() }
    }
  };
}

async function load(appearance) {
  setupPage();
  setupChrome(appearance);
  vi.resetModules();
  await import("../src/scripts/content.js");
  await window.__fakedataContentInstalled.ready;
  await window.__fakedataContentInstalled.appearanceReady;
  await new Promise((resolveTick) => setTimeout(resolveTick, 0));
}

const send = (message) => new Promise((resolveMessage) => messageListener(message, {}, resolveMessage));
const email = () => document.querySelector("#email");
const controlCss = () => document.querySelector("#fakedata-page-control-style").textContent;
const changeAppearance = (newValue) => storageListeners.forEach((listener) => listener({ appearance: { newValue } }, "local"));

afterEach(() => {
  vi.restoreAllMocks();
  dom.window.close();
  delete globalThis.chrome;
});

describe("content script - aparência na página testada", () => {
  it("marca com contorno amarelo (marca-texto) e anel escuro por dentro, com prioridade important", async () => {
    await load({ theme: "light" });
    await send({ action: ACTIONS.MARK_FIELD, selector: "#email" });
    const { mark, "on-mark": onMark } = getTheme("light").tokens;
    expect(email().style.getPropertyValue("outline")).toBe(`3px solid ${mark}`);
    expect(email().style.getPropertyPriority("outline")).toBe("important");
    expect(email().style.getPropertyValue("box-shadow")).toBe(`0 0 0 2px ${onMark}`);
    expect(email().style.getPropertyPriority("box-shadow")).toBe("important");
  });

  it("devolve o box-shadow original da página ao desmarcar", async () => {
    await load({ theme: "light" });
    email().style.setProperty("box-shadow", "0 0 4px blue");
    await send({ action: ACTIONS.MARK_FIELD, selector: "#email" });
    await send({ action: ACTIONS.UNMARK_FIELD, selector: "#email" });
    expect(email().style.getPropertyValue("box-shadow")).toBe("0 0 4px blue");
    expect(email().style.getPropertyValue("outline")).toBe("");
  });

  it("desmarcar um campo marcado por uma instalação anterior tira também o anel, mas não a sombra da página", async () => {
    await load({ theme: "light" });
    // Marcação deixada por um content script anterior (ex.: extensão recarregada).
    email().style.setProperty("outline", "3px solid #f2d531", "important");
    email().style.setProperty("box-shadow", "0 0 0 2px #1b1a10", "important");
    document.querySelector("#cpf").style.setProperty("box-shadow", "0 0 4px blue");
    await send({ action: ACTIONS.UNMARK_FIELD, selector: "#email" });
    await send({ action: ACTIONS.UNMARK_FIELD, selector: "#cpf" });
    expect(email().style.getPropertyValue("outline")).toBe("");
    expect(email().style.getPropertyValue("box-shadow")).toBe("");
    expect(document.querySelector("#cpf").style.getPropertyValue("box-shadow")).toBe("0 0 4px blue");
  });

  it("no alto contraste o contorno passa a 4 px, na cor do tema", async () => {
    await load({ theme: "hc-dark" });
    await send({ action: ACTIONS.HIGHLIGHT_FIELD, selector: "#email" });
    expect(email().style.getPropertyValue("outline")).toBe(`4px solid ${getTheme("hc-dark").tokens.mark}`);
  });

  it("o botão flutuante usa a cor de ação do tema", async () => {
    await load({ theme: "carbon" });
    const { accent, "on-accent": onAccent } = getTheme("carbon").tokens;
    expect(controlCss()).toContain(`background: ${accent}`);
    expect(controlCss()).toContain(`color: ${onAccent}`);
    expect(controlCss()).not.toContain("#2563eb");
  });

  it("no personalizado, usa as cores calculadas", async () => {
    const custom = { base: "dark", background: "#1f3a2e", text: "#e6f2ea", accent: "#e0a100", mark: "#ff66cc" };
    await load({ theme: "custom", custom });
    const { tokens } = deriveCustomTokens(custom);
    expect(controlCss()).toContain(`background: ${tokens.accent}`);
    await send({ action: ACTIONS.MARK_FIELD, selector: "#email" });
    expect(email().style.getPropertyValue("outline")).toBe(`3px solid ${tokens.mark}`);
  });

  it("acompanha a troca de tema feita na extensão, inclusive nos campos já marcados", async () => {
    await load({ theme: "light" });
    await send({ action: ACTIONS.MARK_FIELD, selector: "#email" });
    changeAppearance({ theme: "signals" });
    const signals = getTheme("signals").tokens;
    expect(email().style.getPropertyValue("outline")).toBe(`3px solid ${signals.mark}`);
    expect(controlCss()).toContain(`background: ${signals.accent}`);
    // Mudança de outra chave ou de outra área não mexe no tema.
    storageListeners.forEach((listener) => listener({ appearance: { newValue: { theme: "hc-dark" } } }, "sync"));
    expect(email().style.getPropertyValue("outline")).toBe(`3px solid ${signals.mark}`);
  });

  it("sem storage (ou antes de ler), usa o amarelo do marca-texto", async () => {
    setupPage();
    setupChrome(null);
    delete globalThis.chrome.storage;
    vi.resetModules();
    await import("../src/scripts/content.js");
    await window.__fakedataContentInstalled.ready;
    await send({ action: ACTIONS.MARK_FIELD, selector: "#email" });
    expect(email().style.getPropertyValue("outline")).toBe("3px solid #f2d531");
  });
});
