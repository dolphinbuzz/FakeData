// Bootstrap e coordenação da interface da extensão.
import { ACTIONS } from "./messages.js";
import { normalizePageUrl, getBaseUrl } from "./domain/url-utils.js";
import { escapeHtml } from "./domain/html-utils.js";
import { auditJson } from "./domain/mapping-audit.js";
import { sendMessageToTab, findSelectedTab } from "./services/tabs-service.js";
import { migrateLegacyProfiles, writeProfiles } from "./services/profiles-repository.js";
import { initPageFieldsPanel } from "./ui/page-fields-panel.js";
import { initGeneratorPanel } from "./ui/generator-panel.js";
import { initDocumentChecker } from "./ui/document-checker.js";
import { initVehicleCatalogPanel } from "./ui/vehicle-catalog-panel.js";
import { initSelectorPlayground } from "./ui/selector-playground.js";
import { initSelectorEditor } from "./ui/selector-editor.js";
import { initProfileControls } from "./ui/profile-controls.js";
import { initNavigationControls } from "./ui/navigation-controls.js";
import { initActionMenu, initFillOptionsPanel } from "./ui/action-menu.js";
import { initShortcutsModal } from "./ui/shortcuts-modal.js";
import { createConfirmDialog } from "./ui/confirm-dialog.js";
import { initEndpointMappingPanel } from "./ui/endpoint-mapping-panel.js";
import { downloadFile } from "./ui/download.js";
import { clearCopied, showCopied } from "./ui/copy-feedback.js";
import { createAppearanceController } from "./ui/appearance-controller.js";
import { initAppearanceMenu } from "./ui/appearance-menu.js";
import { initCustomThemeEditor } from "./ui/custom-theme-editor.js";
import { initThemeTransfer } from "./ui/theme-transfer.js";
import { initAutoMapControls } from "./ui/auto-map-controls.js";
import { initAccessibilityPanel, OPEN_TAB_SESSION_KEY } from "./ui/accessibility-panel.js";
import { initPerformancePanel } from "./ui/performance-panel.js";

import { state } from "./state/app-store.js";

const openVehicleCatalogButton = document.querySelector("#open-vehicle-catalog-button");
const scanFieldsButton = document.querySelector("#scan-fields-button");
const addSelectorButton = document.querySelector("#add-selector-button");
const markAllButton = document.querySelector("#mark-all-button");
const saveMappingsButton = document.querySelector("#save-mappings-button");
const fillAllButton = document.querySelector("#fill-all-button");
const clearAllButton = document.querySelector("#clear-all-button");
const floatingControlsToggle = document.querySelector("#floating-controls-toggle");
const sameValueToggle = document.querySelector("#same-value-toggle");
const emptyStateScanButton = document.querySelector("#empty-state-scan");
const emptyStateElement = document.querySelector("#empty-state");
const emptyStateTitle = document.querySelector("#empty-state-title");
const emptyStateSubtitle = document.querySelector("#empty-state-subtitle");
const remapAllButton = document.querySelector("#remap-all-button");
const copyAuditButton = document.querySelector("#copy-audit-button");
const fillDelay = document.querySelector("#fill-delay");
const undoFillButton = document.querySelector("#undo-fill-button");
const exportProfilesButton = document.querySelector("#export-profiles-button");
const importProfilesButton = document.querySelector("#import-profiles-button");
const importProfilesInput = document.querySelector("#import-profiles-input");
const pageFieldsElement = document.querySelector("#page-fields");
const pageFieldsStatus = document.querySelector("#page-fields-status");
const pageFieldsCount = document.querySelector("#page-fields-count");
const monitoredTabSelect = document.querySelector("#monitored-tab-select");
// Atribuído em initPageFieldsPanel (mais abaixo); lido por funções declaradas antes.
// eslint-disable-next-line prefer-const
let pageFieldsPanel;

function loadFloatingControlsPreference(callback) {
  chrome.storage.local.get({ "fakedata-floating-controls": true }, (result) => {
    state.floatingControlsVisible = result["fakedata-floating-controls"] !== false;
    if (floatingControlsToggle) floatingControlsToggle.checked = state.floatingControlsVisible;
    callback();
  });
}

const generatorPanel = initGeneratorPanel({
  state,
  refs: {
    resultSection: document.querySelector("#result-section"),
    resultFields: document.querySelector("#result-fields"),
    resultTitle: document.querySelector("#result-title"),
    resultSearchInput: document.querySelector("#result-search"),
    resultSearchEmpty: document.querySelector("#result-search-empty"),
    generateLabel: document.querySelector("#generate-label"),
    generateButton: document.querySelector("#generate-button"),
    copyJsonButton: document.querySelector("#copy-json-button"),
    batchSizeInput: document.querySelector("#batch-size"),
    batchStatus: document.querySelector("#batch-status"),
    exportJsonButton: document.querySelector("#export-json-button"),
    exportCsvButton: document.querySelector("#export-csv-button"),
    exportSqlButton: document.querySelector("#export-sql-button"),
    exportXmlButton: document.querySelector("#export-xml-button"),
    downloadMenuButton: document.querySelector("#download-menu-button"),
    generationHistory: document.querySelector("#generation-history"),
    restoreHistoryButton: document.querySelector("#restore-history-button"),
    deleteHistoryButton: document.querySelector("#delete-history-button"),
    personOptions: document.querySelector("#person-options"),
    companyOptions: document.querySelector("#company-options"),
    openVehicleCatalogButton,
    ufSelect: document.querySelector("#uf-select"),
    cpfFormatted: document.querySelector("#cpf-formatted"),
    cnpjFormatted: document.querySelector("#cnpj-formatted"),
    cnpjAlphanumeric: document.querySelector("#cnpj-alphanumeric"),
    ageRange: document.querySelector("#age-range"),
    genderSelect: document.querySelector("#gender-select"),
    cityInput: document.querySelector("#city-input"),
    cityDatalist: document.querySelector("#city-datalist"),
    cepInput: document.querySelector("#cep-input"),
    lookupCepButton: document.querySelector("#lookup-cep-button"),
    customMask: document.querySelector("#custom-mask"),
    seedValue: document.querySelector("#seed-value"),
    pixType: document.querySelector("#pix-type"),
    passwordLength: document.querySelector("#password-length"),
    passwordUpper: document.querySelector("#password-upper"),
    passwordLower: document.querySelector("#password-lower"),
    passwordDigits: document.querySelector("#password-digits"),
    passwordSymbols: document.querySelector("#password-symbols"),
    typeButtons: [...document.querySelectorAll(".type-button")]
  },
  copyText
});

// "Conferir documento" na aba Gerar dados: só no navegador, sem storage nem rede.
initDocumentChecker({
  refs: {
    panel: document.querySelector("#generator-panel"),
    input: document.querySelector("#document-check-input"),
    typeSelect: document.querySelector("#document-check-type"),
    result: document.querySelector("#document-check-result"),
    message: document.querySelector("#document-check-message"),
    detail: document.querySelector("#document-check-detail"),
    copyMaskedButton: document.querySelector("#document-check-copy-masked"),
    copyRawButton: document.querySelector("#document-check-copy-raw")
  },
  copyText
});

// Modal de confirmação único (no lugar do window.confirm), usado por todas as exclusões.
const confirmDialog = createConfirmDialog(document.querySelector("#confirm-modal"));

const profileControls = initProfileControls({
  state,
  confirmDialog,
  refs: {
    savedMappingsSelect: document.querySelector("#saved-mappings-select"),
    renameMappingButton: document.querySelector("#rename-mapping-button"),
    deleteMappingButton: document.querySelector("#delete-mapping-button"),
    pageFieldsStatus,
    mappingModal: document.querySelector("#mapping-modal"),
    mappingNameInput: document.querySelector("#mapping-name-input"),
    mappingModalError: document.querySelector("#mapping-modal-error"),
    mappingModalConfirm: document.querySelector("#mapping-modal-confirm"),
    mappingModalCancel: document.querySelector("#mapping-modal-cancel"),
    mappingOptionsButton: document.querySelector("#mapping-options-button")
  },
  renderPageFields: () => pageFieldsPanel.renderPageFields()
});

const vehicleCatalogPanel = initVehicleCatalogPanel({
  state,
  refs: {
    brandInput: document.querySelector("#vehicle-brand-input"),
    modelInput: document.querySelector("#vehicle-model-input"),
    addButton: document.querySelector("#vehicle-add-button"),
    list: document.querySelector("#vehicle-catalog-list"),
    status: document.querySelector("#vehicle-catalog-status"),
    openButton: openVehicleCatalogButton,
    modal: document.querySelector("#vehicle-catalog-modal"),
    closeButton: document.querySelector("#close-vehicle-catalog-button")
  },
  generate: generatorPanel.generate,
  openRenameBrandModal: profileControls.openRenameBrandModal
});

const selectorPlayground = initSelectorPlayground({
  state,
  refs: {
    input: document.querySelector("#selector-playground-input"),
    targetButton: document.querySelector("#selector-playground-target"),
    count: document.querySelector("#selector-playground-count"),
    markButton: document.querySelector("#selector-playground-mark"),
    pageFieldsStatus
  },
  sendToPage
});

// Editar seletores: ao salvar, mantém o select "Seletores salvos" e o mapeamento
// carregado na subaba Campos em sincronia com o que foi editado.
const selectorEditor = initSelectorEditor({
  state,
  confirmDialog,
  sendToPage,
  copyMappingJson,
  copyText,
  downloadFile,
  // Fixture do "Exportar como" usa a seed digitada em Gerar dados (a seed só vale lá).
  getSeed: () => (document.querySelector("#seed-value") || {}).value || "",
  // Marcar/desmarcar aqui reflete nos botões da subaba Campos (o estado é o mesmo).
  onMarksChanged: () => {
    pageFieldsPanel.updateMarkAllButton();
    pageFieldsPanel.renderPageFields();
  },
  refs: {
    list: document.querySelector("#selector-editor-list"),
    status: document.querySelector("#selector-editor-status"),
    exportButton: document.querySelector("#selector-editor-export-all"),
    exportHint: document.querySelector("#selector-editor-export-hint"),
    exportMenu: document.querySelector("#selector-editor-export-menu"),
    exportFormats: document.querySelector("#selector-editor-export-formats"),
    revealToggle: document.querySelector("#selector-editor-export-reveal")
  },
  onProfilesSaved: ({ baseUrl, profiles, profileId, deleted }) => {
    if (baseUrl !== state.activeBaseUrl) return;
    const wasSelected = state.selectedProfileId === profileId;
    if (deleted && wasSelected) state.selectedProfileId = "";
    profileControls.updateSavedProfiles(profiles);
    if (!deleted && wasSelected) profileControls.loadSavedProfile(profileId);
  }
});

// Modal de atalhos de teclado, aberto pelo item do menu Mais ações.
const shortcutsModal = initShortcutsModal({
  refs: {
    modal: document.querySelector("#shortcuts-modal"),
    list: document.querySelector("#shortcuts-list"),
    status: document.querySelector("#shortcuts-status"),
    openButton: document.querySelector("#shortcuts-menu-button"),
    closeButton: document.querySelector("#close-shortcuts-button"),
    restoreButton: document.querySelector("#restore-shortcuts-button"),
    returnFocusTo: document.querySelector("#more-actions-button")
  }
});

// Subaba Endpoints: mapeamento de endpoints com exportação para Postman, Bruno, Swagger e HTML.
const endpointMappingPanel = initEndpointMappingPanel({
  refs: {
    toggleButton: document.querySelector("#endpoint-toggle-button"),
    status: document.querySelector("#endpoint-status"),
    count: document.querySelector("#endpoint-count"),
    list: document.querySelector("#endpoint-list"),
    discardButton: document.querySelector("#endpoint-discard-button"),
    exportPostmanButton: document.querySelector("#endpoint-export-postman-button"),
    exportBrunoButton: document.querySelector("#endpoint-export-bruno-button"),
    exportDocsButton: document.querySelector("#endpoint-export-docs-button"),
    exportDocsMenu: document.querySelector("#endpoint-export-docs-menu"),
    ignoreStatic: document.querySelector("#endpoint-ignore-static"),
    ignoreAnalytics: document.querySelector("#endpoint-ignore-analytics"),
    sameOrigin: document.querySelector("#endpoint-same-origin"),
    credentialInputs: [...document.querySelectorAll('input[name="endpoint-credential-mode"]')]
  },
  getSelectedTab,
  downloadFile,
  copyText
});

// Aba Acessibilidade: análise com axe-core e o leitor (chrome.debugger), relatórios salvos.
const accessibilityPanel = initAccessibilityPanel({
  root: document.querySelector("#accessibility-panel"),
  confirmDialog,
  downloadFile
});

// Aba Performance: mede a página escolhida. Durante a medição o app não escaneia campos nem
// injeta controles nela (isMeasuring), para não entrar na conta; no fim, escaneia de novo.
const performancePanel = initPerformancePanel({
  root: document.querySelector("#performance-panel"),
  confirmDialog,
  downloadFile,
  onMeasured: () => refreshMonitoredTabOptions(() => pageFieldsPanel.scanPageFields())
});

const navigationControls = initNavigationControls({
  onSelectorEditionOpen: selectorEditor.refresh,
  onAccessibilityOpen: () => accessibilityPanel.onOpen(),
  onPerformanceOpen: () => performancePanel.onOpen(),
  onPopupMode: () => {
    accessibilityPanel.setPopupMode(true);
    performancePanel.setPopupMode(true);
  },
  onEndpointsOpen: () => endpointMappingPanel.refresh(),
  getShortcuts: shortcutsModal.getShortcuts,
  refs: {
    openSidepanelButton: document.querySelector("#open-sidepanel-button"),
    maximizeButton: document.querySelector("#maximize-button"),
    generatorTab: document.querySelector("#generator-tab"),
    mappingTab: document.querySelector("#mapping-tab"),
    generatorPanel: document.querySelector("#generator-panel"),
    mappingPanel: document.querySelector("#mapping-panel"),
    accessibilityTab: document.querySelector("#accessibility-tab"),
    accessibilityPanel: document.querySelector("#accessibility-panel"),
    performanceTab: document.querySelector("#performance-tab"),
    performancePanel: document.querySelector("#performance-panel"),
    automaticMappingTab: document.querySelector("#automatic-mapping-tab"),
    playgroundMappingTab: document.querySelector("#playground-mapping-tab"),
    automaticMappingPanel: document.querySelector("#automatic-mapping-panel"),
    playgroundMappingPanel: document.querySelector("#playground-mapping-panel"),
    selectorEditionMappingTab: document.querySelector("#selector-edition-mapping-tab"),
    selectorEditionMappingPanel: document.querySelector("#selector-edition-mapping-panel"),
    endpointMappingTab: document.querySelector("#endpoint-mapping-tab"),
    endpointMappingPanel: document.querySelector("#endpoint-mapping-panel"),
    popupHiddenElements: [
      document.querySelector("#generator-tab"),
      document.querySelector("#generator-panel"),
      document.querySelector("#playground-mapping-tab"),
      document.querySelector("#playground-mapping-panel"),
      document.querySelector("#selector-edition-mapping-tab"),
      document.querySelector("#selector-edition-mapping-panel"),
      // O popup fecha ao clicar na página: o mapeamento de endpoints fica no painel e na aba.
      document.querySelector("#endpoint-mapping-tab"),
      document.querySelector("#endpoint-mapping-panel"),
      addSelectorButton,
      markAllButton,
      saveMappingsButton,
      remapAllButton,
      copyAuditButton
    ],
    shortcuts: {
      scan: scanFieldsButton,
      fill: fillAllButton,
      floating: floatingControlsToggle,
      save: saveMappingsButton,
      mark: markAllButton,
      clear: clearAllButton
    }
  }
});

pageFieldsPanel = initPageFieldsPanel({
  state,
  refs: {
    pageFieldsElement,
    pageFieldsStatus,
    pageFieldsCount,
    emptyStateElement,
    emptyStateTitle,
    emptyStateSubtitle,
    scanFieldsButton,
    emptyStateScanButton,
    addSelectorButton,
    markAllButton,
    saveMappingsButton,
    fillAllButton,
    clearAllButton,
    floatingControlsToggle,
    sameValueToggle,
    remapAllButton,
    monitoredTabSelect,
    copyAuditButton,
    fillDelay,
    undoFillButton,
    exportProfilesButton,
    importProfilesButton,
    importProfilesInput
  },
  sendToPage,
  getSelectedTab,
  readProfiles: profileControls.readProfiles,
  updateSavedProfiles: profileControls.updateSavedProfiles,
  writeProfiles,
  getCurrentProfile: profileControls.getCurrentProfile,
  openMappingModal: profileControls.openMappingModal,
  persistPageMapping: profileControls.persistPageMapping,
  persistSameValueByType: profileControls.persistSameValueByType,
  persistFloatingControls: (visible) => chrome.storage.local.set({ "fakedata-floating-controls": visible }),
  copyMappingJson,
  generateFieldFill: generatorPanel.generateFieldFill,
  generateAllFieldFills: generatorPanel.generateAllFieldFills
});

// Mapeamento automático durante a navegação (item do menu Mais ações + barra de estado).
const autoMapControls = initAutoMapControls({
  refs: {
    startButton: document.querySelector("#auto-map-start-button"),
    bar: document.querySelector("#auto-map-bar"),
    text: document.querySelector("#auto-map-text"),
    pauseButton: document.querySelector("#auto-map-pause-button"),
    finishButton: document.querySelector("#auto-map-finish-button"),
    status: pageFieldsStatus
  },
  getSelectedTab,
  sendToPage,
  // Estados gravados pela página entram no select de mapeamentos da página monitorada.
  refreshSavedProfiles: () => {
    if (!state.activeBaseUrl) return;
    profileControls.readProfiles(state.activeBaseUrl, profileControls.updateSavedProfiles);
  }
});

// Menus ⋯ (opções do mapeamento e mais ações) e o painel de opções de preenchimento.
initActionMenu(document.querySelector("#mapping-options-button"), document.querySelector("#mapping-options-menu"));
initActionMenu(document.querySelector("#more-actions-button"), document.querySelector("#more-actions-menu"));
initActionMenu(document.querySelector("#download-menu-button"), document.querySelector("#download-menu"));
initFillOptionsPanel({
  openButton: document.querySelector("#fill-options-button"),
  closeButton: document.querySelector("#close-fill-options-button"),
  panel: document.querySelector("#fill-options-panel"),
  returnFocusTo: document.querySelector("#more-actions-button")
});

// Aparência: menu do cabeçalho e editor do tema personalizado. O theme-boot.js já pintou
// com a cópia local; aqui a escolha é lida de chrome.storage.local e sincronizada.
const appearanceController = createAppearanceController();
const customThemeEditor = initCustomThemeEditor({
  controller: appearanceController,
  refs: {
    modal: document.querySelector("#custom-theme-modal"),
    baseSelect: document.querySelector("#custom-theme-base"),
    nameInput: document.querySelector("#custom-theme-name"),
    title: document.querySelector("#custom-theme-title"),
    hint: document.querySelector("#custom-theme-hint"),
    preview: document.querySelector("#custom-theme-preview"),
    alertBox: document.querySelector("#custom-theme-alert"),
    alertText: document.querySelector("#custom-theme-alert-text"),
    fixButton: document.querySelector("#custom-theme-fix"),
    saveButton: document.querySelector("#custom-theme-save"),
    resetButton: document.querySelector("#custom-theme-reset"),
    closeButton: document.querySelector("#close-custom-theme-button"),
    returnFocusTo: document.querySelector("#appearance-button")
  }
});
initAppearanceMenu({
  controller: appearanceController,
  onEditCustom: customThemeEditor.open,
  refs: {
    button: document.querySelector("#appearance-button"),
    menu: document.querySelector("#appearance-menu"),
    themeOptions: document.querySelector("#appearance-theme-options"),
    editButton: document.querySelector("#edit-custom-theme-button")
  }
});
// Exportar/importar tema (arquivo local, separado da exportação de mapeamentos).
initThemeTransfer({
  controller: appearanceController,
  openImportPreview: customThemeEditor.openImport,
  refs: {
    exportButton: document.querySelector("#export-theme-button"),
    importButton: document.querySelector("#import-theme-button"),
    input: document.querySelector("#import-theme-input"),
    status: document.querySelector("#appearance-status"),
    statusText: document.querySelector("#appearance-status-text"),
    statusClose: document.querySelector("#appearance-status-close"),
    live: document.querySelector("#appearance-live"),
    returnFocusTo: document.querySelector("#appearance-button")
  }
});
appearanceController.load();

vehicleCatalogPanel.load();
shortcutsModal.load();
endpointMappingPanel.load();
autoMapControls.load();
accessibilityPanel.load();
performancePanel.load();
migrateLegacyProfiles(() => {
  loadFloatingControlsPreference(() => {
    navigationControls.detectPopupMode((isPopup) => {
      navigationControls.applyPopupMode(isPopup);
      if (!isPopup) openRequestedTab();
      refreshMonitoredTabOptions(() => {
        if (pageFieldsElement) pageFieldsPanel.scanPageFields();
      });
    });
  });
});
if (chrome.tabs && chrome.tabs.onActivated) {
  chrome.tabs.onActivated.addListener(() => {
    performancePanel.handleTabsChanged();
    resetActivePage();
    if (performancePanel.isMeasuring()) return;
    refreshMonitoredTabOptions(() => pageFieldsPanel.scanPageFields());
  });
}
if (chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    accessibilityPanel.handleTabUpdated(tabId, changeInfo);
    if (!changeInfo || (!changeInfo.url && changeInfo.status !== "complete")) return;
    // Página recarregada ou navegada: os campos voltam vazios, então as etiquetas "Preenchido" saem.
    if (changeInfo.status === "complete") forgetFilledFields(tabId);
    performancePanel.handleTabsChanged();
    if (performancePanel.isMeasuring(tabId)) return;
    const shouldScan = changeInfo.status === "complete" && state.selectedTabId === tabId;
    refreshMonitoredTabOptions(() => {
      if (shouldScan) pageFieldsPanel.scanPageFields();
    });
  });
}
if (chrome.tabs && chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    forgetFilledFields(tabId);
    endpointMappingPanel.handleTabRemoved(tabId);
    accessibilityPanel.handleTabRemoved(tabId);
    performancePanel.handleTabsChanged();
    const selectedTabRemoved = state.selectedTabId === tabId;
    if (selectedTabRemoved) {
      state.selectedTabId = null;
      resetActivePage();
    }
    refreshMonitoredTabOptions(() => {
      if (selectedTabRemoved) pageFieldsPanel.scanPageFields();
    });
  });
}
// A6: aceita apenas mensagens da guia monitorada cuja origem bate com a base da página.
// Sem `sender.tab` (ex.: mensagens internas) a mensagem é aceita, como antes.
function shouldHandlePageContentChange(sender) {
  if (!state.activeTab) return false;
  const senderTab = sender && sender.tab;
  if (!senderTab) return true;
  if (senderTab.id !== state.activeTab.id) return false;
  if (senderTab.url && getBaseUrl(senderTab.url) !== state.activeBaseUrl) return false;
  return true;
}

// Atalho pressionado na página testada: só vale se vier da aba monitorada por esta visão.
function isMonitoredTabSender(sender) {
  const senderTab = sender && sender.tab;
  if (!senderTab || !Number.isInteger(senderTab.id)) return false;
  const monitoredTabId = state.selectedTabId ?? (state.activeTab && state.activeTab.id);
  return senderTab.id === monitoredTabId;
}

if (chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message && message.action === ACTIONS.PAGE_SHORTCUT_PRESSED) {
      // Sem resposta: outra visão aberta (painel ou aba) pode estar monitorando essa aba.
      if (!isMonitoredTabSender(sender)) return false;
      sendResponse({ received: true, executed: navigationControls.runShortcutAction(message.shortcutAction) });
      return false;
    }
    if (message && message.action === ACTIONS.PAGE_FIELD_FILL_REQUEST) {
      const field = state.pageFields.find((item) => item.key === message.key || item.selector === message.selector);
      if (!field || !sender.tab || !sender.tab.id) {
        sendResponse({ filled: false });
        return true;
      }
      const { value, optionPick } = generatorPanel.generateFieldFill(field);
      sendMessageToTab(sender.tab.id, {
        action: ACTIONS.FILL_FIELD,
        selector: field.selector,
        value,
        optionPick
      }, (response, error) => {
        const filled = !error && response && response.filled;
        if (filled) {
          field.value = String(value);
          if (field.fixed) field.fixedValue = String(value);
          pageFieldsPanel.updatePageFieldValueInput(field);
          pageFieldsPanel.setFieldFilled(field, true);
        }
        sendResponse({ filled });
      }, false);
      return true;
    }
    if (!message || message.action !== ACTIONS.PAGE_CONTENT_CHANGED) return;
    // A aba Acessibilidade acompanha a página que analisou, mesmo que não seja a monitorada.
    accessibilityPanel.handlePageChanged(sender && sender.tab ? sender.tab.id : null);
    if (!shouldHandlePageContentChange(sender)) return;
    const changedUrl = normalizePageUrl(message.url || "") !== state.activePageUrl;
    if (changedUrl || message.changeType === "route") {
      clearDisplayedPageFields("A página mudou. Atualizando os campos...");
      pageFieldsPanel.scanPageFields();
      return;
    }
    pageFieldsPanel.scanPageFields(false, true);
  });
}

// Pedido para abrir direto numa aba: ?tab=accessibility ou ?tab=performance (aba do navegador),
// ou o aviso deixado em storage.session pelo cartão do popup antes de abrir o painel lateral.
function openRequestedTab() {
  const requestable = ["accessibility", "performance"];
  const requested = new URLSearchParams(window.location.search).get("tab");
  if (requestable.includes(requested)) {
    navigationControls.activateTab(requested);
    return;
  }
  const session = chrome.storage && chrome.storage.session;
  if (!session || typeof session.get !== "function") return;
  session.get({ [OPEN_TAB_SESSION_KEY]: null }, (result) => {
    const pending = !chrome.runtime.lastError && result ? result[OPEN_TAB_SESSION_KEY] : null;
    if (!requestable.includes(pending)) return;
    session.remove(OPEN_TAB_SESSION_KEY, () => void chrome.runtime.lastError);
    navigationControls.activateTab(pending);
  });
}

function clearDisplayedPageFields(statusMessage) {
  state.pageFields = [];
  state.markedSelectors = new Set();
  state.selectedProfileId = "";
  state.savedProfiles = [];
  profileControls.clearSelection();
  pageFieldsPanel.updateMarkAllButton();
  pageFieldsPanel.renderPageFields();
  selectorPlayground.reset();
  if (pageFieldsStatus) pageFieldsStatus.textContent = statusMessage;
}

function forgetFilledFields(tabId) {
  [...state.filledFields.keys()]
    .filter((key) => key.startsWith(`${tabId}|`))
    .forEach((key) => state.filledFields.delete(key));
}

function resetActivePage() {
  state.activeTab = null;
  state.activePageUrl = "";
  state.activeBaseUrl = "";
}

function getSelectedTab(callback) {
  findSelectedTab(state.selectedTabId, callback);
}

function refreshMonitoredTabOptions(callback = () => {}) {
  if (!monitoredTabSelect || !chrome.tabs || !chrome.tabs.query) {
    callback();
    return;
  }
  chrome.tabs.query({}, (tabs) => {
    const webTabs = (tabs || []).filter((tab) =>
      tab && Number.isInteger(tab.id) && /^https?:/i.test(tab.url || "")
    );
    if (!webTabs.some((tab) => tab.id === state.selectedTabId)) {
      const activeWebTab = webTabs.find((tab) => tab.active);
      state.selectedTabId = (activeWebTab || webTabs[0] || {}).id ?? null;
    }
    monitoredTabSelect.innerHTML = webTabs.length
      ? webTabs.map((tab) =>
        `<option value="${tab.id}">${escapeHtml(tab.title && tab.title.trim() ? tab.title : "Sem título")} - ${escapeHtml(tab.url)}</option>`
      ).join("")
      : '<option value="">Nenhuma página HTTP(S) aberta</option>';
    monitoredTabSelect.value = state.selectedTabId === null ? "" : String(state.selectedTabId);
    callback();
  });
}

function sendToPage(message, callback) {
  if (!chrome.tabs || !chrome.tabs.sendMessage) {
    callback(null, new Error("Nenhuma página ativa."));
    return;
  }
  getSelectedTab((tab) => {
    state.activeTab = tab;
    if (!state.activeTab || !state.activeTab.id || !/^https?:/i.test(state.activeTab.url || "")) {
      callback(null, new Error("Nenhuma página ativa."));
      return;
    }
    sendMessageToTab(state.activeTab.id, message, callback, true);
  });
}

// "Copiar JSON" das subabas Campos e Editar seletores: { locatorName: seletor }.
function copyMappingJson(fields, button) {
  return copyText(auditJson(fields), button);
}

// Devolve se a cópia deu certo, para quem anuncia o resultado em texto.
async function copyText(value, button) {
  try {
    await navigator.clipboard.writeText(value);
    showCopied(button);
    return true;
  } catch (error) {
    // Sem isto, o "✓" de um clique anterior pareceria confirmar esta cópia.
    clearCopied(button);
    console.error("Não foi possível copiar o dado.", error);
    return false;
  }
}


generatorPanel.generate();