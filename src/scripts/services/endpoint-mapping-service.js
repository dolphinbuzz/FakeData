// Mapeamento de endpoints: liga/desliga a captura e lê o que foi capturado.
//
// A captura fica em chrome.storage.session (só em memória; o navegador apaga ao fechar) e os
// scripts de captura são registrados com chrome.scripting.registerContentScripts, sem
// persistir entre sessões, para serem reinjetados a cada navegação na origem mapeada mesmo
// com a extensão fechada. Não exige permissões além de "scripting", "storage" e <all_urls>.
import { ENDPOINT_COUNT_KEY, ENDPOINT_REQUEST_PREFIX, ENDPOINT_SCRIPT_IDS, ENDPOINT_SESSION_KEY, ENDPOINT_SHAPE_SIZE_KEY } from "../domain/endpoint-capture.js";
import { ENDPOINT_EDIT_PREFIX } from "../domain/endpoint-edit.js";

const RECORDER_FILE = "src/scripts/endpoint-recorder.js";
const COLLECTOR_FILE = "src/scripts/endpoint-collector.js";

export function isEndpointMappingSupported() {
  return Boolean(
    chrome.storage && chrome.storage.session && typeof chrome.storage.session.setAccessLevel === "function" &&
    chrome.scripting && typeof chrome.scripting.registerContentScripts === "function"
  );
}

// Padrão de correspondência da origem. Padrões do Chrome não têm porta: o coletor confere a
// origem completa (com porta) antes de gravar.
export function originMatchPattern(origin) {
  const parsed = new URL(origin);
  return `${parsed.protocol}//${parsed.hostname}/*`;
}

// Chama uma API chrome.* no estilo callback e devolve { error, result } com o lastError.
function call(api, method, ...args) {
  return new Promise((resolve) => {
    try {
      api[method](...args, (result) => {
        const error = chrome.runtime.lastError;
        resolve(error ? { error: new Error(error.message || String(error)) } : { result });
      });
    } catch (error) {
      resolve({ error });
    }
  });
}

function sessionArea() {
  return chrome.storage.session;
}

function setAccessLevel(accessLevel) {
  return call(sessionArea(), "setAccessLevel", { accessLevel });
}

function unregisterScripts() {
  // Erro de "script inexistente" é esperado quando nada estava registrado.
  return call(chrome.scripting, "unregisterContentScripts", { ids: Object.values(ENDPOINT_SCRIPT_IDS) });
}

// Chaves do mapeamento no storage.session: sessão, contadores, requisições e edições.
function isMappingKey(key) {
  return key === ENDPOINT_SESSION_KEY || key === ENDPOINT_COUNT_KEY || key === ENDPOINT_SHAPE_SIZE_KEY ||
    key.startsWith(ENDPOINT_REQUEST_PREFIX) || key.startsWith(ENDPOINT_EDIT_PREFIX);
}

/**
 * Lê a sessão de mapeamento, as requisições capturadas (em ordem de captura) e as edições de
 * cURL por grupo. total é quantas requisições os coletores já gravaram na sessão (para o teto
 * MAX_TOTAL_REQUESTS).
 * @param {(data: {session: object|null, requests: object[], total: number, edits: Record<string, object>}, error: Error|null) => void} callback
 */
export function readEndpointMapping(callback) {
  call(sessionArea(), "get", null).then(({ error, result }) => {
    if (error) {
      callback({ session: null, requests: [], total: 0, edits: {} }, error);
      return;
    }
    const items = result || {};
    const requests = Object.keys(items)
      .filter((key) => key.startsWith(ENDPOINT_REQUEST_PREFIX))
      .map((key) => items[key])
      .filter((item) => item && typeof item === "object")
      .sort((a, b) => (a.capturedAt || 0) - (b.capturedAt || 0));
    const total = Number(items[ENDPOINT_COUNT_KEY]) || 0;
    const edits = {};
    Object.keys(items).filter((key) => key.startsWith(ENDPOINT_EDIT_PREFIX)).forEach((key) => {
      if (items[key] && typeof items[key] === "object") edits[key.slice(ENDPOINT_EDIT_PREFIX.length)] = items[key];
    });
    callback({ session: items[ENDPOINT_SESSION_KEY] || null, requests, total, edits }, null);
  });
}

async function stop(extra = {}) {
  const { result } = await call(sessionArea(), "get", ENDPOINT_SESSION_KEY);
  const session = result && result[ENDPOINT_SESSION_KEY];
  if (session) await call(sessionArea(), "set", { [ENDPOINT_SESSION_KEY]: { ...session, ...extra, active: false } });
  await unregisterScripts();
  // Sem acesso, um coletor que ainda esteja numa página aberta não consegue mais gravar.
  const { error } = await setAccessLevel("TRUSTED_CONTEXTS");
  return error || null;
}

/**
 * Para a captura e mantém o que foi capturado até exportar, descartar ou fechar o navegador.
 * @param {{tabClosed?: boolean}} [details] tabClosed marca que a aba mapeada foi fechada
 */
export function stopEndpointMapping(details, callback) {
  stop(details && details.tabClosed ? { tabClosed: true } : {}).then(callback);
}

async function start(tab) {
  const origin = new URL(tab.url).origin;
  let step = await setAccessLevel("TRUSTED_AND_UNTRUSTED_CONTEXTS");
  if (step.error) return step.error;
  step = await call(sessionArea(), "set", {
    [ENDPOINT_SESSION_KEY]: { active: true, tabId: tab.id, origin, startedAt: Date.now() }
  });
  if (step.error) return step.error;
  await unregisterScripts();
  const matches = [originMatchPattern(origin)];
  step = await call(chrome.scripting, "registerContentScripts", [
    { id: ENDPOINT_SCRIPT_IDS.recorder, js: [RECORDER_FILE], matches, runAt: "document_start", world: "MAIN", persistAcrossSessions: false },
    { id: ENDPOINT_SCRIPT_IDS.collector, js: [COLLECTOR_FILE], matches, runAt: "document_start", persistAcrossSessions: false }
  ]);
  if (step.error) return step.error;
  // A página já aberta não recebe os scripts registrados até navegar: injeta agora.
  step = await call(chrome.scripting, "executeScript", { target: { tabId: tab.id }, files: [COLLECTOR_FILE] });
  if (step.error) return step.error;
  step = await call(chrome.scripting, "executeScript", { target: { tabId: tab.id }, files: [RECORDER_FILE], world: "MAIN" });
  return step.error || null;
}

/**
 * Começa a capturar as requisições XHR/fetch da origem da aba. Em erro, desfaz o que já tinha
 * ligado (scripts registrados e acesso ao storage) e devolve o erro.
 * @param {{id: number, url: string}} tab aba HTTP(S) monitorada
 * @param {(error: Error|null) => void} callback
 */
export function startEndpointMapping(tab, callback) {
  start(tab).then((error) => {
    if (!error) {
      callback(null);
      return;
    }
    stop().then(() => callback(error));
  });
}

/** Para a captura e apaga tudo: sessão, requisições e edições de cURL. */
export function clearEndpointMapping(callback) {
  stop().then(async () => {
    const { result } = await call(sessionArea(), "get", null);
    const keys = Object.keys(result || {}).filter(isMappingKey);
    const { error } = keys.length ? await call(sessionArea(), "remove", keys) : { error: null };
    callback(error || null);
  });
}

/** Remove requisições capturadas pelos ids (ex.: um endpoint que o usuário tirou da lista). */
export function removeEndpointRequests(ids, callback) {
  const keys = (ids || []).map((id) => `${ENDPOINT_REQUEST_PREFIX}${id}`);
  if (!keys.length) {
    callback(null);
    return;
  }
  call(sessionArea(), "remove", keys).then(({ error }) => callback(error || null));
}

/**
 * Remove um endpoint da lista: as requisições do grupo (ids) e a edição de cURL dele.
 * @param {string[]} ids
 * @param {string} groupKey chave do grupo (group.key)
 */
export function removeEndpointGroup(ids, groupKey, callback) {
  const keys = [...(ids || []).map((id) => `${ENDPOINT_REQUEST_PREFIX}${id}`), `${ENDPOINT_EDIT_PREFIX}${groupKey}`];
  call(sessionArea(), "remove", keys).then(({ error }) => callback(error || null));
}

/**
 * Grava a edição do cURL de um grupo, como a captura: só no storage.session (em memória),
 * já com as credenciais mascaradas.
 * @param {string} groupKey
 * @param {{request: object, editedAt: number}} edit
 */
export function saveEndpointEdit(groupKey, edit, callback) {
  call(sessionArea(), "set", { [`${ENDPOINT_EDIT_PREFIX}${groupKey}`]: edit }).then(({ error }) => callback(error || null));
}

/** Apaga a edição do cURL de um grupo (volta à requisição capturada). */
export function removeEndpointEdit(groupKey, callback) {
  call(sessionArea(), "remove", [`${ENDPOINT_EDIT_PREFIX}${groupKey}`]).then(({ error }) => callback(error || null));
}

/** Confere se a aba ainda existe (para avisar quando a aba mapeada foi fechada). */
export function checkTabExists(tabId, callback) {
  if (!chrome.tabs || typeof chrome.tabs.get !== "function" || !Number.isInteger(tabId)) {
    callback(false);
    return;
  }
  call(chrome.tabs, "get", tabId).then(({ error, result }) => callback(!error && Boolean(result)));
}
