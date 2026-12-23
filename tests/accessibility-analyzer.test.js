import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { AXE_FILES, readAccessibilityTree, startAccessibilityAnalysis } from "../src/scripts/services/accessibility-analyzer.js";
import { ACTIONS } from "../src/scripts/messages.js";

const axTree = { nodes: [{ nodeId: "1", role: { value: "RootWebArea" }, childIds: [] }] };
const domDocument = { root: { nodeType: 9, children: [] } };

function setup(overrides = {}) {
  globalThis.chrome = createChromeMock({ axTree, domDocument, ...overrides });
  return chrome;
}

afterEach(() => { delete globalThis.chrome; });

describe("readAccessibilityTree", () => {
  it("conecta, lê a árvore e o DOM e desconecta", async () => {
    setup();
    const steps = [];
    const tree = await readAccessibilityTree(10, { onStep: (step) => steps.push(step) });
    expect(tree).toEqual({ axNodes: axTree.nodes, domRoot: domDocument.root });
    expect(steps).toEqual(["connect", "tree", "detach"]);
    expect(chrome.__testUtils.getDebuggerCalls().map((call) => call.method || call.type)).toEqual([
      "attach", "Accessibility.getFullAXTree", "DOM.getDocument", "detach"
    ]);
    expect(chrome.__testUtils.isDebuggerAttached(10)).toBe(false);
    expect(chrome.__testUtils.getDetachListenerCount()).toBe(0);
  });

  it("falha no attach vira erro do tipo attach, sem deixar ouvinte", async () => {
    setup({ debuggerAttachError: "Another debugger is already attached to the tab with id: 10." });
    await expect(readAccessibilityTree(10)).rejects.toMatchObject({ kind: "attach", message: expect.stringContaining("Another debugger") });
    expect(chrome.__testUtils.getDetachListenerCount()).toBe(0);
  });

  it("comando recusado desconecta e avisa", async () => {
    setup({ debuggerCommandError: "Accessibility domain disabled" });
    await expect(readAccessibilityTree(10)).rejects.toMatchObject({ kind: "command" });
    expect(chrome.__testUtils.isDebuggerAttached(10)).toBe(false);
  });

  it("Cancelar na faixa do Chrome (onDetach) interrompe a análise", async () => {
    setup();
    chrome.debugger.sendCommand.mockImplementationOnce(() => {
      chrome.__testUtils.emitDebuggerDetach(10, "canceled_by_user");
    });
    await expect(readAccessibilityTree(10)).rejects.toMatchObject({ kind: "interrupted" });
    expect(chrome.__testUtils.getDetachListenerCount()).toBe(0);
  });

  it("aba fechada durante a leitura também interrompe, com motivo próprio", async () => {
    setup();
    chrome.debugger.sendCommand.mockImplementationOnce(() => chrome.__testUtils.emitDebuggerDetach(10, "target_closed"));
    await expect(readAccessibilityTree(10)).rejects.toThrow("A aba foi fechada.");
  });

  it("onDetach de outra aba é ignorado", async () => {
    setup();
    chrome.debugger.sendCommand.mockImplementationOnce((target, method, params, callback) => {
      chrome.__testUtils.emitDebuggerDetach(99);
      callback(axTree);
    });
    await expect(readAccessibilityTree(10)).resolves.toMatchObject({ axNodes: axTree.nodes });
  });

  it("parar com o attach ainda pendente (pagehide) chama detach mesmo assim", async () => {
    setup();
    chrome.debugger.attach.mockImplementationOnce(() => {});
    const control = {};
    const promise = readAccessibilityTree(10, { control });
    control.abort();
    await expect(promise).rejects.toMatchObject({ kind: "cancelled" });
    expect(chrome.debugger.detach).toHaveBeenCalledWith({ tabId: 10 }, expect.any(Function));
    expect(chrome.__testUtils.getDetachListenerCount()).toBe(0);
  });

  it("Parar análise desconecta na hora", async () => {
    setup();
    const control = {};
    chrome.debugger.sendCommand.mockImplementationOnce(() => control.abort());
    await expect(readAccessibilityTree(10, { control })).rejects.toMatchObject({ kind: "cancelled" });
    expect(chrome.__testUtils.isDebuggerAttached(10)).toBe(false);
  });
});

describe("startAccessibilityAnalysis", () => {
  it("com o leitor: traz a aba para a frente, lê a árvore, injeta o axe e roda as regras com os caminhos", async () => {
    setup();
    const steps = [];
    const { promise } = startAccessibilityAnalysis({
      tabId: 10, withReader: true, onStep: (step) => steps.push(step), readerPathsOf: (tree) => (tree ? ["1.0"] : [])
    });
    const { raw, tree } = await promise;
    expect(tree.axNodes).toEqual(axTree.nodes);
    expect(raw.axeVersion).toBe("4.14.1");
    expect(steps).toEqual(["connect", "tree", "detach", "rules"]);
    expect(chrome.tabs.update).toHaveBeenCalledWith(10, { active: true }, expect.any(Function));
    expect(chrome.scripting.executeScript).toHaveBeenCalledWith({ target: { tabId: 10 }, files: [...AXE_FILES] }, expect.any(Function));
    const sent = chrome.__testUtils.getSentMessages().find((item) => item.message.action === ACTIONS.ACCESSIBILITY_ANALYZE);
    expect(sent).toEqual({ tabId: 10, message: { action: ACTIONS.ACCESSIBILITY_ANALYZE, readerPaths: ["1.0"] } });
  });

  it("só as regras: não toca no depurador", async () => {
    setup();
    const { raw, tree } = await startAccessibilityAnalysis({ tabId: 10, withReader: false }).promise;
    expect(tree).toBe(null);
    expect(raw).toBeTruthy();
    expect(chrome.debugger.attach).not.toHaveBeenCalled();
  });

  it.each([true, false])("sem chrome.debugger (manifest antigo em uso) avisa que a extensão está desatualizada, sem tocar na aba (leitor: %s)", async (withReader) => {
    setup();
    delete chrome.debugger;
    await expect(startAccessibilityAnalysis({ tabId: 10, withReader }).promise).rejects.toMatchObject({ kind: "outdated" });
    expect(chrome.tabs.update).not.toHaveBeenCalled();
    expect(chrome.scripting.executeScript).not.toHaveBeenCalled();
  });

  it("página que não deixa injetar vira erro do tipo page", async () => {
    setup({ scriptingExecuteScript: false });
    await expect(startAccessibilityAnalysis({ tabId: 10, withReader: false }).promise).rejects.toMatchObject({ kind: "page", message: "Cannot access contents" });
  });

  it("erro devolvido pelo content script vira erro do tipo page", async () => {
    setup({ sendMessageResponses: { [ACTIONS.ACCESSIBILITY_ANALYZE]: { error: "O axe-core não foi carregado na página." } } });
    await expect(startAccessibilityAnalysis({ tabId: 10, withReader: false }).promise).rejects.toThrow("axe-core não foi carregado");
  });

  it("sem resposta do content script também falha", async () => {
    setup({ sendMessageResponses: {} });
    await expect(startAccessibilityAnalysis({ tabId: 10, withReader: false }).promise).rejects.toThrow("A página não respondeu.");
  });

  it("parar durante as regras descarta o resultado", async () => {
    setup();
    const analysis = startAccessibilityAnalysis({ tabId: 10, withReader: false });
    analysis.cancel();
    await expect(analysis.promise).rejects.toMatchObject({ kind: "cancelled" });
  });

  it("executeScript que lança de forma síncrona vira erro do tipo page", async () => {
    setup();
    chrome.scripting.executeScript = vi.fn(() => { throw new Error("Extension context invalidated."); });
    await expect(startAccessibilityAnalysis({ tabId: 10, withReader: false }).promise).rejects.toMatchObject({ kind: "page" });
  });
});
