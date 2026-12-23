// Análise de acessibilidade de uma aba (ADR 019). Duas fontes:
// 1. Leitor (opcional): chrome.debugger conecta na aba só durante a leitura da árvore de
//    acessibilidade (Accessibility.getFullAXTree) e do DOM (DOM.getDocument) e desconecta
//    logo em seguida, inclusive em erro ou ao parar. Enquanto está conectado o Chrome mostra a
//    faixa "FakeData começou a depurar este navegador"; Cancelar nela dispara onDetach e a
//    análise vira "interrompida".
// 2. Regras: o axe-core é injetado no mundo isolado da extensão e o content
//    script roda a análise (ACCESSIBILITY_ANALYZE). Não precisa do depurador.
// Nada sai do navegador.
import { ACTIONS } from "../messages.js";
import { isManifestOutdated } from "./manifest-check.js";
import { sendMessageToTab } from "./tabs-service.js";

// Só o axe.min.js: aplicar a tradução do axe (locale no configure) compilaria templates com
// new Function. Os textos em português vêm de data/axe-texts-pt-br.js (estáticos).
export const AXE_FILES = Object.freeze(["src/vendor/axe-core/axe.min.js"]);
const PROTOCOL_VERSION = "1.3";

// kind: "attach" (não conectou), "interrupted" (Cancelar na faixa ou aba fechada),
// "cancelled" (Parar análise), "command" (o depurador recusou um comando), "page" (regras),
// "outdated" (o Chrome ainda usa um manifest antigo da extensão).
export class AnalysisError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = "AnalysisError";
    this.kind = kind;
  }
}

function lastErrorMessage() {
  const error = chrome.runtime.lastError;
  return error ? String(error.message || error) : "";
}

function detach(tabId, callback = () => {}) {
  try {
    chrome.debugger.detach({ tabId }, () => {
      lastErrorMessage(); // já desconectado (aba fechada, Cancelar): nada a fazer.
      callback();
    });
  } catch (_error) {
    callback();
  }
}

// Lê a árvore e o DOM e desconecta. `control.abort()` para no meio e desconecta.
export function readAccessibilityTree(tabId, { onStep = () => {}, control = {} } = {}) {
  return new Promise((resolve, reject) => {
    let finished = false;
    let attached = false;
    const target = { tabId };

    function cleanup() {
      chrome.debugger.onDetach.removeListener(onDetach);
      control.abort = () => {};
    }
    function fail(error) {
      if (finished) return;
      finished = true;
      const done = () => { cleanup(); reject(error); };
      if (attached) detach(tabId, done);
      else done();
    }
    function onDetach(source, reason) {
      if (!source || source.tabId !== tabId || finished) return;
      attached = false;
      fail(new AnalysisError("interrupted", reason === "target_closed" ? "A aba foi fechada." : "A conexão com o depurador foi encerrada."));
    }
    function command(method, params, next) {
      chrome.debugger.sendCommand(target, method, params, (result) => {
        const message = lastErrorMessage();
        if (finished) return;
        if (message) {
          fail(new AnalysisError("command", message));
          return;
        }
        next(result || {});
      });
    }

    let attaching = true;
    control.abort = () => {
      // Attach ainda pendente (ex.: pagehide logo depois do clique): pede o detach já, porque o
      // callback do attach pode nunca rodar se a página da extensão estiver fechando.
      if (attaching && !finished) detach(tabId);
      fail(new AnalysisError("cancelled", "Análise parada."));
    };
    chrome.debugger.onDetach.addListener(onDetach);
    chrome.debugger.attach(target, PROTOCOL_VERSION, () => {
      attaching = false;
      const message = lastErrorMessage();
      if (finished) {
        // Parou enquanto conectava: desconecta o que acabou de abrir.
        if (!message) detach(tabId);
        return;
      }
      if (message) {
        fail(new AnalysisError("attach", message));
        return;
      }
      attached = true;
      onStep("connect");
      command("Accessibility.getFullAXTree", {}, (axTree) => {
        command("DOM.getDocument", { depth: -1, pierce: false }, (dom) => {
          const tree = { axNodes: axTree.nodes || [], domRoot: dom.root || null };
          onStep("tree", tree);
          finished = true;
          detach(tabId, () => {
            attached = false;
            cleanup();
            onStep("detach");
            resolve(tree);
          });
        });
      });
    });
  });
}

function injectAxe(tabId) {
  return new Promise((resolve, reject) => {
    try {
      chrome.scripting.executeScript({ target: { tabId }, files: [...AXE_FILES] }, () => {
        const message = lastErrorMessage();
        if (message) reject(new AnalysisError("page", message));
        else resolve();
      });
    } catch (error) {
      reject(new AnalysisError("page", String(error && error.message || error)));
    }
  });
}

function runRules(tabId, readerPaths) {
  return new Promise((resolve, reject) => {
    sendMessageToTab(tabId, { action: ACTIONS.ACCESSIBILITY_ANALYZE, readerPaths }, (response, error) => {
      if (error) reject(new AnalysisError("page", String(error.message || error)));
      else if (!response || response.error || !response.result) reject(new AnalysisError("page", (response && response.error) || "A página não respondeu."));
      else resolve(response.result);
    }, true);
  });
}

function activate(tabId) {
  return new Promise((resolve) => {
    if (!chrome.tabs || typeof chrome.tabs.update !== "function") {
      resolve();
      return;
    }
    chrome.tabs.update(tabId, { active: true }, () => {
      lastErrorMessage();
      resolve();
    });
  });
}

// Devolve { promise, cancel }. A promise resolve com { raw, tree } (tree é null sem o leitor).
// readerPathsOf(tree) diz quais elementos da árvore precisam de seletor na página.
export function startAccessibilityAnalysis({ tabId, withReader, onStep = () => {}, readerPathsOf = () => [] }) {
  const control = { abort: () => {} };
  let cancelled = false;
  const ensureActive = () => {
    if (cancelled) throw new AnalysisError("cancelled", "Análise parada.");
  };
  const promise = (async () => {
    if (isManifestOutdated()) throw new AnalysisError("outdated", "");
    let tree = null;
    if (withReader) {
      // A faixa do depurador aparece na aba analisada: ela vem para a frente antes de conectar.
      await activate(tabId);
      ensureActive();
      tree = await readAccessibilityTree(tabId, { onStep, control });
    }
    ensureActive();
    await injectAxe(tabId);
    ensureActive();
    const raw = await runRules(tabId, readerPathsOf(tree));
    ensureActive();
    onStep("rules");
    return { raw, tree };
  })();
  return {
    promise,
    cancel() {
      cancelled = true;
      control.abort();
    }
  };
}
