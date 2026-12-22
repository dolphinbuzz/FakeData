// Handler ACCESSIBILITY_ANALYZE do content script: usa o axe-core já injetado no mundo isolado.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";

const AXE_SOURCE = readFileSync(resolve("node_modules/axe-core/axe.min.js"), "utf8");
let dom;
let messageListener;

function setup({ withAxe }) {
  dom = new JSDOM(`<!doctype html><html><head><title>Cadastro</title></head><body>
    <main><h1>Cadastro</h1><input id="cpf" placeholder="000.000.000-00"><button id="olho"></button></main>
  </body></html>`, { url: "https://loja.test/cadastro", pretendToBeVisual: true, runScripts: "outside-only" });
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, Element: dom.window.Element, Node: dom.window.Node,
    HTMLElement: dom.window.HTMLElement, HTMLInputElement: dom.window.HTMLInputElement,
    HTMLSelectElement: dom.window.HTMLSelectElement, HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
    Event: dom.window.Event, KeyboardEvent: dom.window.KeyboardEvent, MutationObserver: dom.window.MutationObserver,
    history: dom.window.history
  });
  dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 10, height: 10 }];
  dom.window.HTMLElement.prototype.scrollIntoView = vi.fn();
  if (withAxe) dom.window.eval(AXE_SOURCE);
  globalThis.chrome = {
    runtime: {
      id: "test-extension-id",
      getURL: vi.fn((filePath) => pathToFileURL(resolve(filePath)).href),
      sendMessage: vi.fn(),
      onMessage: { addListener: vi.fn((listener) => { messageListener = listener; }), removeListener: vi.fn() }
    }
  };
}

async function load() {
  vi.resetModules();
  await import("../src/scripts/content.js");
  await window.__fakedataContentInstalled?.ready;
}

const send = (message) => new Promise((resolveMessage) => messageListener(message, {}, resolveMessage));

describe("content script: ACCESSIBILITY_ANALYZE", () => {
  afterEach(() => { window.__fakedataContentInstalled?.dispose?.(); delete globalThis.chrome; });

  describe("com o axe-core injetado", () => {
    beforeEach(async () => { setup({ withAxe: true }); await load(); });

    it("devolve o resultado da análise com seletores do projeto", async () => {
      const response = await send({ action: ACTIONS.ACCESSIBILITY_ANALYZE, readerPaths: [] });
      expect(response.error).toBeUndefined();
      const rules = response.result.results.map((item) => item.ruleId);
      expect(rules).toContain("button-name");
      expect(rules).toContain("fakedata-placeholder-label");
      expect(response.result.page.title).toBe("Cadastro");
    });
  });

  describe("mensagem logo depois da injeção", () => {
    beforeEach(() => setup({ withAxe: true }));

    it("espera os módulos carregarem antes de analisar", async () => {
      vi.resetModules();
      await import("../src/scripts/content.js");
      // Sem aguardar __fakedataContentInstalled.ready: a análise precisa do selector-engine.
      const response = await send({ action: ACTIONS.ACCESSIBILITY_ANALYZE, readerPaths: [] });
      expect(response.error).toBeUndefined();
      expect(response.result.results.find((item) => item.ruleId === "button-name").nodes[0].selector).toBe("#olho");
    });
  });

  describe("sem o axe-core", () => {
    beforeEach(async () => { setup({ withAxe: false }); await load(); });

    it("responde com erro em vez de quebrar a página", async () => {
      const response = await send({ action: ACTIONS.ACCESSIBILITY_ANALYZE });
      expect(response.error).toContain("axe-core não foi carregado");
    });
  });
});
