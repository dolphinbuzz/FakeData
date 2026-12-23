// Resultado da análise na aba Acessibilidade: filtros, lista de problemas, detalhe, "O que o
// leitor diz", Localizar, Copiar seletor e exportações. Recebe o relatório pronto do painel.
import { ACTIONS } from "../messages.js";
import { sendMessageToTab } from "../services/tabs-service.js";
import { SEVERITIES, countBySeverity, filterIssues, rulesChecked, totals } from "../domain/a11y-issues.js";
import { findLevel } from "../domain/a11y-levels.js";
import { spokenText } from "../domain/a11y-reader.js";
import {
  exportFilename,
  formatAnalyzedAt,
  reportSummaryMarkdown,
  reportToCsv,
  reportToHtml,
  reportToJson,
  reportToMarkdown,
  reportWarnings
} from "../domain/a11y-report.js";
import {
  renderDetail,
  renderFilters,
  renderIssueGroups,
  renderNoIssues,
  renderNoMatches,
  renderReaderRows,
  renderReaderTools,
  renderReaderUnavailable
} from "./accessibility-render.js";
import { initActionMenu } from "./action-menu.js";

export const ALL_SEVERITIES = SEVERITIES.map((severity) => severity.id);

const EXPORTS = Object.freeze({
  markdown: { label: "Markdown", extension: "md", mime: "text/markdown;charset=utf-8", build: reportToMarkdown },
  csv: { label: "CSV", extension: "csv", mime: "text/csv;charset=utf-8", build: reportToCsv },
  json: { label: "JSON", extension: "json", mime: "application/json", build: reportToJson },
  html: { label: "HTML", extension: "html", mime: "text/html;charset=utf-8", build: reportToHtml }
});

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

function durationText(ms) {
  if (!Number.isFinite(ms)) return "";
  return `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
}

function clockOf(iso) {
  const text = formatAnalyzedAt(iso);
  return text ? text.split(" às ")[1] : "";
}

export function initAccessibilityResults({ root, ctx, downloadFile }) {
  const $ = (id) => root.querySelector(`#${id}`);
  const els = {
    filters: $("a11y-filters"), issues: $("a11y-issues"), reader: $("a11y-reader"), count: $("a11y-count"),
    status: $("a11y-status"), issuesCount: $("a11y-issues-count"), tabIssues: $("a11y-tab-issues"), tabReader: $("a11y-tab-reader"),
    issuesPanel: $("a11y-issues-panel"), readerPanel: $("a11y-reader-panel"), stale: $("a11y-stale"), staleText: $("a11y-stale-text"),
    savedBanner: $("a11y-saved-banner"), savedBannerText: $("a11y-saved-banner-text"), save: $("a11y-save"),
    optionsButton: $("a11y-options-button"), optionsMenu: $("a11y-options-menu"), warning: $("a11y-report-warning")
  };
  const ui = { severities: new Set(ALL_SEVERITIES), showBestPractices: true, subtab: "issues", selectedKey: null, readerMode: "reading", onlyProblems: false };
  initActionMenu(els.optionsButton, els.optionsMenu);

  const view = () => ({ levelId: ctx.levelId, severities: [...ui.severities], showBestPractices: ui.showBestPractices });
  const isWide = () => document.documentElement.dataset.view === "tab";

  function spokenMap(report) {
    const map = new Map();
    const rows = report.reader ? [...report.reader.reading, ...report.reader.tab] : [];
    rows.forEach((row) => { if (row.selector && !map.has(row.selector)) map.set(row.selector, spokenText(row)); });
    return map;
  }

  function renderToolbar(report, visible) {
    const confirmed = visible.filter((issue) => issue.severity !== "review");
    const review = visible.length - confirmed.length;
    const sum = totals(confirmed);
    els.count.innerHTML = `<b>${plural(sum.issues, "problema", "problemas")}</b> em ${plural(sum.elements, "elemento", "elementos")}${review ? `, ${plural(review, "item", "itens")} para conferir` : ""}`;
    els.issuesCount.textContent = String(visible.length);
    const source = ctx.reportSource === "saved";
    els.status.textContent = source
      ? `Analisada em ${formatAnalyzedAt(report.analyzedAt)}${report.withReader ? "" : ", só com as regras WCAG"}.`
      : `Analisada às ${clockOf(report.analyzedAt)}, em ${durationText(report.durationMs)}${report.withReader ? "" : ", só com as regras WCAG"}. Nada saiu do seu navegador.`;
    const warnings = reportWarnings(report);
    els.warning.textContent = warnings.join(" ");
    els.warning.hidden = !warnings.length;
    els.save.hidden = source;
    els.savedBanner.hidden = !source;
    if (source) els.savedBannerText.textContent = `Relatório salvo: ${report.page.title || report.page.url}, ${formatAnalyzedAt(report.analyzedAt)}.`;
    els.stale.hidden = !(ctx.stale && !source);
    if (ctx.stale) els.staleText.textContent = `A página mudou desde a análise das ${clockOf(report.analyzedAt)}.`;
  }

  function renderIssues(report, visible) {
    const inLevel = filterIssues(report.issues, { levelId: ctx.levelId, severities: ALL_SEVERITIES, showBestPractices: true });
    const counted = filterIssues(report.issues, { levelId: ctx.levelId, severities: ALL_SEVERITIES, showBestPractices: ui.showBestPractices });
    els.filters.innerHTML = renderFilters({
      counts: countBySeverity(counted),
      severities: [...ui.severities],
      showBestPractices: ui.showBestPractices,
      bestPracticeCount: inLevel.filter((issue) => issue.kind === "best-practice").length
    });
    if (!inLevel.length) {
      els.issues.innerHTML = renderNoIssues({
        rulesCount: rulesChecked(report.rules, ctx.levelId, ui.showBestPractices),
        levelLabel: findLevel(ctx.levelId).label,
        durationText: durationText(report.durationMs),
        withReader: Boolean(report.reader)
      });
      return;
    }
    if (!visible.length) {
      els.issues.innerHTML = renderNoMatches();
      return;
    }
    let selected = visible.find((issue) => issue.key === ui.selectedKey) || null;
    if (isWide() && !selected) selected = visible[0];
    ui.selectedKey = selected ? selected.key : null;
    const detail = selected ? renderDetail(selected, { spoken: spokenMap(report), showBack: !isWide() }) : "";
    if (isWide()) {
      els.issues.innerHTML = `<div class="a11y-split"><div class="a11y-split-list">${renderIssueGroups(visible, ui.selectedKey)}</div>${detail}</div>`;
    } else {
      els.issues.innerHTML = selected ? detail : renderIssueGroups(visible);
    }
  }

  function renderReader(report) {
    if (!report.reader) {
      els.reader.innerHTML = renderReaderUnavailable();
      return;
    }
    const rows = ui.readerMode === "tab" ? report.reader.tab : report.reader.reading;
    els.reader.innerHTML = renderReaderTools({ mode: ui.readerMode, onlyProblems: ui.onlyProblems }) + renderReaderRows(rows, { onlyProblems: ui.onlyProblems });
  }

  function render() {
    const report = ctx.report;
    if (!report) return;
    const visible = filterIssues(report.issues, view());
    renderToolbar(report, visible);
    const onIssues = ui.subtab === "issues";
    els.tabIssues.classList.toggle("active", onIssues);
    els.tabReader.classList.toggle("active", !onIssues);
    els.tabIssues.setAttribute("aria-selected", String(onIssues));
    els.tabReader.setAttribute("aria-selected", String(!onIssues));
    els.tabIssues.tabIndex = onIssues ? 0 : -1;
    els.tabReader.tabIndex = onIssues ? -1 : 0;
    els.issuesPanel.hidden = !onIssues;
    els.readerPanel.hidden = onIssues;
    renderIssues(report, visible);
    renderReader(report);
  }

  function focusIn(container, selector) {
    const target = container.querySelector(selector);
    if (target) target.focus();
  }

  function selectSubtab(name, { focus = false } = {}) {
    ui.subtab = name;
    render();
    if (focus) (name === "issues" ? els.tabIssues : els.tabReader).focus();
  }

  function locate(selector) {
    const tabId = ctx.locateTabId();
    if (!Number.isInteger(tabId)) {
      ctx.announce("Nenhuma página aberta para localizar o elemento.");
      return;
    }
    sendMessageToTab(tabId, { action: ACTIONS.HIGHLIGHT_FIELD, selector }, (response, error) => {
      ctx.announce(!error && response && response.highlighted
        ? "Destacado na página com o marca-texto."
        : "Não achei esse elemento na página. Ela pode ter mudado: analise de novo.");
    }, true);
  }

  async function copy(text, okMessage, failMessage) {
    try {
      await navigator.clipboard.writeText(text);
      ctx.announce(okMessage);
    } catch (_error) {
      ctx.announce(failMessage);
    }
  }

  function exportAs(format) {
    const kind = EXPORTS[format];
    if (!kind || !ctx.report) return;
    downloadFile(kind.build(ctx.report, view()), exportFilename(ctx.report, kind.extension), kind.mime);
    ctx.announce([`Relatório em ${kind.label} exportado.`, ...reportWarnings(ctx.report)].join(" "));
  }

  root.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || !ctx.report) return;
    const chip = target.closest("[data-a11y-severity]");
    if (chip) {
      const id = chip.dataset.a11ySeverity;
      if (ui.severities.has(id)) ui.severities.delete(id);
      else ui.severities.add(id);
      render();
      focusIn(els.filters, `[data-a11y-severity="${id}"]`);
      return;
    }
    if (target.closest("[data-a11y-best-practice]")) {
      ui.showBestPractices = !ui.showBestPractices;
      render();
      focusIn(els.filters, "[data-a11y-best-practice]");
      return;
    }
    const issueButton = target.closest("[data-a11y-issue]");
    if (issueButton) {
      ui.selectedKey = issueButton.dataset.a11yIssue;
      render();
      focusIn(els.issues, "#a11y-detail-title");
      return;
    }
    if (target.closest("[data-a11y-back]")) {
      const key = ui.selectedKey;
      ui.selectedKey = null;
      render();
      const back = [...els.issues.querySelectorAll("[data-a11y-issue]")].find((button) => button.dataset.a11yIssue === key);
      if (back) back.focus();
      return;
    }
    const locateButton = target.closest("[data-a11y-locate]");
    if (locateButton) {
      locate(locateButton.dataset.a11yLocate);
      return;
    }
    const copyButton = target.closest("[data-a11y-copy]");
    if (copyButton) {
      copy(copyButton.dataset.a11yCopy, "Seletor copiado.", "Não deu para copiar o seletor.");
      return;
    }
    const order = target.closest("[data-a11y-order]");
    if (order) {
      ui.readerMode = order.dataset.a11yOrder;
      render();
      focusIn(els.reader, `[data-a11y-order="${ui.readerMode}"]`);
      return;
    }
    if (target.closest("[data-a11y-open-reader]")) {
      selectSubtab("reader", { focus: true });
      return;
    }
    const exportButton = target.closest("[data-a11y-export]");
    if (exportButton) {
      exportAs(exportButton.dataset.a11yExport);
      return;
    }
    if (target.closest("#a11y-copy-summary")) copy(reportSummaryMarkdown(ctx.report, view()), "Resumo copiado.", "Não deu para copiar o resumo.");
  });

  root.addEventListener("change", (event) => {
    if (!(event.target instanceof Element) || !event.target.matches("[data-a11y-only-problems]")) return;
    ui.onlyProblems = event.target.checked;
    render();
    focusIn(els.reader, "[data-a11y-only-problems]");
  });

  els.tabIssues.addEventListener("click", () => selectSubtab("issues"));
  els.tabReader.addEventListener("click", () => selectSubtab("reader"));
  // Setas, Home e End entre as duas subabas (padrão de abas do WAI-ARIA).
  [els.tabIssues, els.tabReader].forEach((tab) => tab.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "issues" : event.key === "End" ? "reader" : (ui.subtab === "issues" ? "reader" : "issues");
    selectSubtab(next, { focus: true });
  }));

  return {
    render,
    view,
    // Relatório novo: volta para a lista, sem detalhe aberto. Os filtros continuam.
    reset() {
      ui.selectedKey = null;
      ui.subtab = "issues";
    }
  };
}
