import { DEFAULT_SHORTCUTS, matchShortcut } from "../domain/keyboard-shortcuts.js";

// Ícones do botão de tema: o botão mostra o tema que será ativado ao clicar.
const SUN_ICON = '<svg class="theme-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"></path></svg>';
const MOON_ICON = '<svg class="theme-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z"></path></svg>';

// getShortcuts devolve os atalhos configurados (ação → "Alt+Shift+S"); sem ele valem os padrões.
export function initNavigationControls({ refs, onSelectorEditionOpen, onEndpointsOpen, getShortcuts = () => DEFAULT_SHORTCUTS }) {
  const {
    themeToggle,
    openSidepanelButton,
    maximizeButton,
    generatorTab,
    mappingTab,
    generatorPanel,
    mappingPanel,
    automaticMappingTab,
    playgroundMappingTab,
    automaticMappingPanel,
    playgroundMappingPanel,
    selectorEditionMappingTab,
    selectorEditionMappingPanel,
    endpointMappingTab,
    endpointMappingPanel,
    popupHiddenElements,
    shortcuts
  } = refs;

  function applyTheme(theme) {
    const selectedTheme = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = selectedTheme;
    if (themeToggle) {
      const isLight = selectedTheme === "light";
      themeToggle.innerHTML = isLight ? SUN_ICON : MOON_ICON;
      themeToggle.setAttribute("aria-label", isLight ? "Ativar tema escuro" : "Ativar tema claro");
      themeToggle.title = isLight ? "Ativar tema escuro" : "Ativar tema claro";
    }
    localStorage.setItem("fakedata-theme", selectedTheme);
  }

  function activateTab(tabName) {
    const isGenerator = tabName === "generator";
    if (!generatorTab || !mappingTab || !generatorPanel || !mappingPanel) return;
    generatorTab.classList.toggle("active", isGenerator);
    mappingTab.classList.toggle("active", !isGenerator);
    generatorTab.setAttribute("aria-selected", String(isGenerator));
    mappingTab.setAttribute("aria-selected", String(!isGenerator));
    generatorTab.tabIndex = isGenerator ? 0 : -1;
    mappingTab.tabIndex = isGenerator ? -1 : 0;
    generatorPanel.hidden = !isGenerator;
    mappingPanel.hidden = isGenerator;
  }

  // Subabas do mapeamento: Campos, Testar seletor, Editar seletores e Endpoints.
  function activateMappingSubtab(tabName) {
    const subtabs = [
      ["automatic", automaticMappingTab, automaticMappingPanel],
      ["playground", playgroundMappingTab, playgroundMappingPanel],
      ["selector-edition", selectorEditionMappingTab, selectorEditionMappingPanel],
      ["endpoints", endpointMappingTab, endpointMappingPanel]
    ].filter(([, tab, panel]) => tab && panel);
    if (!subtabs.some(([name]) => name === tabName)) return;
    subtabs.forEach(([name, tab, panel]) => {
      const active = name === tabName;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      panel.hidden = !active;
    });
    if (tabName === "selector-edition" && onSelectorEditionOpen) onSelectorEditionOpen();
    if (tabName === "endpoints" && onEndpointsOpen) onEndpointsOpen();
  }

  function applyPopupMode(isPopup) {
    if (!isPopup) return;
    document.documentElement.dataset.extensionMode = "popup";
    activateTab("mapping");
    activateMappingSubtab("automatic");
    popupHiddenElements.forEach((element) => {
      if (element) element.hidden = true;
    });
  }

  function detectPopupMode(callback) {
    if (!chrome.windows || typeof chrome.windows.getCurrent !== "function") {
      callback(false);
      return;
    }
    chrome.windows.getCurrent((currentWindow) => {
      const error = chrome.runtime.lastError;
      callback(!error && currentWindow && currentWindow.type === "popup");
    });
  }

  function isEditableTarget(target) {
    return target instanceof HTMLElement &&
      (target.matches("input, textarea, select") || target.isContentEditable);
  }

  // Atalhos não valem dentro de campos editáveis nem de diálogos modais (como o de atalhos).
  function isInsideModal(target) {
    return target instanceof Element && Boolean(target.closest('[aria-modal="true"]'));
  }

  // Executa a ação do atalho clicando no controle dela. Retorna false se a ação não existe
  // ou se o controle está oculto ou desabilitado (ex.: Salvar sem mudanças).
  function runShortcutAction(actionId) {
    const control = actionId && Object.prototype.hasOwnProperty.call(shortcuts, actionId) ? shortcuts[actionId] : null;
    if (!control || control.hidden || control.disabled) return false;
    control.click();
    return true;
  }

  function handleShortcut(event) {
    if (isEditableTarget(event.target) || isInsideModal(event.target)) return;
    const actionId = matchShortcut(getShortcuts(), event);
    const control = actionId ? shortcuts[actionId] : null;
    if (!control || control.hidden || control.disabled) return;
    event.preventDefault();
    runShortcutAction(actionId);
  }

  function closeCurrentSidePanel() {
    if (!chrome.sidePanel || typeof chrome.sidePanel.close !== "function" ||
      !chrome.windows || typeof chrome.windows.getCurrent !== "function") {
      window.close();
      return;
    }
    chrome.windows.getCurrent((currentWindow) => {
      const error = chrome.runtime.lastError;
      if (error || !currentWindow || typeof currentWindow.id !== "number") {
        window.close();
        return;
      }
      Promise.resolve(chrome.sidePanel.close({ windowId: currentWindow.id }))
        .catch((closeError) => {
          if (!/No window with id/i.test(String(closeError && closeError.message))) {
            console.error("Não foi possível fechar o painel lateral.", closeError);
          }
        })
        .finally(() => window.close());
    });
  }

  if (openSidepanelButton) openSidepanelButton.addEventListener("click", () => {
    chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT }).catch((error) => {
      console.error("Não foi possível abrir o painel lateral.", error);
    });
    window.close();
  });
  if (maximizeButton) maximizeButton.addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/popup.html?view=tab") }, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        console.error("Não foi possível abrir a extensão em uma nova aba.", error);
        return;
      }
      closeCurrentSidePanel();
    });
  });

  applyTheme(localStorage.getItem("fakedata-theme") || "dark");
  if (themeToggle) {
    themeToggle.addEventListener("click", () => {
      const nextTheme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      applyTheme(nextTheme);
    });
  }
  if (generatorTab) generatorTab.addEventListener("click", () => activateTab("generator"));
  if (mappingTab) mappingTab.addEventListener("click", () => activateTab("mapping"));
  if (automaticMappingTab) automaticMappingTab.addEventListener("click", () => activateMappingSubtab("automatic"));
  if (playgroundMappingTab) playgroundMappingTab.addEventListener("click", () => activateMappingSubtab("playground"));
  if (selectorEditionMappingTab) selectorEditionMappingTab.addEventListener("click", () => activateMappingSubtab("selector-edition"));
  if (endpointMappingTab) endpointMappingTab.addEventListener("click", () => activateMappingSubtab("endpoints"));
  document.addEventListener("keydown", handleShortcut);

  return { applyPopupMode, detectPopupMode, activateTab, activateMappingSubtab, closeCurrentSidePanel, runShortcutAction };
}
