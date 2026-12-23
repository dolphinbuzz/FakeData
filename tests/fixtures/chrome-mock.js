import { vi } from "vitest";
import { ACTIONS } from "../../src/scripts/messages.js";

/**
 * Cria um mock do chrome configurável para testes.
 * O mock registra chamadas e permite configurar respostas para tabs.sendMessage
 * (necessário para simular comunicação com content script).
 */
export function createChromeMock(overrides = {}) {
  const {
    scanFields = [],
    profiles = [],
    vehicleCatalog = [],
    activeTab = { id: 10, url: "https://sistema.example.test/cadastro?etapa=1#dados" },
    openTabs = [activeTab],
    windowType = "tab",
    runtimeId = "test-extension-id",
    sidePanelOpen = true,
    scriptingExecuteScript = true,
    // Mensagem de chrome.runtime.lastError para storage.local.set e remove (simula cota cheia).
    storageLocalError = null,
    // chrome.debugger: erro no attach, erro nos comandos e as respostas do protocolo.
    debuggerAttachError = null,
    debuggerCommandError = null,
    axTree = { nodes: [] },
    domDocument = { root: { nodeType: 9, children: [] } },
    // Resultado da análise de acessibilidade devolvido pelo content script.
    accessibilityResult = {
      page: { title: "Cadastro", url: activeTab.url }, axeVersion: "4.14.1", durationMs: 10,
      rules: [], results: [], selectorsByPath: {}, tabOrder: []
    },
    // Resultado de chrome.scripting.executeScript para injeções com `func` (aba Performance).
    executeScriptResult = null,
    // chrome.tabs.reload: false deixa a página "carregando" (o teste termina com emitTabUpdated).
    completeReload = true,
    // Abas que chrome.tabs.get encontra (padrão: as abas abertas).
    existingTabIds = null,
    // Respostas configuráveis para tabs.sendMessage
    sendMessageResponses = {
      [ACTIONS.SCAN_FIELDS]: { fields: scanFields },
      [ACTIONS.FILL_ALL]: (message) => ({ filled: message.fields?.length || 0, total: message.fields?.length || 0, failed: [] }),
      [ACTIONS.UNDO_FILL]: { restored: 2, total: 2, failed: [] },
      [ACTIONS.FILL_FIELD]: { filled: true },
      [ACTIONS.MARK_FIELD]: { marked: true },
      [ACTIONS.UNMARK_FIELD]: { unmarked: true },
      [ACTIONS.HIGHLIGHT_FIELD]: { highlighted: true },
      [ACTIONS.MARK_ALL_FIELDS]: (message) => ({
      marked: message.selectors?.length || 0,
      total: message.selectors?.length || 0,
      selectors: message.selectors || [],
      failed: []
    }),
      [ACTIONS.UNMARK_ALL_FIELDS]: { unmarked: scanFields.length, total: scanFields.length },
      [ACTIONS.COUNT_SELECTOR_MATCHES]: { count: 0 },
      [ACTIONS.MARK_SELECTOR_MATCHES]: { count: 0 },
      [ACTIONS.UNMARK_SELECTOR_MATCHES]: { count: 0 },
      [ACTIONS.CAPTURE_NEXT_CLICK]: { captured: false },
      [ACTIONS.ACCESSIBILITY_ANALYZE]: { result: accessibilityResult },
      [ACTIONS.UPDATE_PAGE_FIELD_CONTROLS]: { updated: true, count: 0 },
      [ACTIONS.SET_PAGE_FIELD_CONTROLS_VISIBILITY]: { updated: true, count: 0 },
    [ACTIONS.CLEAR_PAGE_FIELDS]: (message) => ({
      cleared: message.selectors?.length || 0,
      total: message.selectors?.length || 0,
      failed: []
    }),
    },
  } = overrides;

  const sentMessages = [];
  // Ouvintes de chrome.storage.onChanged; o teste dispara mudanças com emitStorageChange.
  const storageListeners = new Set();
  let appMessageListener = null;
  // chrome.storage.session (mapeamento de endpoints) e ouvintes de storage.onChanged.
  const sessionData = {};
  // Content scripts registrados com chrome.scripting.registerContentScripts (por id).
  const registeredScripts = new Map();
  let sessionAccessLevel = "TRUSTED_CONTEXTS";
  // chrome.debugger: ouvintes de onDetach, abas conectadas e comandos enviados.
  const detachListeners = new Set();
  const attachedTabs = new Set();
  const debuggerCalls = [];
  // Eventos de abas e portas abertas com chrome.tabs.connect.
  const tabEvents = { updated: new Set(), removed: new Set() };
  const ports = [];

  function eventTarget(listeners) {
    return {
      addListener: vi.fn((listener) => { listeners.add(listener); }),
      removeListener: vi.fn((listener) => { listeners.delete(listener); })
    };
  }

  function emitTabUpdated(tabId, changeInfo) {
    [...tabEvents.updated].forEach((listener) => listener(tabId, changeInfo, { id: tabId }));
  }

  function notifyStorageChange(changes, areaName) {
    storageListeners.forEach((listener) => listener(changes, areaName));
  }

  const storageData = {
    "fakedata-field-mappings": profiles.length
      ? { "https://sistema.example.test": { pages: profiles } }
      : {},
    "fakedata-vehicle-catalog": vehicleCatalog,
    "fakedata-floating-controls": true,
  };

  function respondAsync(callback, errorMessage) {
    Promise.resolve().then(() => {
      if (errorMessage) chrome.runtime.lastError = { message: errorMessage };
      try {
        if (typeof callback === "function") callback();
      } finally {
        chrome.runtime.lastError = null;
      }
    });
  }

  const chrome = {
    runtime: {
      lastError: null,
      id: runtimeId,
      getURL: vi.fn((filePath) => `chrome-extension://test/${filePath}`),
      onMessage: {
        addListener: vi.fn((listener) => { appMessageListener = listener; }),
        removeListener: vi.fn((listener) => {
          if (appMessageListener === listener) appMessageListener = null;
        }),
      },
      sendMessage: vi.fn((message, callback) => {
        sentMessages.push({ message: clone(message) });
        if (typeof callback === "function") callback({});
      }),
    },
    windows: {
      WINDOW_ID_CURRENT: 1,
      getCurrent: vi.fn((callback) => callback({ id: 1, type: windowType })),
    },
    tabs: {
      onActivated: { addListener: vi.fn() },
      onUpdated: eventTarget(tabEvents.updated),
      onRemoved: eventTarget(tabEvents.removed),
      reload: vi.fn((tabId, reloadProperties, callback = () => {}) => {
        callback();
        Promise.resolve().then(() => {
          emitTabUpdated(tabId, { status: "loading" });
          if (completeReload) emitTabUpdated(tabId, { status: "complete" });
        });
      }),
      connect: vi.fn((tabId, connectInfo) => {
        const messages = new Set();
        const disconnects = new Set();
        const port = {
          tabId, name: connectInfo.name, connected: true,
          onMessage: eventTarget(messages), onDisconnect: eventTarget(disconnects),
          disconnect: vi.fn(() => { port.connected = false; }),
          emit: (message) => messages.forEach((listener) => listener(message)),
          drop: () => { port.connected = false; disconnects.forEach((listener) => listener(port)); }
        };
        ports.push(port);
        return port;
      }),
      getCurrent: vi.fn((callback) => callback(undefined)),
      query: vi.fn((queryInfo, callback) => callback(openTabs)),
      get: vi.fn((tabId, callback) => {
        const ids = existingTabIds || openTabs.map((tab) => tab.id);
        if (ids.includes(tabId)) {
          callback(openTabs.find((tab) => tab.id === tabId) || { id: tabId });
          return;
        }
        chrome.runtime.lastError = { message: `No tab with id: ${tabId}.` };
        callback();
        chrome.runtime.lastError = null;
      }),
      sendMessage: vi.fn((tabId, message, callback) => {
        sentMessages.push({ tabId, message: clone(message) });
        const action = message?.action;
        const responseFactory = sendMessageResponses[action];
        let response = {};
        if (typeof responseFactory === "function") {
          response = responseFactory(message);
        } else if (responseFactory !== undefined) {
          response = clone(responseFactory);
        }
        if (typeof callback === "function") callback(response);
      }),
      create: vi.fn((createProperties, callback) => {
        if (typeof callback === "function") callback({ id: 2, url: createProperties.url });
      }),
      update: vi.fn((tabId, updateProperties, callback) => {
        if (typeof callback === "function") callback({ id: tabId, ...updateProperties });
      }),
    },
    debugger: {
      attach: vi.fn((target, version, callback) => {
        debuggerCalls.push({ type: "attach", tabId: target.tabId, version });
        if (debuggerAttachError) {
          chrome.runtime.lastError = { message: debuggerAttachError };
          callback();
          chrome.runtime.lastError = null;
          return;
        }
        attachedTabs.add(target.tabId);
        callback();
      }),
      detach: vi.fn((target, callback = () => {}) => {
        debuggerCalls.push({ type: "detach", tabId: target.tabId });
        if (!attachedTabs.has(target.tabId)) {
          chrome.runtime.lastError = { message: `Debugger is not attached to the tab with id: ${target.tabId}.` };
          callback();
          chrome.runtime.lastError = null;
          return;
        }
        attachedTabs.delete(target.tabId);
        callback();
      }),
      sendCommand: vi.fn((target, method, params, callback) => {
        debuggerCalls.push({ type: "command", tabId: target.tabId, method, params });
        if (debuggerCommandError) {
          chrome.runtime.lastError = { message: debuggerCommandError };
          callback();
          chrome.runtime.lastError = null;
          return;
        }
        const results = { "Accessibility.getFullAXTree": axTree, "DOM.getDocument": domDocument };
        callback(clone(results[method] || {}));
      }),
      onDetach: {
        addListener: vi.fn((listener) => { detachListeners.add(listener); }),
        removeListener: vi.fn((listener) => { detachListeners.delete(listener); }),
      },
    },
    storage: {
      local: {
        get: vi.fn((defaults, callback) => {
          const result = { ...clone(defaults), ...clone(storageData) };
          if (typeof callback === "function") callback(result);
        }),
        set: vi.fn((items, callback = () => {}) => {
          if (storageLocalError) {
            chrome.runtime.lastError = { message: storageLocalError };
            callback();
            chrome.runtime.lastError = null;
            return;
          }
          const changes = {};
          Object.keys(items).forEach((key) => {
            changes[key] = { oldValue: clone(storageData[key] ?? null), newValue: clone(items[key]) };
          });
          Object.assign(storageData, clone(items));
          callback();
          notifyStorageChange(clone(changes), "local");
        }),
        remove: vi.fn((keys, callback = () => {}) => {
          if (storageLocalError) {
            chrome.runtime.lastError = { message: storageLocalError };
            callback();
            chrome.runtime.lastError = null;
            return;
          }
          const changes = {};
          [].concat(keys).forEach((key) => {
            if (key in storageData) changes[key] = { oldValue: clone(storageData[key]) };
            delete storageData[key];
          });
          callback();
          notifyStorageChange(changes, "local");
        }),
      },
      session: {
        get: vi.fn((keys, callback) => {
          let result;
          if (keys === null || keys === undefined) result = clone(sessionData);
          else if (typeof keys === "string") result = keys in sessionData ? { [keys]: clone(sessionData[keys]) } : {};
          else result = Object.fromEntries(Object.keys(keys).map((key) => [key, key in sessionData ? clone(sessionData[key]) : keys[key]]));
          callback(result);
        }),
        set: vi.fn((items, callback = () => {}) => {
          const changes = {};
          Object.entries(clone(items)).forEach(([key, value]) => {
            changes[key] = { oldValue: sessionData[key], newValue: value };
            sessionData[key] = value;
          });
          callback();
          notifyStorageChange(changes, "session");
        }),
        remove: vi.fn((keys, callback = () => {}) => {
          const changes = {};
          [].concat(keys).forEach((key) => {
            if (key in sessionData) changes[key] = { oldValue: sessionData[key] };
            delete sessionData[key];
          });
          callback();
          notifyStorageChange(changes, "session");
        }),
        setAccessLevel: vi.fn((options, callback = () => {}) => {
          sessionAccessLevel = options.accessLevel;
          callback();
        }),
      },
      onChanged: {
        addListener: vi.fn((listener) => { storageListeners.add(listener); }),
        removeListener: vi.fn((listener) => { storageListeners.delete(listener); }),
      },
    },
    sidePanel: {
      open: vi.fn(() => Promise.resolve(sidePanelOpen ? undefined : Promise.reject(new Error("unavailable")))),
      close: vi.fn(() => Promise.resolve()),
    },
    scripting: {
      executeScript: vi.fn((details, callback) => {
        if (scriptingExecuteScript && details.func && executeScriptResult && typeof callback === "function") {
          Promise.resolve(executeScriptResult(details)).then((result) => callback([{ result }]));
        } else if (scriptingExecuteScript && typeof callback === "function") callback();
        else if (!scriptingExecuteScript && typeof callback === "function") {
          chrome.runtime.lastError = { message: "Cannot access contents" };
          callback();
          chrome.runtime.lastError = null;
        }
      }),
      // Como no Chrome, o callback é assíncrono e o lastError vale só dentro dele.
      registerContentScripts: vi.fn((scripts, callback) => {
        const duplicate = scripts.find((script) => registeredScripts.has(script.id));
        if (!duplicate) scripts.forEach((script) => registeredScripts.set(script.id, clone(script)));
        respondAsync(callback, duplicate ? `Duplicate script ID '${duplicate.id}'` : null);
      }),
      unregisterContentScripts: vi.fn((filter, callback) => {
        const ids = filter && filter.ids ? filter.ids : [...registeredScripts.keys()];
        const missing = ids.find((id) => !registeredScripts.has(id));
        if (!missing) ids.forEach((id) => registeredScripts.delete(id));
        respondAsync(callback, missing ? `Nonexistent script ID '${missing}'` : null);
      }),
    },
  };

  // Expor utilitários para testes
  chrome.__testUtils = {
    getSentMessages: () => clone(sentMessages),
    clearSentMessages: () => { sentMessages.length = 0; },
    getAppMessageListener: () => appMessageListener,
    getStorageData: () => clone(storageData),
    getSessionData: () => clone(sessionData),
    setSessionData: (data) => { Object.assign(sessionData, clone(data)); },
    getSessionAccessLevel: () => sessionAccessLevel,
    getRegisteredScripts: () => clone([...registeredScripts.values()]),
    registerScript: (script) => registeredScripts.set(script.id, clone(script)),
    notifyStorageChange,
    getDebuggerCalls: () => clone(debuggerCalls),
    isDebuggerAttached: (tabId) => attachedTabs.has(tabId),
    getDetachListenerCount: () => detachListeners.size,
    // Simula o Cancelar da faixa amarela do Chrome (ou a aba fechada) durante a conexão.
    emitDebuggerDetach: (tabId, reason = "canceled_by_user") => {
      attachedTabs.delete(tabId);
      [...detachListeners].forEach((listener) => listener({ tabId }, reason));
    },
    emitTabUpdated,
    emitTabRemoved: (tabId) => [...tabEvents.removed].forEach((listener) => listener(tabId, {})),
    getTabListenerCount: () => tabEvents.updated.size + tabEvents.removed.size,
    getPorts: () => ports,
    setStorageData: (data) => { Object.assign(storageData, data); },
    // Simula uma gravação feita em outra visão da extensão (popup, painel lateral ou aba).
    emitStorageChange: (items, areaName = "local") => {
      const changes = {};
      Object.entries(items).forEach(([key, newValue]) => {
        changes[key] = { oldValue: clone(storageData[key] ?? null), newValue: clone(newValue) };
        storageData[key] = clone(newValue);
      });
      storageListeners.forEach((listener) => listener(changes, areaName));
    },
    simulatePageChange: (changeType, url = activeTab.url) => {
      if (appMessageListener) {
        appMessageListener(
          { action: ACTIONS.PAGE_CONTENT_CHANGED, changeType, url },
          { tab: { id: activeTab.id, url: activeTab.url } }
        );
      }
    },
  };

  return chrome;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}