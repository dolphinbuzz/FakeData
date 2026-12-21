// Subaba Endpoints: liga/desliga o mapeamento de endpoints da página monitorada, lista o que
// foi capturado (agrupado e sem duplicatas) e exporta para Postman ou Bruno, sempre com o
// ambiente pronto para importar. Depois de exportar, tudo é apagado da extensão.
import { escapeHtml } from "../domain/html-utils.js";
import { buildCurl, filterRequests, groupRequests } from "../domain/endpoint-capture.js";
import { buildBrunoFiles, buildPostmanFiles, createZip } from "../domain/endpoint-export.js";
import { ENDPOINT_COUNT_KEY, ENDPOINT_REQUEST_PREFIX, ENDPOINT_SESSION_KEY, MAX_TOTAL_REQUESTS } from "../domain/endpoint-capture.js";
import {
  checkTabExists,
  clearEndpointMapping,
  isEndpointMappingSupported,
  readEndpointMapping,
  removeEndpointRequests,
  startEndpointMapping,
  stopEndpointMapping
} from "../services/endpoint-mapping-service.js";

const REFRESH_DELAY_MS = 150;

function plural(count, singular, pluralForm) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

export function initEndpointMappingPanel({ refs, getSelectedTab, downloadFile, copyText }) {
  const {
    toggleButton,
    status,
    count,
    list,
    discardButton,
    exportPostmanButton,
    exportBrunoButton,
    ignoreStatic,
    ignoreAnalytics,
    sameOrigin,
    credentialInputs
  } = refs;

  let session = null;
  let requests = [];
  let total = 0;
  let groups = [];
  let busy = false;
  let refreshTimer = null;
  // Mensagem de uma ação (ex.: exportou); some na próxima mudança de estado.
  let notice = "";
  const supported = isEndpointMappingSupported();

  function credentialMode() {
    const checked = (credentialInputs || []).find((input) => input.checked);
    return checked && checked.value === "remove" ? "remove" : "mask";
  }

  function filterOptions() {
    return {
      ignoreStatic: !ignoreStatic || ignoreStatic.checked,
      ignoreAnalytics: !ignoreAnalytics || ignoreAnalytics.checked,
      sameOriginOnly: Boolean(sameOrigin && sameOrigin.checked),
      origin: session ? session.origin : ""
    };
  }

  function statusText() {
    if (!supported) return "Este navegador não permite o mapeamento de endpoints (é preciso o Chrome ou o Edge 102 ou mais novo).";
    if (notice) return notice;
    const limitReached = total >= MAX_TOTAL_REQUESTS
      ? ` Limite de ${MAX_TOTAL_REQUESTS} requisições atingido: as novas chamadas não são mais anotadas.`
      : "";
    if (session && session.active) {
      return `Capturando as requisições de ${session.origin}. Navegue na página e clique em Finalizar quando terminar.${limitReached}`;
    }
    if (session && session.tabClosed && requests.length) {
      return "A aba do mapeamento foi fechada e a captura parou. Exporte ou descarte o que foi capturado; ao fechar o navegador, tudo é apagado.";
    }
    if (requests.length) return "Mapeamento finalizado. Exporte a collection ou descarte a captura.";
    return "Clique em Iniciar mapeamento e navegue na página. A extensão anota as requisições XHR/fetch da página monitorada.";
  }

  function renderList() {
    if (!list) return;
    if (!groups.length) {
      list.innerHTML = requests.length
        ? '<p class="endpoint-empty" qa-selector="endpoints-text-empty">Nenhuma requisição passa nos filtros atuais.</p>'
        : "";
      return;
    }
    const hosts = new Map();
    groups.forEach((group, index) => {
      if (!hosts.has(group.host)) hosts.set(group.host, []);
      hosts.get(group.host).push({ group, index });
    });
    list.innerHTML = [...hosts.entries()].map(([host, items]) => `
      <section class="endpoint-host" qa-selector="endpoints-group-host">
        <h3 class="endpoint-host-title">${escapeHtml(host)}</h3>
        <ul class="endpoint-items">
          ${items.map(({ group, index }) => {
            const label = `${group.method} ${group.pathTemplate}`;
            return `<li class="endpoint-item" qa-selector="endpoints-item-row">
              <span class="endpoint-method" data-method="${escapeHtml(group.method)}">${escapeHtml(group.method)}</span>
              <code class="endpoint-path" title="${escapeHtml(group.sample.url)}">${escapeHtml(group.pathTemplate)}</code>
              ${group.sample.bodyTruncated ? '<span class="endpoint-flag" title="O corpo passou do limite de captura e foi cortado">corpo cortado</span>' : ""}
              ${group.count > 1 ? `<span class="endpoint-repeat" title="Capturada ${group.count} vezes">×${group.count}</span>` : ""}
              <span class="endpoint-item-actions">
                <button class="endpoint-item-button" qa-selector="endpoints-item-button-curl" type="button" data-endpoint-curl="${index}" aria-label="Copiar cURL de ${escapeHtml(label)}">cURL</button>
                <button class="endpoint-item-button danger-item" qa-selector="endpoints-item-button-remove" type="button" data-endpoint-remove="${index}" aria-label="Remover ${escapeHtml(label)}" title="Remover da collection">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>
                </button>
              </span>
            </li>`;
          }).join("")}
        </ul>
      </section>`).join("");
  }

  function render() {
    groups = groupRequests(filterRequests(requests, filterOptions()));
    const active = Boolean(session && session.active);
    if (toggleButton) {
      toggleButton.disabled = !supported || busy;
      toggleButton.setAttribute("aria-pressed", String(active));
      toggleButton.classList.toggle("is-recording", active);
      const label = toggleButton.querySelector("span");
      if (label) label.textContent = active ? "Finalizar" : "Iniciar mapeamento";
    }
    if (count) {
      count.textContent = requests.length
        ? `${plural(groups.length, "endpoint", "endpoints")} · ${plural(requests.length, "requisição", "requisições")}`
        : "Nenhuma requisição";
    }
    if (status) status.textContent = statusText();
    const canExport = groups.length > 0 && !busy;
    if (exportPostmanButton) exportPostmanButton.disabled = !canExport;
    if (exportBrunoButton) exportBrunoButton.disabled = !canExport;
    if (discardButton) discardButton.disabled = busy || (!requests.length && !session);
    renderList();
  }

  // Se a aba do mapeamento foi fechada com a extensão fechada, para a captura e avisa.
  function verifyMappedTab(done) {
    if (!session || !session.active) {
      done();
      return;
    }
    checkTabExists(session.tabId, (exists) => {
      if (exists) {
        done();
        return;
      }
      stopEndpointMapping({ tabClosed: true }, () => refresh(done));
    });
  }

  function refresh(done = () => {}) {
    if (!supported) {
      render();
      done();
      return;
    }
    readEndpointMapping((data) => {
      session = data.session;
      requests = data.requests;
      total = data.total || 0;
      render();
      done();
    });
  }

  function load(done = () => {}) {
    if (!supported) {
      render();
      done();
      return;
    }
    readEndpointMapping((data) => {
      session = data.session;
      requests = data.requests;
      total = data.total || 0;
      verifyMappedTab(() => {
        render();
        done();
      });
    });
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => refresh(), REFRESH_DELAY_MS);
  }

  function setBusy(value) {
    busy = value;
    render();
  }

  function start() {
    getSelectedTab((tab) => {
      if (!tab || !Number.isInteger(tab.id) || !/^https?:/i.test(tab.url || "")) {
        notice = "Abra uma página HTTP(S) e escolha-a em Página para mapear os endpoints.";
        render();
        return;
      }
      notice = "";
      setBusy(true);
      startEndpointMapping(tab, (error) => {
        busy = false;
        if (error) notice = `Não foi possível iniciar o mapeamento nesta página: ${error.message}`;
        refresh();
      });
    });
  }

  function stop() {
    notice = "";
    setBusy(true);
    stopEndpointMapping({}, () => {
      busy = false;
      refresh();
    });
  }

  function discard(message = "Captura descartada. Nada ficou guardado na extensão.") {
    setBusy(true);
    clearEndpointMapping((error) => {
      busy = false;
      notice = error ? `Não foi possível apagar a captura: ${error.message}` : message;
      refresh();
    });
  }

  function exportOptions() {
    const origin = session && session.origin ? session.origin : groups[0].origin;
    const host = new URL(origin).host;
    return {
      name: `FakeData - ${host}`,
      baseOrigin: origin,
      credentialMode: credentialMode(),
      fileBase: `fakedata-endpoints-${host.replace(/[^\w.-]+/g, "-")}-${today()}`
    };
  }

  function exportCollection(format) {
    if (!groups.length) return;
    const options = exportOptions();
    // Um download só por formato (ZIP): o navegador não pede permissão para baixar vários
    // arquivos e collection e ambiente chegam juntos.
    if (format === "postman") {
      downloadFile(createZip(buildPostmanFiles(groups, options)), `${options.fileBase}-postman.zip`, "application/zip");
    } else {
      downloadFile(createZip(buildBrunoFiles(groups, options)), `${options.fileBase}-bruno.zip`, "application/zip");
    }
    // Por segurança o mapeamento não fica salvo depois da exportação.
    discard(format === "postman"
      ? "Collection e ambiente do Postman exportados (descompacte e importe os dois arquivos juntos). A captura foi apagada da extensão."
      : "Collection e ambiente do Bruno exportados (descompacte e use Open Collection). A captura foi apagada da extensão.");
  }

  if (toggleButton) toggleButton.addEventListener("click", () => (session && session.active ? stop() : start()));
  if (discardButton) discardButton.addEventListener("click", () => discard());
  if (exportPostmanButton) exportPostmanButton.addEventListener("click", () => exportCollection("postman"));
  if (exportBrunoButton) exportBrunoButton.addEventListener("click", () => exportCollection("bruno"));
  [ignoreStatic, ignoreAnalytics, sameOrigin, ...(credentialInputs || [])].forEach((input) => {
    if (input) input.addEventListener("change", () => render());
  });
  if (list) {
    list.addEventListener("click", (event) => {
      const button = event.target instanceof Element ? event.target.closest("button") : null;
      if (!button) return;
      const curlIndex = button.dataset.endpointCurl;
      const removeIndex = button.dataset.endpointRemove;
      if (curlIndex !== undefined && groups[Number(curlIndex)]) {
        copyText(buildCurl(groups[Number(curlIndex)].sample, credentialMode()), button);
      } else if (removeIndex !== undefined && groups[Number(removeIndex)]) {
        removeEndpointRequests(groups[Number(removeIndex)].ids, () => refresh());
      }
    });
  }

  if (supported && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "session") return;
      if (Object.keys(changes || {}).some((key) => key === ENDPOINT_SESSION_KEY || key === ENDPOINT_COUNT_KEY || key.startsWith(ENDPOINT_REQUEST_PREFIX))) {
        scheduleRefresh();
      }
    });
  }
  // Chamado pelo ouvinte de chrome.tabs.onRemoved do app.js: a aba mapeada foi fechada.
  function handleTabRemoved(tabId) {
    if (!session || !session.active || session.tabId !== tabId) return;
    stopEndpointMapping({ tabClosed: true }, () => refresh());
  }

  return { load, refresh, handleTabRemoved };
}
