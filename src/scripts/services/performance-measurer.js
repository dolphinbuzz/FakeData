// Mede uma aba (ADR 022). Em "reload", registra a coleta para document_start, recarrega sem
// cache, lê e repete; em "current", lê o carregamento que já aconteceu. Em qualquer fim
// (sucesso, erro, Parar, aba fechada, Cancelar na faixa, painel fechado) tira a coleta e a
// simulação. Nada sai do navegador e nada vai para o console.
import { PERFORMANCE_INP_PORT } from "../messages.js";
import { originMatchPattern } from "./endpoint-mapping-service.js";
import { isSimulated } from "../domain/perf-analysis.js";
import { isManifestOutdated } from "./manifest-check.js";
import { releaseOrphanSimulation, startSimulation } from "./network-simulation.js";

export const COLLECTOR_SCRIPT_ID = "fakedata-performance-collector";
const COLLECTOR_FILE = "src/scripts/performance-collector.js";
const AUDIT_FILE = "src/scripts/performance-page-audit.js";
// Presa enquanto alguma janela da extensão mede; o navegador solta se o processo morrer.
const LOCK_NAME = "fakedata-performance";
const LOAD_TIMEOUT_MS = 120000;
const READ_ATTEMPTS = 4;
const RETRY_MS = 500;

// kind: "cancelled", "closed", "interrupted", "attach", "timeout", "hidden", "page" ou
// "outdated" (o Chrome ainda usa um manifest antigo da extensão).
export class MeasurementError extends Error {
  constructor(kind, message = "") {
    super(message);
    this.name = "MeasurementError";
    this.kind = kind;
  }
}

// Chama uma API chrome.* no estilo callback; o lastError vira rejeição.
function call(api, method, ...args) {
  return new Promise((resolve, reject) => {
    try {
      api[method](...args, (result) => {
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(String(error.message || error)));
        else resolve(result);
      });
    } catch (error) {
      reject(error);
    }
  });
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// ---------- funções que rodam na página ----------

/* v8 ignore start -- serializada e executada na página; coberta pelo teste no navegador real */
function readInPage(moduleUrl, options) {
  return import(moduleUrl).then((audit) => audit.readPerformanceSample(options))
    .then((sample) => ({ sample }), (error) => ({ error: String(error && error.message) }));
}

function typedInPage(moduleUrl) {
  return import(moduleUrl).then((audit) => ({ typed: audit.hasTypedContent() }), () => null);
}
/* v8 ignore stop */

function stopInPage() {
  if (Object.hasOwn(globalThis, "__fakedataPerformance")) globalThis.__fakedataPerformance.release();
}

// O Chrome restaura a rolagem ao recarregar: medir a partir do meio da página daria outro LCP
// e outro CLS, diferentes dos de quem acabou de chegar.
function scrollToTopInPage() {
  scrollTo({ top: 0, left: 0, behavior: "instant" });
}

async function runInPage(tabId, func, args = []) {
  const results = await call(chrome.scripting, "executeScript", {
    target: { tabId }, func, args: [chrome.runtime.getURL(AUDIT_FILE), ...args], injectImmediately: true
  });
  return results && results[0] ? results[0].result : null;
}

// Há algo digitado? "yes", "no" ou "unknown" (não deu para conferir). O conteúdo não sai da página.
export async function checkTypedContent(tabId) {
  try {
    const result = await runInPage(tabId, typedInPage);
    if (!result || typeof result.typed !== "boolean") return "unknown";
    return result.typed ? "yes" : "no";
  } catch {
    return "unknown";
  }
}

// isEnded: se a medição parou no meio do registro, o que acabou de entrar sai de novo.
async function registerCollector(url, isEnded) {
  const script = {
    id: COLLECTOR_SCRIPT_ID, js: [COLLECTOR_FILE], matches: [originMatchPattern(url)],
    runAt: "document_start", world: "ISOLATED", allFrames: false, persistAcrossSessions: false
  };
  await unregisterCollector();
  if (isEnded()) return;
  await call(chrome.scripting, "registerContentScripts", [script]);
  if (isEnded()) await unregisterCollector();
}

// "Script inexistente" é esperado quando nada estava registrado.
function unregisterCollector() {
  return call(chrome.scripting, "unregisterContentScripts", { ids: [COLLECTOR_SCRIPT_ID] }).catch(() => {});
}

function holdLock() {
  let release = () => {};
  // A medição pode acabar antes de o navegador conceder a trava: aí ela é solta ao chegar.
  let released = false;
  if (navigator.locks) {
    navigator.locks.request(LOCK_NAME, { mode: "shared" }, () => (released ? undefined : new Promise((resolve) => { release = resolve; }))).catch(() => {});
  }
  return () => {
    released = true;
    release();
  };
}

// Ao abrir o painel: tira a coleta registrada e a simulação deixadas por um painel que travou.
// Com medição em curso em outra janela (trava presa), não mexe em nada.
export async function recoverFromCrash() {
  const recover = async (lock) => {
    if (!lock) return;
    await unregisterCollector();
    const contexts = chrome.runtime.getContexts ? await chrome.runtime.getContexts({}).catch(() => null) : [];
    await releaseOrphanSimulation({ alone: Boolean(contexts) && contexts.length <= 1 });
  };
  try {
    if (navigator.locks) await navigator.locks.request(LOCK_NAME, { ifAvailable: true }, recover);
    else await recover(true);
  } catch {
    // Contexto encerrado no meio: a próxima abertura tenta de novo.
  }
}

// Mostra uma aba: a medida só vale com a página visível.
export function showTab(tabId) {
  return call(chrome.tabs, "update", tabId, { active: true }).catch(() => {});
}

export function startMeasurement({ tabId, url, mode, runs, simulation, onStep = () => {} }) {
  const reload = mode === "reload";
  let ended = false;
  let simulator = null;
  let abort;
  let onLoaded = () => {};
  const releaseLock = holdLock();
  const aborted = new Promise((_resolve, reject) => { abort = reject; });
  aborted.catch(() => {});
  // Qualquer espera perde para o cancelamento.
  const step = (promise) => Promise.race([promise, aborted]);

  function onUpdated(updatedId, changeInfo) {
    if (updatedId === tabId && changeInfo && changeInfo.status) onLoaded(changeInfo.status);
  }
  function onRemoved(removedId) {
    if (removedId === tabId) abort(new MeasurementError("closed"));
  }

  // Síncrona de propósito: no fechamento do painel não há outra volta do evento.
  function restorePage(stopCollector) {
    if (ended) return;
    ended = true;
    releaseLock();
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.tabs.onRemoved.removeListener(onRemoved);
    if (simulator) simulator.stop();
    if (reload) unregisterCollector();
    if (stopCollector) call(chrome.scripting, "executeScript", { target: { tabId }, func: stopInPage, injectImmediately: true }).catch(() => {});
  }

  async function reloadAndWait() {
    let timer;
    const loaded = new Promise((resolve, reject) => {
      let started = false;
      onLoaded = (status) => {
        if (status === "loading") started = true;
        else if (status === "complete" && started) resolve();
      };
      timer = setTimeout(() => reject(new MeasurementError("timeout")), LOAD_TIMEOUT_MS);
    });
    loaded.catch(() => {});
    try {
      await step(call(chrome.scripting, "executeScript", { target: { tabId }, func: scrollToTopInPage, injectImmediately: true }).catch(() => {}));
      await step(call(chrome.tabs, "reload", tabId, { bypassCache: true }));
      await step(loaded);
    } finally {
      clearTimeout(timer);
      onLoaded = () => {};
    }
  }

  // A página pode redirecionar entre o carregamento e a leitura: tenta de novo no documento novo.
  async function read(options) {
    let message = "";
    for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
      if (attempt) await step(wait(RETRY_MS));
      try {
        await step(call(chrome.scripting, "executeScript", { target: { tabId }, files: [COLLECTOR_FILE], injectImmediately: true }));
        const result = await step(runInPage(tabId, readInPage, [options]));
        if (result && result.sample) return result.sample;
        message = (result && result.error) || message;
      } catch (error) {
        if (error instanceof MeasurementError) throw error;
        message = error.message;
      }
    }
    throw new MeasurementError("page", message);
  }

  const promise = (async () => {
    if (!/^https?:/i.test(url || "")) {
      restorePage(false);
      throw new MeasurementError("page");
    }
    if (isManifestOutdated()) {
      restorePage(false);
      throw new MeasurementError("outdated");
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    const samples = [];
    const total = reload ? runs : 1;
    try {
      if (reload) {
        await step(showTab(tabId));
        if (isSimulated(simulation)) {
          simulator = startSimulation(tabId, simulation, () => abort(new MeasurementError("interrupted")));
          await step(simulator.ready.catch((error) => { throw new MeasurementError("attach", error.message); }));
        }
        await step(registerCollector(url, () => ended));
      }
      for (let run = 1; run <= total; run += 1) {
        onStep({ state: "loading", run });
        if (reload) await reloadAndWait();
        const sample = await read({ settle: reload, watch: run === total });
        if (sample.hidden) throw new MeasurementError("hidden");
        samples.push(sample);
        onStep({ state: "done", run, sample });
      }
      restorePage(false);
      return samples;
    } catch (error) {
      restorePage(true);
      throw error instanceof MeasurementError ? error : new MeasurementError("page", error.message);
    }
  })();

  return {
    promise,
    cancel() {
      abort(new MeasurementError("cancelled"));
      restorePage(true);
    }
  };
}

// Recebe o INP da página medida enquanto a porta estiver aberta. Devolve a função que para.
export function watchInteractions(tabId, onInteraction) {
  let port = null;
  try {
    port = chrome.tabs.connect(tabId, { name: PERFORMANCE_INP_PORT, frameId: 0 });
    port.onMessage.addListener((message) => {
      if (port && message && message.inp) onInteraction(message.inp);
    });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      port = null;
    });
  } catch {
    port = null;
  }
  return () => {
    if (port) port.disconnect();
    port = null;
  };
}
