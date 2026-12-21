// Subaba Endpoints: liga/desliga o mapeamento de endpoints da página monitorada, lista o que
// foi capturado (agrupado e sem duplicatas), mostra cada requisição ao expandir, permite
// editar o cURL antes de exportar e exporta para Postman ou Bruno, sempre com o ambiente
// pronto para importar. Depois de exportar, tudo (captura e edições) é apagado da extensão.
import { escapeHtml } from "../domain/html-utils.js";
import { buildCurl, filterRequests, groupRequests } from "../domain/endpoint-capture.js";
import { applyEndpointEdits, buildEditedRequest, ENDPOINT_EDIT_PREFIX } from "../domain/endpoint-edit.js";
import { buildBrunoFiles, buildPostmanFiles, createZip } from "../domain/endpoint-export.js";
import { ENDPOINT_COUNT_KEY, ENDPOINT_REQUEST_PREFIX, ENDPOINT_SESSION_KEY, MAX_TOTAL_REQUESTS } from "../domain/endpoint-capture.js";
import {
  checkTabExists,
  clearEndpointMapping,
  isEndpointMappingSupported,
  readEndpointMapping,
  removeEndpointEdit,
  removeEndpointGroup,
  saveEndpointEdit,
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

function prettyBody(request) {
  if (request.formData) {
    return request.formData.map((field) => `${field.key}=${field.type === "file" ? `@${field.value}` : field.value}`).join("\n");
  }
  if (!request.body) return "";
  if (request.bodyMode === "json") {
    try {
      return JSON.stringify(JSON.parse(request.body), null, 2);
    } catch (_error) {
      return request.body;
    }
  }
  return request.body;
}

function maskedNotice(masked, removeMode) {
  if (!masked.length) return "Edição salva. Ela vale para Copiar cURL e para as exportações.";
  const list = masked.map((item) => `${item.name} → {{${item.variable}}}`).join(", ");
  const destination = removeMode
    ? "No modo Remover da collection, essas credenciais saem da exportação."
    : "O valor digitado não vai para o arquivo exportado: preencha a variável no ambiente depois de importar.";
  return `Edição salva. Valores que parecem credenciais viraram variáveis (${list}). ${destination}`;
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
  // groups: agrupados como capturados; displayed: com as edições de cURL aplicadas (é o que a
  // lista mostra, o Copiar cURL copia e as exportações usam). Os dois têm a mesma ordem e chave.
  let groups = [];
  let displayed = [];
  let edits = {};
  // Estado da tela por chave do grupo (sobrevive às novas renderizações durante a captura).
  // Vários itens podem ficar abertos ao mesmo tempo.
  const expanded = new Set();
  const drafts = new Map();
  const errors = new Map();
  const notices = new Map();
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

  function detailHtml(group, index, label) {
    const request = group.sample;
    const body = prettyBody(request);
    const curl = drafts.has(group.key) ? drafts.get(group.key) : buildCurl(request, "mask");
    const error = errors.get(group.key) || "";
    const notice = notices.get(group.key) || "";
    const headers = request.headers.length
      ? `<ul class="endpoint-detail-headers" qa-selector="endpoints-item-list-headers">${request.headers.map(([name, value]) => `<li><code>${escapeHtml(name)}: ${escapeHtml(value)}</code></li>`).join("")}</ul>`
      : '<span class="endpoint-detail-empty">Nenhum</span>';
    return `<div class="endpoint-detail" id="endpoint-detail-${index}" qa-selector="endpoints-item-panel-detail" role="region" aria-label="Requisição ${escapeHtml(label)}"${expanded.has(group.key) ? "" : " hidden"}>
      <dl class="endpoint-detail-fields">
        <div><dt>Método</dt><dd><code qa-selector="endpoints-item-text-method">${escapeHtml(request.method)}</code></dd></div>
        <div><dt>URL</dt><dd><code qa-selector="endpoints-item-text-url">${escapeHtml(request.url)}</code></dd></div>
        <div><dt>Headers</dt><dd>${headers}</dd></div>
        <div><dt>Corpo</dt><dd>${body ? `<pre class="endpoint-detail-body" qa-selector="endpoints-item-text-body">${escapeHtml(body)}</pre>` : '<span class="endpoint-detail-empty">Sem corpo</span>'}</dd></div>
      </dl>
      <label class="options-label" for="endpoint-curl-${index}">cURL</label>
      <textarea id="endpoint-curl-${index}" class="endpoint-curl-input" qa-selector="endpoints-item-input-curl" rows="7" spellcheck="false" autocomplete="off" aria-describedby="endpoint-curl-hint-${index}" aria-invalid="${error ? "true" : "false"}" data-endpoint-curl-input>${escapeHtml(curl)}</textarea>
      <p class="endpoint-detail-hint" id="endpoint-curl-hint-${index}">Edite e salve: a versão editada vale para Copiar cURL e para Exportar Postman e Bruno. Credenciais digitadas viram {{variáveis}}, como na captura.</p>
      <p class="endpoint-curl-error" qa-selector="endpoints-item-text-error" role="alert"${error ? "" : " hidden"}>${escapeHtml(error)}</p>
      <p class="endpoint-curl-notice" qa-selector="endpoints-item-text-notice" role="status"${notice ? "" : " hidden"}>${escapeHtml(notice)}</p>
      <div class="endpoint-detail-actions">
        <button class="copy-all-button" qa-selector="endpoints-item-button-restore" type="button" data-endpoint-action="restore"${group.edited ? "" : " disabled"}>Restaurar capturado</button>
        <button class="copy-all-button" qa-selector="endpoints-item-button-save" type="button" data-endpoint-action="save">Salvar</button>
      </div>
    </div>`;
  }

  // Guarda o elemento focado na lista (e a seleção do texto) para devolver o foco depois de
  // renderizar de novo: a captura continua chegando enquanto o usuário edita.
  // Controles de um item: botões pelo data-endpoint-action, o textarea por "input".
  function controlName(element) {
    if (element.hasAttribute("data-endpoint-curl-input")) return "input";
    return element.dataset.endpointAction || "";
  }

  function findItemControl(key, name) {
    const item = [...list.querySelectorAll("[data-endpoint-key]")].find((element) => element.dataset.endpointKey === key);
    if (!item) return null;
    return item.querySelector(name === "input" ? "[data-endpoint-curl-input]" : `[data-endpoint-action="${name}"]`);
  }

  function captureFocus() {
    const active = document.activeElement;
    if (!list || !active || !list.contains(active)) return null;
    const item = active.closest("[data-endpoint-key]");
    const name = controlName(active);
    if (!item || !name) return null;
    return {
      key: item.dataset.endpointKey,
      name,
      selectionStart: active.selectionStart,
      selectionEnd: active.selectionEnd,
      scrollTop: active.scrollTop
    };
  }

  function restoreFocus(state) {
    if (!state) return;
    const target = findItemControl(state.key, state.name);
    if (!target || target.disabled || target.closest("[hidden]")) return;
    target.focus();
    if (typeof state.selectionStart === "number" && typeof target.setSelectionRange === "function") {
      target.setSelectionRange(state.selectionStart, state.selectionEnd);
      target.scrollTop = state.scrollTop;
    }
  }

  function renderList() {
    if (!list) return;
    const focus = captureFocus();
    if (!displayed.length) {
      list.innerHTML = requests.length
        ? '<p class="endpoint-empty" qa-selector="endpoints-text-empty">Nenhuma requisição passa nos filtros atuais.</p>'
        : "";
      return;
    }
    const hosts = new Map();
    displayed.forEach((group, index) => {
      if (!hosts.has(group.host)) hosts.set(group.host, []);
      hosts.get(group.host).push({ group, index });
    });
    list.innerHTML = [...hosts.entries()].map(([host, items]) => `
      <section class="endpoint-host" qa-selector="endpoints-group-host">
        <h3 class="endpoint-host-title">${escapeHtml(host)}</h3>
        <ul class="endpoint-items">
          ${items.map(({ group, index }) => {
            const label = `${group.method} ${group.pathTemplate}`;
            const open = expanded.has(group.key);
            return `<li class="endpoint-item${open ? " is-open" : ""}" qa-selector="endpoints-item-row" data-endpoint-key="${escapeHtml(group.key)}">
              <div class="endpoint-item-head">
                <button class="endpoint-item-toggle" qa-selector="endpoints-item-button-expand" type="button" data-endpoint-action="toggle" aria-expanded="${open}" aria-controls="endpoint-detail-${index}">
                  <svg class="endpoint-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>
                  <span class="endpoint-method" data-method="${escapeHtml(group.method)}">${escapeHtml(group.method)}</span>
                  <code class="endpoint-path" title="${escapeHtml(group.sample.url)}">${escapeHtml(group.pathTemplate)}</code>
                  ${group.edited ? '<span class="endpoint-edited" qa-selector="endpoints-item-chip-edited" title="cURL editado: Copiar cURL e as exportações usam esta versão">editado</span>' : ""}
                  ${group.sample.bodyTruncated ? '<span class="endpoint-flag" title="O corpo passou do limite de captura e foi cortado">corpo cortado</span>' : ""}
                  ${group.count > 1 ? `<span class="endpoint-repeat" title="Capturada ${group.count} vezes">×${group.count}</span>` : ""}
                </button>
                <span class="endpoint-item-actions">
                  <button class="endpoint-item-button" qa-selector="endpoints-item-button-curl" type="button" data-endpoint-action="curl" aria-label="Copiar cURL de ${escapeHtml(label)}">cURL</button>
                  <button class="endpoint-item-button danger-item" qa-selector="endpoints-item-button-remove" type="button" data-endpoint-action="remove" aria-label="Remover ${escapeHtml(label)}" title="Remover da collection">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>
                  </button>
                </span>
              </div>
              ${detailHtml(group, index, label)}
            </li>`;
          }).join("")}
        </ul>
      </section>`).join("");
    restoreFocus(focus);
  }

  function render() {
    groups = groupRequests(filterRequests(requests, filterOptions()));
    displayed = applyEndpointEdits(groups, edits);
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
    const canExport = displayed.length > 0 && !busy;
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
      edits = data.edits || {};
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
      edits = data.edits || {};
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

  function forgetItemState() {
    expanded.clear();
    drafts.clear();
    errors.clear();
    notices.clear();
  }

  function discard(message = "Captura descartada. Nada ficou guardado na extensão.") {
    forgetItemState();
    setBusy(true);
    clearEndpointMapping((error) => {
      busy = false;
      notice = error ? `Não foi possível apagar a captura: ${error.message}` : message;
      refresh();
    });
  }

  function exportOptions() {
    const origin = session && session.origin ? session.origin : displayed[0].origin;
    const host = new URL(origin).host;
    return {
      name: `FakeData - ${host}`,
      baseOrigin: origin,
      credentialMode: credentialMode(),
      fileBase: `fakedata-endpoints-${host.replace(/[^\w.-]+/g, "-")}-${today()}`
    };
  }

  function exportCollection(format) {
    if (!displayed.length) return;
    const options = exportOptions();
    // Um download só por formato (ZIP): o navegador não pede permissão para baixar vários
    // arquivos e collection e ambiente chegam juntos. As edições de cURL já estão em displayed.
    if (format === "postman") {
      downloadFile(createZip(buildPostmanFiles(displayed, options)), `${options.fileBase}-postman.zip`, "application/zip");
    } else {
      downloadFile(createZip(buildBrunoFiles(displayed, options)), `${options.fileBase}-bruno.zip`, "application/zip");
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
  function toggleItem(key) {
    if (expanded.has(key)) expanded.delete(key);
    else expanded.add(key);
    renderList();
  }

  function focusItemControl(key, name) {
    const target = findItemControl(key, name);
    if (target) target.focus();
  }

  function saveEdit(key, textarea) {
    const captured = groups.find((group) => group.key === key);
    if (!captured || !textarea) return;
    const text = textarea.value;
    const result = buildEditedRequest(text, captured.sample);
    if (!result.ok) {
      drafts.set(key, text);
      errors.set(key, `Não foi salvo: ${result.error}`);
      notices.delete(key);
      renderList();
      focusItemControl(key, "input");
      return;
    }
    const unchanged = buildCurl({ ...captured.sample, ...result.request }) === buildCurl(captured.sample);
    const done = (error) => {
      drafts.delete(key);
      errors.delete(key);
      if (error) errors.set(key, `Não foi possível salvar a edição: ${error.message}`);
      else notices.set(key, unchanged ? "Sem diferença da requisição capturada: nada a salvar." : maskedNotice(result.masked, credentialMode() === "remove"));
      refresh();
    };
    // Igual à captura: não marca como editado (e apaga uma edição anterior, se houver).
    if (unchanged) removeEndpointEdit(key, done);
    else saveEndpointEdit(key, { request: result.request, editedAt: Date.now() }, done);
  }

  function restoreEdit(key) {
    removeEndpointEdit(key, (error) => {
      drafts.delete(key);
      errors.delete(key);
      if (error) errors.set(key, `Não foi possível restaurar: ${error.message}`);
      else notices.set(key, "Voltou à requisição capturada.");
      refresh(() => focusItemControl(key, "input"));
    });
  }

  if (list) {
    list.addEventListener("click", (event) => {
      const button = event.target instanceof Element ? event.target.closest("button[data-endpoint-action]") : null;
      const item = button ? button.closest("[data-endpoint-key]") : null;
      if (!button || !item) return;
      const key = item.dataset.endpointKey;
      const group = displayed.find((candidate) => candidate.key === key);
      if (!group) return;
      const action = button.dataset.endpointAction;
      if (action === "toggle") {
        toggleItem(key);
      } else if (action === "curl") {
        copyText(buildCurl(group.sample, credentialMode()), button);
      } else if (action === "remove") {
        expanded.delete(key);
        drafts.delete(key);
        errors.delete(key);
        notices.delete(key);
        removeEndpointGroup(group.ids, key, () => refresh());
      } else if (action === "save") {
        saveEdit(key, item.querySelector("[data-endpoint-curl-input]"));
      } else if (action === "restore") {
        restoreEdit(key);
      }
    });
    // Rascunho do cURL: sobrevive às novas renderizações enquanto a captura continua.
    list.addEventListener("input", (event) => {
      const textarea = event.target instanceof Element ? event.target.closest("[data-endpoint-curl-input]") : null;
      const item = textarea ? textarea.closest("[data-endpoint-key]") : null;
      if (item) drafts.set(item.dataset.endpointKey, textarea.value);
    });
  }

  if (supported && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "session") return;
      if (Object.keys(changes || {}).some((key) => key === ENDPOINT_SESSION_KEY || key === ENDPOINT_COUNT_KEY || key.startsWith(ENDPOINT_REQUEST_PREFIX) || key.startsWith(ENDPOINT_EDIT_PREFIX))) {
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
