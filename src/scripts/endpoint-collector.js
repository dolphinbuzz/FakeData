// Mapeamento de endpoints — coletor no content script (mundo isolado; script clássico).
//
// Recebe por window.postMessage o que endpoint-recorder.js (mundo MAIN) capturou, valida e
// mascara as credenciais com domain/endpoint-capture.js (carregado por import() dinâmico, por
// isso está em web_accessible_resources) e grava cada requisição numa chave própria de
// chrome.storage.session. Só grava enquanto o mapeamento estiver ativo para a origem desta
// página; ao finalizar, a extensão volta o storage.session a TRUSTED_CONTEXTS e qualquer
// gravação tardia daqui passa a falhar.
(() => {
  "use strict";

  if (window.__fakedataEndpointCollector) return;
  window.__fakedataEndpointCollector = true;

  // Mesmo identificador usado pelo gravador (endpoint-recorder.js).
  const SOURCE = "fakedata-endpoint-recorder";
  let captureModule = null;
  let stored = 0;
  // Fila: processa uma mensagem por vez para manter a ordem e o limite por página.
  let queue = Promise.resolve();

  function loadCaptureModule() {
    if (!captureModule) captureModule = import(chrome.runtime.getURL("src/scripts/domain/endpoint-capture.js"));
    return captureModule;
  }

  function readSession(keys) {
    return new Promise((resolve) => {
      chrome.storage.session.get(keys, (result) => {
        resolve(chrome.runtime.lastError ? null : result || {});
      });
    });
  }

  function writeEntry(items) {
    return new Promise((resolve) => {
      chrome.storage.session.set(items, () => {
        // Cota cheia ou acesso revogado: a requisição é descartada sem afetar a página.
        resolve(!chrome.runtime.lastError);
      });
    });
  }

  async function handle(rawRequest) {
    const capture = await loadCaptureModule();
    if (stored >= capture.MAX_REQUESTS_PER_PAGE) return;
    const record = capture.sanitizeCapturedRequest(rawRequest);
    if (!record) return;
    const items = await readSession([capture.ENDPOINT_SESSION_KEY, capture.ENDPOINT_COUNT_KEY]);
    const session = items && items[capture.ENDPOINT_SESSION_KEY];
    if (!session || session.active !== true || session.origin !== window.location.origin) return;
    // Teto da sessão inteira (todas as páginas); a extensão avisa quando chega nele.
    const total = Number(items[capture.ENDPOINT_COUNT_KEY]) || 0;
    if (total >= capture.MAX_TOTAL_REQUESTS) return;
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    stored += 1;
    await writeEntry({
      [`${capture.ENDPOINT_REQUEST_PREFIX}${id}`]: { ...record, id, capturedAt: Date.now() },
      [capture.ENDPOINT_COUNT_KEY]: total + 1
    });
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || typeof data !== "object" || data.source !== SOURCE) return;
    queue = queue.then(() => handle(data.request)).catch(() => {
      // Contexto da extensão invalidado (atualização/recarga): ignora sem quebrar a página.
    });
  });
})();
