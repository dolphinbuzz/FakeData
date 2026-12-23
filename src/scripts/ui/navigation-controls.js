import { DEFAULT_SHORTCUTS, matchShortcut } from "../domain/keyboard-shortcuts.js";

// getShortcuts devolve os atalhos configurados (ação → "Alt+Shift+S"); sem ele valem os padrões.
export function initNavigationControls({ refs, onSelectorEditionOpen, onEndpointsOpen, onAccessibilityOpen, onPerformanceOpen, onPopupMode, getShortcuts = () => DEFAULT_SHORTCUTS }) {
  const {
    openSidepanelButton,
    maximizeButton,
    generatorTab,
    mappingTab,
    generatorPanel,
    mappingPanel,
    accessibilityTab,
    accessibilityPanel,
    performanceTab,
    performancePanel,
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

  // Abas principais: Mapear campos, Gerar dados, Acessibilidade e Performance.
  const mainTabs = () => [
    ["mapping", mappingTab, mappingPanel],
    ["generator", generatorTab, generatorPanel],
    ["accessibility", accessibilityTab, accessibilityPanel],
    ["performance", performanceTab, performancePanel]
  ].filter(([, tab, panel]) => tab && panel);

  function activateTab(tabName) {
    const tabs = mainTabs();
    if (!tabs.some(([name]) => name === tabName)) return;
    tabs.forEach(([name, tab, panel]) => {
      const active = name === tabName;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      panel.hidden = !active;
    });
    if (tabName === "accessibility" && onAccessibilityOpen) onAccessibilityOpen();
    if (tabName === "performance" && onPerformanceOpen) onPerformanceOpen();
  }

  // Setas, Home e End entre as abas principais visíveis (padrão de abas do WAI-ARIA).
  function onMainTabKeydown(event) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const visible = mainTabs().filter(([, tab]) => !tab.hidden);
    const index = visible.findIndex(([, tab]) => tab === event.currentTarget);
    if (index < 0) return;
    event.preventDefault();
    let next = index;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = visible.length - 1;
    else next = (index + (event.key === "ArrowRight" ? 1 : -1) + visible.length) % visible.length;
    activateTab(visible[next][0]);
    visible[next][1].focus();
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
    if (onPopupMode) onPopupMode();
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

  // O tema saiu daqui: menu Aparência (ui/appearance-menu.js).
  if (generatorTab) generatorTab.addEventListener("click", () => activateTab("generator"));
  if (mappingTab) mappingTab.addEventListener("click", () => activateTab("mapping"));
  if (accessibilityTab) accessibilityTab.addEventListener("click", () => activateTab("accessibility"));
  if (performanceTab) performanceTab.addEventListener("click", () => activateTab("performance"));
  mainTabs().forEach(([, tab]) => tab.addEventListener("keydown", onMainTabKeydown));
  if (automaticMappingTab) automaticMappingTab.addEventListener("click", () => activateMappingSubtab("automatic"));
  if (playgroundMappingTab) playgroundMappingTab.addEventListener("click", () => activateMappingSubtab("playground"));
  if (selectorEditionMappingTab) selectorEditionMappingTab.addEventListener("click", () => activateMappingSubtab("selector-edition"));
  if (endpointMappingTab) endpointMappingTab.addEventListener("click", () => activateMappingSubtab("endpoints"));
  document.addEventListener("keydown", handleShortcut);

  return { applyPopupMode, detectPopupMode, activateTab, activateMappingSubtab, closeCurrentSidePanel, runShortcutAction };
}
