// Mapeamento automático: iniciar, pausar/retomar e finalizar pela extensão (ADR 016).
// A captura roda no content script; aqui ficam a sessão (chrome.storage.local), o
// registro do content script para as próximas páginas da origem e a barra de estado.
import { ACTIONS } from "../messages.js";
import {
  AUTO_MAP_SCRIPT_ID,
  AUTO_MAP_SESSION_KEY,
  autoMapMatchPattern,
  countAutoMapResults,
  siteKeyFor
} from "../domain/auto-map.js";

const MAPPINGS_STORAGE_KEY = "fakedata-field-mappings";

function hostOf(origin) {
  try {
    return new URL(origin).host;
  } catch {
    return origin || "";
  }
}

function plural(count, singular, pluralForm) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function initAutoMapControls({ refs, getSelectedTab, sendToPage, refreshSavedProfiles }) {
  const { startButton, bar, text, pauseButton, finishButton, status } = refs;
  let session = null;

  function setStatus(message) {
    if (status) status.textContent = message;
  }

  function isActive() {
    return Boolean(session && session.active);
  }

  function render() {
    const active = isActive();
    const paused = active && Boolean(session.paused);
    if (bar) {
      bar.hidden = !active;
      bar.classList.toggle("is-paused", paused);
    }
    if (startButton) startButton.disabled = active;
    if (!active) return;
    const host = hostOf(session.origin);
    if (text) {
      text.textContent = paused
        ? `Mapeamento automático pausado em ${host}`
        : `Mapeando ${host} automaticamente`;
      text.title = text.textContent;
    }
    if (pauseButton) {
      pauseButton.textContent = paused ? "Retomar" : "Pausar";
      pauseButton.setAttribute("aria-pressed", String(paused));
    }
  }

  function readSession(callback) {
    chrome.storage.local.get({ [AUTO_MAP_SESSION_KEY]: null }, (result) => {
      const error = chrome.runtime.lastError;
      callback(error || !result ? null : result[AUTO_MAP_SESSION_KEY]);
    });
  }

  function writeSession(next, callback = () => {}) {
    session = next;
    render();
    chrome.storage.local.set({ [AUTO_MAP_SESSION_KEY]: next }, () => callback(chrome.runtime.lastError || null));
  }

  function hasRegistrationApi() {
    return Boolean(chrome.scripting && typeof chrome.scripting.registerContentScripts === "function" &&
      typeof chrome.scripting.unregisterContentScripts === "function");
  }

  // Remove o registro (se existir). O erro de "id inexistente" é esperado e ignorado.
  function unregisterScript(callback = () => {}) {
    if (!hasRegistrationApi()) {
      callback();
      return;
    }
    chrome.scripting.unregisterContentScripts({ ids: [AUTO_MAP_SCRIPT_ID] }, () => {
      // Ler lastError evita o aviso "Unchecked runtime.lastError".
      const _missingScript = chrome.runtime.lastError;
      callback();
    });
  }

  // Content script registrado para as páginas da origem: a cada navegação ele é
  // injetado de novo, lê a sessão e continua a captura, mesmo com o popup fechado.
  function registerScript(origin, callback) {
    const pattern = autoMapMatchPattern(origin);
    if (!hasRegistrationApi() || !pattern) {
      callback(new Error("Registro de content script indisponível."));
      return;
    }
    unregisterScript(() => {
      chrome.scripting.registerContentScripts([{
        id: AUTO_MAP_SCRIPT_ID,
        matches: [pattern],
        js: ["src/scripts/content.js"],
        runAt: "document_idle",
        allFrames: false,
        persistAcrossSessions: false
      }], () => callback(chrome.runtime.lastError || null));
    });
  }

  function start() {
    getSelectedTab((tab) => {
      const url = tab && tab.url ? tab.url : "";
      if (!tab || !tab.id || !/^https?:/i.test(url)) {
        setStatus("Abra uma página HTTP(S) para mapear automaticamente.");
        return;
      }
      const origin = new URL(url).origin;
      const next = { active: true, paused: false, origin, startedAt: Date.now() };
      writeSession(next, (error) => {
        if (error) {
          setStatus("Não foi possível iniciar o mapeamento automático.");
          return;
        }
        registerScript(origin, (registerError) => {
          sendToPage({ action: ACTIONS.AUTO_MAP_SYNC }, (response, sendError) => {
            if (sendError || !response) {
              setStatus("Mapeamento automático iniciado, mas a página não respondeu. Recarregue a página.");
            } else if (registerError) {
              setStatus("Mapeamento automático ativo só nesta página: ao navegar, abra o FakeData de novo.");
            } else {
              setStatus(`Mapeamento automático ativo em ${hostOf(origin)}. Navegue normalmente: cada tela é salva sem os valores digitados.`);
            }
          });
        });
      });
    });
  }

  function togglePause() {
    if (!isActive()) return;
    writeSession({ ...session, paused: !session.paused });
  }

  // Fim da sessão (pela extensão ou pelo indicador da página): tira o registro e resume.
  function finalize(finished) {
    unregisterScript(() => {
      const siteKey = siteKeyFor(finished.origin);
      chrome.storage.local.get({ [MAPPINGS_STORAGE_KEY]: {} }, (result) => {
        const stored = (!chrome.runtime.lastError && result && result[MAPPINGS_STORAGE_KEY]) || {};
        const pages = stored[siteKey] && Array.isArray(stored[siteKey].pages) ? stored[siteKey].pages : [];
        const { states, routes } = countAutoMapResults(pages, Number(finished.startedAt) || 0);
        setStatus(states
          ? `Mapeamento automático finalizado: ${plural(states, "estado", "estados")} em ${plural(routes, "caminho", "caminhos")}. Eles aparecem em Mapeamento e em Editar seletores.`
          : "Mapeamento automático finalizado: nenhuma tela foi salva.");
        refreshSavedProfiles();
      });
    });
  }

  function finish() {
    if (!isActive()) return;
    const finished = session;
    writeSession({ ...session, active: false, paused: false, finishedAt: Date.now() }, () => finalize(finished));
  }

  function onStorageChanged(changes, areaName) {
    if (areaName !== "local" || !changes) return;
    if (changes[AUTO_MAP_SESSION_KEY]) {
      const wasActive = isActive();
      const previous = session;
      session = changes[AUTO_MAP_SESSION_KEY].newValue || null;
      render();
      if (wasActive && !isActive()) finalize(previous);
    }
    if (changes[MAPPINGS_STORAGE_KEY] && isActive()) refreshSavedProfiles();
  }

  function load() {
    readSession((stored) => {
      session = stored;
      render();
      // Registros não sobrevivem ao reinício do navegador (persistAcrossSessions: false):
      // com a sessão ativa, refaz; sem ela, tira um registro que tenha sobrado.
      if (isActive()) registerScript(session.origin, () => {});
      else unregisterScript();
    });
  }

  if (startButton) startButton.addEventListener("click", start);
  // Balão explicativo do botão: aparece no hover e no foco (CSS) e o Esc o esconde até o
  // ponteiro ou o foco saírem do botão (WCAG 1.4.13, conteúdo dispensável).
  const tooltipAnchor = startButton ? startButton.closest(".tooltip-anchor") : null;
  if (tooltipAnchor) {
    const restoreTooltip = () => tooltipAnchor.classList.remove("is-tooltip-dismissed");
    startButton.addEventListener("keydown", (event) => {
      if (event.key === "Escape") tooltipAnchor.classList.add("is-tooltip-dismissed");
    });
    startButton.addEventListener("blur", restoreTooltip);
    tooltipAnchor.addEventListener("mouseleave", restoreTooltip);
  }
  if (pauseButton) pauseButton.addEventListener("click", togglePause);
  if (finishButton) finishButton.addEventListener("click", finish);
  if (chrome.storage && chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === "function") {
    chrome.storage.onChanged.addListener(onStorageChanged);
  }

  return { load };
}
