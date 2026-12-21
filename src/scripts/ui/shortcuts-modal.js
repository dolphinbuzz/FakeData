// Modal "Atalhos de teclado": lista as ações do mapeamento, permite trocar o atalho de cada
// uma (clica no atalho e pressiona a nova combinação) e grava em chrome.storage.local.
// Também mantém os textos que mostram atalhos (dicas, aria-label, <kbd>) em dia.
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_ACTIONS,
  mergeWithDefaults,
  serializeShortcuts,
  shortcutFromEvent,
  validateShortcut
} from "../domain/keyboard-shortcuts.js";
import { qaSelector } from "../domain/qa-selector.js";

export const SHORTCUTS_STORAGE_KEY = "fakedata-shortcuts";
const CAPTURE_TEXT = "Pressione as teclas…";
const FOCUSABLE = "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

// Atualiza os textos marcados com data-shortcut-action: title (data-shortcut-title),
// aria-label (data-shortcut-label) e o <kbd data-shortcut-kbd> interno.
export function applyShortcutLabels(shortcuts, root = document) {
  root.querySelectorAll("[data-shortcut-action]").forEach((element) => {
    const shortcut = shortcuts[element.dataset.shortcutAction];
    if (!shortcut) return;
    if (element.dataset.shortcutTitle) element.title = `${element.dataset.shortcutTitle} (${shortcut})`;
    if (element.dataset.shortcutLabel) element.setAttribute("aria-label", `${element.dataset.shortcutLabel}. Atalho: ${shortcut}`);
    const kbd = element.querySelector("kbd[data-shortcut-kbd]");
    if (kbd) kbd.textContent = shortcut;
  });
}

export function initShortcutsModal({ refs }) {
  const { modal, list, status, openButton, closeButton, restoreButton, returnFocusTo } = refs;
  let shortcuts = { ...DEFAULT_SHORTCUTS };
  let capturingId = null;

  const dialog = modal ? modal.querySelector("[role='dialog']") : null;
  const keyButton = (actionId) => (list ? list.querySelector(`[data-shortcut-id="${actionId}"]`) : null);

  function setStatus(message, isError = false) {
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  }

  function describeKey(button, actionId) {
    const label = SHORTCUT_ACTIONS.find(({ id }) => id === actionId).label;
    button.textContent = shortcuts[actionId];
    button.setAttribute("aria-label", `${label}: ${shortcuts[actionId]}. Clique para alterar.`);
  }

  // Monta a lista com APIs de DOM (textContent), sem HTML dinâmico.
  function renderList() {
    if (!list) return;
    list.replaceChildren(...SHORTCUT_ACTIONS.map(({ id, label }) => {
      const row = document.createElement("li");
      row.className = "shortcut-row";
      row.setAttribute("qa-selector", "shortcuts-modal-item-row");
      const name = document.createElement("span");
      name.className = "shortcut-action";
      name.textContent = label;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "shortcut-key";
      button.dataset.shortcutId = id;
      button.setAttribute("qa-selector", qaSelector("shortcuts-modal-button-key", id));
      button.setAttribute("aria-pressed", "false");
      describeKey(button, id);
      button.addEventListener("click", () => {
        if (capturingId === id) stopCapture("Edição cancelada.");
        else startCapture(id);
      });
      button.addEventListener("keydown", (event) => onCaptureKeydown(event, id));
      button.addEventListener("blur", () => {
        if (capturingId === id) stopCapture();
      });
      row.append(name, button);
      return row;
    }));
  }

  // Atualiza os botões no lugar (sem recriar a lista) para não perder o foco.
  function applyShortcuts(next) {
    shortcuts = next;
    capturingId = null;
    SHORTCUT_ACTIONS.forEach(({ id }) => {
      const button = keyButton(id);
      if (!button) return;
      describeKey(button, id);
      button.setAttribute("aria-pressed", "false");
    });
    applyShortcutLabels(shortcuts);
  }

  function startCapture(actionId) {
    if (capturingId) stopCapture();
    capturingId = actionId;
    const button = keyButton(actionId);
    button.textContent = CAPTURE_TEXT;
    button.setAttribute("aria-pressed", "true");
    setStatus("");
  }

  function stopCapture(message) {
    const button = keyButton(capturingId);
    if (button) {
      describeKey(button, capturingId);
      button.setAttribute("aria-pressed", "false");
    }
    capturingId = null;
    if (message) setStatus(message);
  }

  // Grava no storage; só aplica na interface se a gravação deu certo.
  function persist(next, onSaved) {
    chrome.storage.local.set({ [SHORTCUTS_STORAGE_KEY]: serializeShortcuts(next) }, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        console.error("Não foi possível salvar os atalhos.", error);
        stopCapture();
        setStatus("Não foi possível salvar o atalho.", true);
        return;
      }
      applyShortcuts(next);
      onSaved();
    });
  }

  function onCaptureKeydown(event, actionId) {
    if (capturingId !== actionId) return;
    // Tab sai da captura e deixa o foco seguir.
    if (event.key === "Tab" && !event.altKey && !event.ctrlKey) {
      stopCapture();
      return;
    }
    // Durante a captura nenhuma tecla vale como atalho global nem fecha o modal.
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      stopCapture("Edição cancelada.");
      return;
    }
    const shortcut = shortcutFromEvent(event);
    if (!shortcut) return;
    const result = validateShortcut(shortcuts, actionId, shortcut);
    if (!result.valid) {
      setStatus(result.message, true);
      return;
    }
    const label = SHORTCUT_ACTIONS.find(({ id }) => id === actionId).label;
    persist({ ...shortcuts, [actionId]: result.shortcut }, () => {
      setStatus(`Atalho de "${label}" alterado para ${result.shortcut}.`);
    });
  }

  function restoreDefaults() {
    if (capturingId) stopCapture();
    persist({ ...DEFAULT_SHORTCUTS }, () => setStatus("Atalhos padrão restaurados."));
  }

  function open() {
    if (!modal) return;
    setStatus("");
    modal.hidden = false;
    const first = keyButton(SHORTCUT_ACTIONS[0].id);
    if (first) first.focus();
  }

  function close() {
    if (!modal || modal.hidden) return;
    if (capturingId) stopCapture();
    modal.hidden = true;
    if (returnFocusTo) returnFocusTo.focus();
  }

  // Foco preso no diálogo: Tab no último volta ao primeiro e Shift+Tab no primeiro vai ao último.
  function onModalKeydown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab" || !dialog) return;
    const focusables = [...dialog.querySelectorAll(FOCUSABLE)].filter((element) => !element.hidden);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function load(callback = () => {}) {
    chrome.storage.local.get({ [SHORTCUTS_STORAGE_KEY]: null }, (result) => {
      const error = chrome.runtime.lastError;
      if (error) console.warn("Não foi possível ler os atalhos; usando os padrões.", error);
      applyShortcuts(mergeWithDefaults(error || !result ? null : result[SHORTCUTS_STORAGE_KEY]));
      callback();
    });
  }

  renderList();
  if (openButton) openButton.addEventListener("click", open);
  if (closeButton) closeButton.addEventListener("click", close);
  if (restoreButton) restoreButton.addEventListener("click", restoreDefaults);
  if (modal) {
    const backdrop = modal.querySelector("[data-shortcuts-modal-close]");
    if (backdrop) backdrop.addEventListener("click", close);
    modal.addEventListener("keydown", onModalKeydown);
  }
  // Mudança feita em outra visão da extensão (popup, painel lateral ou aba) vale aqui também.
  if (chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === "function") {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local" || !changes[SHORTCUTS_STORAGE_KEY]) return;
      applyShortcuts(mergeWithDefaults(changes[SHORTCUTS_STORAGE_KEY].newValue));
    });
  }

  return { load, open, close, getShortcuts: () => shortcuts };
}
