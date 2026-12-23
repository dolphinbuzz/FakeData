// Aba Performance, parte Página (ADR 022): escolha da página, medição só no clique (com ou sem
// recarregar), progresso com Parar, erros, INP ao vivo e o cartão do popup. O resultado e as
// medições salvas ficam em performance-results.js e performance-saved.js.
import { escapeHtml } from "../domain/html-utils.js";
import { CPU_RATES, NETWORKS, buildReport, isSimulated, summarize, withInteraction } from "../domain/perf-analysis.js";
import { formatMetric, rateMetric } from "../domain/perf-metrics.js";
import { checkTypedContent, recoverFromCrash, showTab, startMeasurement, watchInteractions } from "../services/performance-measurer.js";
import { OPEN_TAB_SESSION_KEY } from "./accessibility-panel.js";
import { renderSteps } from "./performance-render.js";
import { initPerformanceResults } from "./performance-results.js";
import { initPerformanceSaved } from "./performance-saved.js";

const VIEWS = ["empty", "progress", "error", "results", "saved", "compare"];
const NO_SIMULATION = Object.freeze({ network: "off", cpu: 1 });

const ERRORS = Object.freeze({
  "no-page": { title: "Nenhuma página para medir", messages: ["Abra o site que você está testando numa aba e escolha a página acima."], retry: "Tentar de novo" },
  page: { title: "Esta página não pode ser medida", messages: ["O Chrome não deixa extensões lerem páginas internas, a Chrome Web Store nem outras extensões.", "Abra o site que você está testando."], retry: "Tentar de novo" },
  outdated: { title: "Recarregue a extensão", messages: ["O FakeData foi atualizado, mas o Chrome ainda usa as permissões da versão anterior.", "Abra chrome://extensions, clique em Recarregar no cartão do FakeData, recarregue a página testada e meça de novo."], retry: "Tentar de novo" },
  hidden: { title: "A medição não valeu", messages: ["A página ficou em segundo plano durante o carregamento, e o Chrome atrasou o desenho da tela.", "Deixe a aba visível e meça de novo."], retry: "Medir de novo", reload: true },
  timeout: { title: "A página não terminou de carregar", messages: ["Esperei 2 minutos. A página pode estar presa num arquivo que não responde ou esperando você confirmar a recarga.", "A medição foi descartada."], retry: "Medir de novo" },
  closed: { title: "A aba foi fechada", messages: ["A medição parou antes do fim e nenhum resultado parcial foi guardado."], retry: "Medir de novo" },
  attach: { title: "Não deu para ligar a simulação", messages: ["O Chrome não deixou o FakeData depurar esta aba. Isso acontece quando o DevTools ou outra extensão já está depurando a página.", "Feche o DevTools e tente de novo, ou meça sem simulação."], retry: "Tentar de novo", plain: true },
  interrupted: { title: "Medição interrompida", messages: ["Alguém clicou em Cancelar na faixa do Chrome. A rede e o processador voltaram ao normal e nenhum resultado parcial foi guardado."], retry: "Medir de novo", plain: true }
});

const newId = () => `perf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const isWeb = (tab) => /^https?:/i.test(tab.url || "");

// Sem a permissão "tabs", o Chrome não informa o endereço das páginas internas (chrome://).
function tabLabel(tab) {
  if (!isWeb(tab)) return "Página interna do navegador";
  return `${tab.title && tab.title.trim() ? tab.title : "Sem título"}, ${new URL(tab.url).host}`;
}

const noPanel = { load() {}, setPopupMode() {}, onOpen() {}, isMeasuring: () => false, handleTabsChanged() {} };

export function initPerformancePanel({ root, confirmDialog, downloadFile, onMeasured = () => {} }) {
  if (!root) return noPanel;
  const $ = (id) => root.querySelector(`#${id}`);
  const els = {
    pageSelect: $("perf-page-select"), context: $("perf-context"), nav: $("perf-nav"), back: $("perf-results-back"),
    runs: $("perf-runs"), network: $("perf-network"), cpu: $("perf-cpu"), live: $("perf-live"), steps: $("perf-steps"),
    meter: $("perf-meter"), meterBar: $("perf-meter-bar"), progressTitle: $("perf-progress-title"), progressBanner: $("perf-progress-banner"),
    errorTitle: $("perf-error-title"), errorMessage: $("perf-error-message"), errorRetry: $("perf-error-retry"), errorPlain: $("perf-error-plain"),
    views: Object.fromEntries(VIEWS.map((name) => [name, $(`perf-${name}`)]))
  };

  // Estado compartilhado com o resultado e com as medições salvas.
  const ctx = { report: null, reportSource: "live", watching: false, announce, showView, showSaved, leaveSaved, openSavedReport, locateTabId };
  let currentView = "empty";
  let viewBeforeSaved = "empty";
  let tabs = [];
  let pickedByPerson = false;
  let liveReport = null;
  let measuredTabId = null;
  let running = null;
  let closePort = () => {};
  let lastRequest = { mode: "reload", simulation: NO_SIMULATION };

  const results = initPerformanceResults({ root, ctx, downloadFile });
  const saved = initPerformanceSaved({ root, ctx, confirmDialog });

  function announce(message) {
    // Limpa antes, para o leitor repetir a mesma frase.
    els.live.textContent = "";
    setTimeout(() => { els.live.textContent = message; }, 30);
  }

  // O INP só é acompanhado com o resultado da medição na tela.
  function stopWatching() {
    closePort();
    closePort = () => {};
    ctx.watching = false;
  }

  function showView(name) {
    if (name !== "results") stopWatching();
    currentView = name;
    VIEWS.forEach((view) => { els.views[view].hidden = view !== name; });
    els.context.hidden = name === "saved" || name === "compare";
    els.nav.hidden = name !== "empty" && name !== "results";
    els.back.hidden = name !== "results";
  }

  // ---------- página escolhida ----------

  function selectedTab() {
    return tabs.find((tab) => String(tab.id) === els.pageSelect.value) || null;
  }

  function locateTabId() {
    if (ctx.reportSource === "live" && Number.isInteger(measuredTabId)) return measuredTabId;
    const tab = selectedTab();
    return tab ? tab.id : null;
  }

  function paintTabs(all, active) {
    const own = chrome.runtime.getURL("");
    const usable = (tab) => tab && Number.isInteger(tab.id) && !(tab.url || "").startsWith(own);
    // Página interna do Chrome só entra se for a que está aberta: a tela explica por que não dá.
    tabs = all.filter((tab) => usable(tab) && (isWeb(tab) || (active && tab.id === active.id)));
    const keep = pickedByPerson ? tabs.find((tab) => String(tab.id) === els.pageSelect.value) : null;
    const recent = tabs.filter(isWeb).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
    const chosen = keep || (active && tabs.find((tab) => tab.id === active.id)) || recent[0];
    els.pageSelect.innerHTML = tabs.length
      ? tabs.map((tab) => `<option value="${tab.id}">${escapeHtml(tabLabel(tab))}</option>`).join("")
      : '<option value="">Nenhuma página aberta</option>';
    els.pageSelect.value = chosen ? String(chosen.id) : "";
  }

  function refreshTabs() {
    if (!chrome.tabs || typeof chrome.tabs.query !== "function") return;
    chrome.tabs.query({ active: true, currentWindow: true }, (active) => {
      void chrome.runtime.lastError;
      chrome.tabs.query({}, (all) => {
        void chrome.runtime.lastError;
        paintTabs(all || [], (active || []).find((tab) => tab.active !== false));
      });
    });
  }

  // ---------- medição ----------

  function chosenSimulation() {
    return { network: els.network.value, cpu: Number(els.cpu.value) };
  }

  function paintSteps(steps) {
    const done = steps.filter((step) => step.state === "done").length;
    els.steps.innerHTML = renderSteps(steps);
    els.meter.setAttribute("aria-valuemax", String(steps.length));
    els.meter.setAttribute("aria-valuenow", String(done));
    els.meter.setAttribute("aria-valuetext", `Medição ${Math.min(done + 1, steps.length)} de ${steps.length}`);
    els.meterBar.style.width = `${Math.round((done + 0.4) / steps.length * 100)}%`;
  }

  async function request({ mode, simulation }) {
    lastRequest = { mode, simulation };
    const tab = selectedTab();
    if (!tab) {
      showError("no-page");
      return;
    }
    if (running) return;
    const typed = mode === "reload" && isWeb(tab) ? await checkTypedContent(tab.id) : "no";
    if (typed !== "no") {
      const confirmed = await confirmDialog({
        title: "Recarregar a página?",
        message: typed === "yes"
          ? "Há campos ou textos preenchidos nela. Recarregar apaga o que você digitou."
          : "Não deu para conferir se há algo digitado nela. Recarregar apaga o que você digitou.",
        confirmLabel: "Recarregar e medir",
        returnFocusTo: $("perf-measure")
      });
      if (!confirmed) return;
    }
    // Outro clique pode ter começado uma medição durante a conferência.
    if (!running) run(tab, mode, simulation);
  }

  function run(tab, mode, simulation) {
    const total = mode === "reload" ? Number(els.runs.value) : 1;
    const steps = Array.from({ length: total }, () => ({ state: "next", text: "" }));
    const previousView = currentView === "results" ? "results" : "empty";
    const onStep = ({ state, run: number, sample }) => {
      const loading = state === "loading";
      steps[number - 1] = loading
        ? { state: "now", text: mode === "reload" ? "carregando a página" : "lendo a página" }
        : { state: "done", text: sample.metrics.lcp === null ? "sem LCP" : `LCP em ${formatMetric("lcp", sample.metrics.lcp)}` };
      paintSteps(steps);
      if (loading && total > 1) announce(`Medição ${number} de ${total}.`);
    };
    paintSteps(steps);
    els.progressBanner.hidden = !(mode === "reload" && isSimulated(simulation));
    showView("progress");
    els.progressTitle.focus();
    const measurement = startMeasurement({ tabId: tab.id, url: tab.url, mode, runs: total, simulation, onStep });
    running = { measurement, tabId: tab.id, previousView };
    measurement.promise.then((samples) => {
      if (!running || running.measurement !== measurement) return;
      finish(tab.id);
      const effective = mode === "reload" ? simulation : NO_SIMULATION;
      showResult(buildReport(samples, { id: newId(), measuredAt: new Date().toISOString(), mode, simulation: effective }), tab.id);
    }).catch((error) => {
      if (!running || running.measurement !== measurement) return;
      finish(tab.id);
      showError(ERRORS[error.kind] ? error.kind : "page");
    });
  }

  function finish(tabId) {
    running = null;
    // Na aba da extensão, a página medida veio para a frente: volta para o resultado.
    if (document.documentElement.dataset.view === "tab") {
      chrome.tabs.getCurrent((own) => {
        void chrome.runtime.lastError;
        if (own) showTab(own.id);
      });
    }
    onMeasured(tabId);
  }

  function showResult(report, tabId) {
    liveReport = report;
    measuredTabId = tabId;
    ctx.report = report;
    ctx.reportSource = "live";
    saved.resetSaveState();
    closePort = watchInteractions(tabId, handleInteraction);
    ctx.watching = true;
    showView("results");
    results.render();
    focusView();
    announce(`Medição concluída. ${summarize(report).title}. LCP ${formatMetric("lcp", report.metrics.lcp)}.`);
  }

  function handleInteraction(inp) {
    const before = rateMetric("inp", liveReport.metrics.inp);
    liveReport = withInteraction(liveReport, inp);
    if (ctx.reportSource !== "live") return;
    ctx.report = liveReport;
    saved.resetSaveState();
    if (currentView === "results") results.renderScores(liveReport);
    if (rateMetric("inp", inp.value) !== before) announce(`INP de ${formatMetric("inp", inp.value)}.`);
  }

  function stop() {
    if (!running) return;
    const { measurement, previousView, tabId } = running;
    finish(tabId);
    measurement.cancel();
    showView(previousView);
    focusView();
    announce("Medição parada. A página voltou ao normal.");
  }

  function showError(kind) {
    const info = ERRORS[kind];
    els.errorTitle.textContent = info.title;
    els.errorMessage.innerHTML = info.messages.map((message) => `<p>${escapeHtml(message)}</p>`).join("");
    els.errorRetry.textContent = info.retry;
    els.errorPlain.hidden = !info.plain;
    if (info.reload) lastRequest = { ...lastRequest, mode: "reload" };
    showView("error");
    els.errorTitle.focus();
  }

  function focusView() {
    const target = $({ empty: "perf-measure", results: "perf-result-title", saved: "perf-saved-title", error: "perf-error-title" }[currentView]);
    if (target) target.focus();
  }

  // ---------- medições salvas (chamado por performance-saved.js) ----------

  function showSaved() {
    if (currentView === "empty" || currentView === "results") viewBeforeSaved = currentView;
    showView("saved");
  }

  function leaveSaved() {
    ctx.report = liveReport;
    ctx.reportSource = "live";
    showView(viewBeforeSaved === "results" && liveReport ? "results" : "empty");
    if (currentView === "results") results.render();
    $("perf-saved-button").focus();
  }

  function openSavedReport(report) {
    ctx.report = report;
    ctx.reportSource = "saved";
    saved.resetSaveState();
    showView("results");
    results.render();
    focusView();
  }

  function leaveResults() {
    if (ctx.reportSource === "saved") {
      ctx.report = liveReport;
      ctx.reportSource = "live";
      showView("saved");
    } else {
      showView("empty");
    }
    focusView();
  }

  // ---------- eventos ----------

  const option = ({ id, label }) => `<option value="${id}">${label}</option>`;
  els.network.innerHTML = NETWORKS.map(option).join("");
  els.cpu.innerHTML = CPU_RATES.map(option).join("");

  $("perf-measure").addEventListener("click", () => request({ mode: "reload", simulation: chosenSimulation() }));
  $("perf-analyze").addEventListener("click", () => request({ mode: "current", simulation: NO_SIMULATION }));
  $("perf-again").addEventListener("click", () => request({ mode: "reload", simulation: chosenSimulation() }));
  $("perf-stop").addEventListener("click", stop);
  els.errorRetry.addEventListener("click", () => request(lastRequest));
  els.errorPlain.addEventListener("click", () => {
    els.network.value = "off";
    els.cpu.value = "1";
    request({ mode: "reload", simulation: NO_SIMULATION });
  });
  els.back.addEventListener("click", leaveResults);
  els.pageSelect.addEventListener("change", () => {
    pickedByPerson = true;
    if (currentView === "error") {
      showView("empty");
      els.pageSelect.focus();
    }
  });

  // Painel fechado no meio: desliga a simulação e a coleta nesta mesma volta do evento.
  window.addEventListener("pagehide", () => {
    if (running) running.measurement.cancel();
    running = null;
    stopWatching();
  });

  // Popup: só o cartão; a medição roda no painel lateral ou numa aba.
  $("perf-open-sidepanel").addEventListener("click", () => {
    if (chrome.storage && chrome.storage.session) chrome.storage.session.set({ [OPEN_TAB_SESSION_KEY]: "performance" }, () => void chrome.runtime.lastError);
    Promise.resolve(chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT })).catch(() => {});
    window.close();
  });
  $("perf-open-tab").addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/popup.html?view=tab&tab=performance") }, () => void chrome.runtime.lastError);
    window.close();
  });

  return {
    load() {
      recoverFromCrash();
      refreshTabs();
      saved.refresh();
    },
    setPopupMode(isPopup) {
      $("perf-popup-card").hidden = !isPopup;
      $("perf-main").hidden = isPopup;
    },
    onOpen() {
      refreshTabs();
      saved.refresh();
    },
    // Durante a medição ninguém mais pode mexer na página medida.
    isMeasuring: (tabId) => Boolean(running) && (tabId === undefined || running.tabId === tabId),
    handleTabsChanged() {
      if (!running) refreshTabs();
    }
  };
}
