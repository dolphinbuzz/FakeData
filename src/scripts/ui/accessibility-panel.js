// Aba Acessibilidade: escolha da página e do nível WCAG, análise só no clique (com ou sem o
// leitor), progresso com Parar análise, erros e o aviso "A página mudou desde a análise".
// O resultado e os relatórios salvos ficam em accessibility-results.js e accessibility-saved.js.
// Antes da primeira análise com o leitor aparece o aviso da faixa amarela do Chrome.
import { escapeHtml } from "../domain/html-utils.js";
import { DEFAULT_LEVEL_ID, WCAG_LEVELS, findLevel } from "../domain/a11y-levels.js";
import { buildReport, readerPathsFromTree, treeElementCount } from "../domain/a11y-analysis.js";
import { startAccessibilityAnalysis } from "../services/accessibility-analyzer.js";
import { renderSteps } from "./accessibility-render.js";
import { initAccessibilityResults } from "./accessibility-results.js";
import { initAccessibilitySaved } from "./accessibility-saved.js";

export const LEVEL_STORAGE_KEY = "fakedata-a11y-level";
export const NOTICE_STORAGE_KEY = "fakedata-a11y-notice-seen";
export const OPEN_TAB_SESSION_KEY = "fakedata-open-tab";
// Mudanças que a própria análise provoca (injeção, destaque) não contam como "a página mudou".
const STALE_GRACE_MS = 1500;
const VIEWS = ["empty", "notice", "progress", "error", "results", "saved"];

const STEP_LABELS = Object.freeze({
  connect: ["Conectar ao depurador desta aba", "Conectado ao depurador desta aba"],
  tree: ["Ler a árvore de acessibilidade", "Árvore de acessibilidade lida"],
  detach: ["Desconectar do depurador", "Desconectado do depurador"],
  rules: ["Conferir as regras WCAG (axe-core)", "Regras WCAG conferidas"]
});

const ERRORS = Object.freeze({
  "no-page": {
    title: "Nenhuma página para analisar",
    message: "Abra o site que você está testando numa aba e escolha a página acima.",
    rules: false
  },
  outdated: {
    title: "Recarregue a extensão",
    message: "O FakeData foi atualizado, mas o Chrome ainda usa as permissões da versão anterior. Abra chrome://extensions, clique em Recarregar no cartão do FakeData, recarregue a página testada e analise de novo.",
    rules: false
  },
  attach: {
    title: "Não deu para conectar ao depurador",
    message: "O Chrome não deixou o FakeData depurar esta aba. Isso acontece quando o DevTools ou outra extensão já está depurando a página. Feche o DevTools e analise de novo, ou continue só com as regras WCAG.",
    rules: true
  },
  command: {
    title: "Não deu para ler a árvore de acessibilidade",
    message: "O depurador do Chrome recusou a leitura. Analise de novo ou continue só com as regras WCAG.",
    rules: true
  },
  interrupted: {
    title: "Análise interrompida",
    message: "A conexão com o depurador foi encerrada antes do fim: alguém clicou em Cancelar na faixa do Chrome ou a aba foi fechada. Nenhum resultado parcial foi guardado.",
    rules: true
  },
  page: {
    title: "Esta página não pode ser analisada",
    message: "O Chrome não deixa extensões lerem algumas páginas, como chrome://, a Chrome Web Store e outras extensões. Abra o site que você está testando e analise de novo.",
    rules: false
  }
});

function storageGet(defaults, callback) {
  chrome.storage.local.get(defaults, (result) => {
    const error = chrome.runtime.lastError;
    callback(error ? defaults : { ...defaults, ...(result || {}) });
  });
}

function storageSet(items) {
  chrome.storage.local.set(items, () => {
    const error = chrome.runtime.lastError;
    if (error) console.warn("Não foi possível guardar a preferência da aba Acessibilidade.", error);
  });
}

function newReportId() {
  return `a11y-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function initAccessibilityPanel({ root, confirmDialog, downloadFile }) {
  if (!root) return { load() {}, setPopupMode() {}, onOpen() {}, handlePageChanged() {}, handleTabUpdated() {}, handleTabRemoved() {} };
  const $ = (id) => root.querySelector(`#${id}`);
  const els = {
    popupCard: $("a11y-popup-card"), main: $("a11y-main"), pageSelect: $("a11y-page-select"), levelSelect: $("a11y-level-select"),
    live: $("a11y-live"), steps: $("a11y-steps"), meter: $("a11y-meter"), meterBar: $("a11y-meter-bar"),
    progressTitle: $("a11y-progress-title"), progressHint: $("a11y-progress-hint"), noticeTitle: $("a11y-notice-title"),
    errorTitle: $("a11y-error-title"), errorMessage: $("a11y-error-message"), errorDetail: $("a11y-error-detail"),
    errorRules: $("a11y-error-rules"), count: $("a11y-count"), savedTitle: $("a11y-saved-title"),
    views: Object.fromEntries(VIEWS.map((name) => [name, $(`a11y-${name}`)]))
  };

  // Estado compartilhado com os módulos de resultado e de relatórios salvos.
  const ctx = {
    levelId: DEFAULT_LEVEL_ID,
    report: null,
    reportSource: "live",
    stale: false,
    view: () => results.view(),
    announce,
    locateTabId: () => (ctx.reportSource === "live" && Number.isInteger(analyzedTabId) ? analyzedTabId : selectedTabId()),
    showSavedList,
    leaveSavedList,
    openSavedReport,
    closeSavedReport
  };
  let currentView = "empty";
  let viewBeforeSaved = "empty";
  let viewBeforeRun = "empty";
  let liveReport = null;
  let analyzedTabId = null;
  let finishedAt = 0;
  let noticeSeen = false;
  let running = null;
  let runCounter = 0;
  let lastMode = { withReader: true };

  const results = initAccessibilityResults({ root, ctx, downloadFile });
  const saved = initAccessibilitySaved({ root, ctx, confirmDialog });

  function announce(message) {
    // Limpa antes para o leitor anunciar de novo a mesma frase (ex.: dois "Seletor copiado.").
    els.live.textContent = "";
    setTimeout(() => { els.live.textContent = message; }, 30);
  }

  function showView(name) {
    currentView = name;
    VIEWS.forEach((view) => { if (els.views[view]) els.views[view].hidden = view !== name; });
  }

  function selectedTabId() {
    const value = Number(els.pageSelect.value);
    return els.pageSelect.value && Number.isInteger(value) ? value : null;
  }

  function refreshTabs(callback = () => {}) {
    if (!chrome.tabs || typeof chrome.tabs.query !== "function") {
      callback();
      return;
    }
    chrome.tabs.query({}, (tabs) => {
      const webTabs = (tabs || []).filter((tab) => tab && Number.isInteger(tab.id) && /^https?:/i.test(tab.url || ""));
      const current = selectedTabId();
      const keep = webTabs.find((tab) => tab.id === current) || webTabs.find((tab) => tab.active) || webTabs[0];
      els.pageSelect.innerHTML = webTabs.length
        ? webTabs.map((tab) => `<option value="${tab.id}">${escapeHtml(tab.title && tab.title.trim() ? tab.title : "Sem título")} - ${escapeHtml(tab.url)}</option>`).join("")
        : '<option value="">Nenhuma página HTTP(S) aberta</option>';
      els.pageSelect.value = keep ? String(keep.id) : "";
      callback();
    });
  }

  function renderLevels() {
    els.levelSelect.innerHTML = WCAG_LEVELS.map((level) =>
      `<option value="${level.id}">${escapeHtml(level.label)}${level.id === DEFAULT_LEVEL_ID ? " (recomendado)" : ""}</option>`).join("");
    els.levelSelect.value = ctx.levelId;
  }

  // ---------- análise ----------

  function stepsFor(withReader) {
    return (withReader ? ["connect", "tree", "detach", "rules"] : ["rules"]).map((id, index) => ({
      id, state: index === 0 ? "now" : "next", label: STEP_LABELS[id][0]
    }));
  }

  function paintSteps(steps) {
    els.steps.innerHTML = renderSteps(steps);
    const done = steps.filter((step) => step.state === "done").length;
    els.meter.setAttribute("aria-valuemax", String(steps.length));
    els.meter.setAttribute("aria-valuenow", String(done));
    els.meter.setAttribute("aria-valuetext", `Etapa ${Math.min(done + 1, steps.length)} de ${steps.length}`);
    els.meterBar.style.width = `${Math.round(((done + 0.5) / steps.length) * 100)}%`;
  }

  function requestAnalysis(withReader) {
    const tabId = selectedTabId();
    if (!Number.isInteger(tabId)) {
      showError("no-page", null, withReader);
      return;
    }
    if (withReader && !noticeSeen) {
      viewBeforeRun = currentView === "notice" ? viewBeforeRun : currentView;
      showView("notice");
      els.noticeTitle.focus();
      return;
    }
    run(tabId, withReader);
  }

  function run(tabId, withReader) {
    if (running) running.cancel();
    if (currentView !== "progress" && currentView !== "notice") viewBeforeRun = currentView;
    lastMode = { withReader };
    const runId = ++runCounter;
    const steps = stepsFor(withReader);
    const startedAt = Date.now();
    showView("progress");
    els.progressHint.hidden = !withReader;
    paintSteps(steps);
    els.progressTitle.focus();
    announce(withReader ? "Analisando a página com o leitor." : "Analisando a página só com as regras WCAG.");

    const onStep = (id, detail) => {
      if (runId !== runCounter) return;
      const index = steps.findIndex((step) => step.id === id);
      if (index < 0) return;
      steps[index] = { ...steps[index], state: "done", label: STEP_LABELS[id][1] };
      if (id === "tree") steps[index].label = `Árvore de acessibilidade lida: ${treeElementCount(detail)} elementos`;
      if (steps[index + 1]) steps[index + 1] = { ...steps[index + 1], state: "now" };
      paintSteps(steps);
      if (steps[index + 1]) announce(`${steps[index].label}. ${steps[index + 1].label}.`);
    };

    running = startAccessibilityAnalysis({ tabId, withReader, onStep, readerPathsOf: readerPathsFromTree });
    running.promise.then(({ raw, tree }) => {
      if (runId !== runCounter) return;
      running = null;
      ctx.report = buildReport({ raw, tree, id: newReportId(), analyzedAt: new Date().toISOString(), durationMs: Date.now() - startedAt });
      // Os valores dos campos lidos na página só servem para limpar o relatório: descartados aqui.
      raw.secrets = null;
      ctx.reportSource = "live";
      ctx.stale = false;
      liveReport = ctx.report;
      analyzedTabId = tabId;
      finishedAt = Date.now();
      results.reset();
      saved.clearStatus();
      showView("results");
      results.render();
      els.count.focus();
      announce(`Análise concluída. ${els.count.textContent}.`);
    }).catch((error) => {
      if (runId !== runCounter) return;
      running = null;
      if (error && error.kind === "cancelled") return;
      showError(error && ERRORS[error.kind] ? error.kind : "page", error, withReader);
    });
  }

  function stop() {
    if (!running) return;
    running.cancel();
    running = null;
    runCounter += 1;
    showView(viewBeforeRun === "progress" ? "empty" : viewBeforeRun);
    announce("Análise parada. O FakeData desconectou do depurador.");
    focusCurrentView();
  }

  function showError(kind, error, withReader) {
    const info = ERRORS[kind];
    lastMode = { withReader };
    els.errorTitle.textContent = info.title;
    els.errorMessage.textContent = info.message;
    const detail = error && error.message && kind !== "interrupted" ? error.message : "";
    els.errorDetail.textContent = detail ? `Mensagem do Chrome: ${detail}` : "";
    els.errorDetail.hidden = !detail;
    els.errorRules.hidden = !(info.rules && withReader);
    showView("error");
    els.errorTitle.focus();
  }

  function focusCurrentView() {
    const targets = { empty: "#a11y-analyze", results: "#a11y-count", error: "#a11y-error-title", saved: "#a11y-saved-title" };
    const target = targets[currentView] && root.querySelector(targets[currentView]);
    if (target) target.focus();
  }

  // ---------- relatórios salvos (chamados por accessibility-saved.js) ----------

  function showSavedList() {
    if (currentView !== "saved") viewBeforeSaved = currentView;
    showView("saved");
  }

  function leaveSavedList() {
    showView(viewBeforeSaved === "saved" || viewBeforeSaved === "progress" ? "empty" : viewBeforeSaved);
    if (currentView === "results") results.render();
    root.querySelector("#a11y-saved-button").focus();
  }

  function openSavedReport(report) {
    ctx.report = report;
    ctx.reportSource = "saved";
    results.reset();
    saved.clearStatus();
    showView("results");
    results.render();
    els.count.focus();
    announce(`Relatório salvo aberto: ${report.page.title || report.page.url}.`);
  }

  function closeSavedReport({ silent = false } = {}) {
    ctx.report = liveReport;
    ctx.reportSource = "live";
    if (liveReport) {
      showView(currentView === "saved" ? "saved" : "results");
      results.render();
    } else if (currentView !== "saved") {
      showView("empty");
    }
    if (!silent) {
      announce("Relatório salvo fechado.");
      focusCurrentView();
    }
  }

  // Conteúdo da página mudou (mensagem do content script) ou a aba navegou/recarregou.
  function handlePageChanged(tabId) {
    if (!ctx.report || ctx.reportSource !== "live" || running || tabId !== analyzedTabId) return;
    if (Date.now() - finishedAt < STALE_GRACE_MS || ctx.stale) return;
    ctx.stale = true;
    if (currentView === "results") results.render();
    announce("A página mudou desde a análise.");
  }

  // ---------- eventos ----------

  $("a11y-analyze").addEventListener("click", () => requestAnalysis(true));
  $("a11y-analyze-rules").addEventListener("click", () => requestAnalysis(false));
  $("a11y-notice-confirm").addEventListener("click", () => {
    noticeSeen = true;
    storageSet({ [NOTICE_STORAGE_KEY]: true });
    requestAnalysis(true);
  });
  $("a11y-notice-rules").addEventListener("click", () => requestAnalysis(false));
  $("a11y-stop").addEventListener("click", stop);
  $("a11y-error-retry").addEventListener("click", () => requestAnalysis(lastMode.withReader));
  els.errorRules.addEventListener("click", () => requestAnalysis(false));
  $("a11y-reanalyze").addEventListener("click", () => requestAnalysis(ctx.report ? ctx.report.withReader : true));
  $("a11y-stale-reanalyze").addEventListener("click", () => requestAnalysis(ctx.report ? ctx.report.withReader : true));
  root.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("[data-a11y-analyze-reader]")) requestAnalysis(true);
  });
  els.levelSelect.addEventListener("change", () => {
    ctx.levelId = findLevel(els.levelSelect.value).id;
    storageSet({ [LEVEL_STORAGE_KEY]: ctx.levelId });
    if (currentView === "results") results.render();
    announce(`Mostrando ${findLevel(ctx.levelId).label}.`);
  });

  // Painel, aba ou popup fechado no meio da leitura: desconecta o depurador na hora, para a
  // faixa do Chrome não ficar presa na página.
  window.addEventListener("pagehide", () => {
    if (!running) return;
    running.cancel();
    running = null;
    runCounter += 1;
  });

  // Popup: só o cartão; a análise roda no painel lateral ou numa aba.
  $("a11y-open-sidepanel").addEventListener("click", () => {
    if (chrome.storage && chrome.storage.session) chrome.storage.session.set({ [OPEN_TAB_SESSION_KEY]: "accessibility" }, () => void chrome.runtime.lastError);
    Promise.resolve(chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT })).catch((error) => {
      console.error("Não foi possível abrir o painel lateral.", error);
    });
    window.close();
  });
  $("a11y-open-tab").addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/popup.html?view=tab&tab=accessibility") }, () => void chrome.runtime.lastError);
    window.close();
  });

  return {
    load(callback = () => {}) {
      storageGet({ [LEVEL_STORAGE_KEY]: DEFAULT_LEVEL_ID, [NOTICE_STORAGE_KEY]: false }, (stored) => {
        ctx.levelId = findLevel(stored[LEVEL_STORAGE_KEY]).id;
        noticeSeen = stored[NOTICE_STORAGE_KEY] === true;
        renderLevels();
        refreshTabs();
        saved.refresh(callback);
      });
    },
    setPopupMode(isPopup) {
      els.popupCard.hidden = !isPopup;
      els.main.hidden = isPopup;
    },
    onOpen() {
      refreshTabs();
      saved.refresh();
    },
    handlePageChanged,
    handleTabUpdated(tabId, changeInfo) {
      if (!changeInfo || (!changeInfo.url && changeInfo.status !== "complete" && !changeInfo.title)) return;
      refreshTabs();
      if (changeInfo.url || changeInfo.status === "complete") handlePageChanged(tabId);
    },
    handleTabRemoved() {
      refreshTabs();
    }
  };
}
