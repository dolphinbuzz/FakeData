// Resultado da medição na aba Performance: conclusão, medidas, o que mais pesa, gráficos,
// Localizar, Copiar seletor e exportações. Recebe o relatório pronto do painel.
import { ACTIONS } from "../messages.js";
import { sendMessageToTab } from "../services/tabs-service.js";
import { conditionNotes, exportFilename, formatMeasuredAt, reportSummaryMarkdown, reportToCsv, reportToHtml, reportToJson, reportToMarkdown } from "../domain/perf-report.js";
import { renderFacts, renderFindings, renderMetrics, renderNotes, renderRuns, renderSummary } from "./performance-render.js";
import { initPlotReading, renderTimeline, renderWeight } from "./performance-charts.js";
import { initActionMenu } from "./action-menu.js";

const EXPORTS = Object.freeze({
  markdown: { label: "Markdown", extension: "md", mime: "text/markdown;charset=utf-8", build: reportToMarkdown },
  csv: { label: "CSV", extension: "csv", mime: "text/csv;charset=utf-8", build: reportToCsv },
  json: { label: "JSON", extension: "json", mime: "application/json", build: reportToJson },
  html: { label: "HTML", extension: "html", mime: "text/html;charset=utf-8", build: reportToHtml }
});

export function initPerformanceResults({ root, ctx, downloadFile }) {
  const $ = (id) => root.querySelector(`#${id}`);
  const els = { count: $("perf-count"), summary: $("perf-summary"), body: $("perf-result-body"), save: $("perf-save") };
  initActionMenu($("perf-export-button"), $("perf-export-menu"));
  initPlotReading(root);

  const isLive = () => ctx.reportSource === "live";

  function countText(report) {
    const time = isLive() ? `às ${formatMeasuredAt(report.measuredAt).split(" às ")[1]}` : `em ${formatMeasuredAt(report.measuredAt)}`;
    if (report.mode !== "reload") return `Uma medição, do carregamento que já aconteceu, ${time}`;
    const runs = report.runMetrics.length;
    return `${runs === 1 ? "Uma medição" : `Mediana de ${runs} medições`}, ${time}`;
  }

  // Só o que o INP muda: não mexe no que está aberto nem no foco.
  function renderScores(report) {
    els.summary.innerHTML = renderSummary(report);
    root.querySelector("#perf-metrics").innerHTML = renderMetrics(report, { live: ctx.watching });
  }

  function render() {
    const report = ctx.report;
    if (!report) return;
    const wide = document.documentElement.dataset.view === "tab";
    const scores = `<section class="perf-card" aria-label="Medidas"><ul id="perf-metrics" class="perf-metrics" qa-selector="performance-list-metrics"></ul>` +
      `<dl class="perf-facts">${renderFacts(report)}</dl>${renderRuns(report)}</section>${renderNotes(conditionNotes(report))}`;
    const [findings, timeline, weight] = [renderFindings(report.findings), renderTimeline(report.timeline), renderWeight(report.weight)];
    els.count.textContent = countText(report);
    els.save.hidden = !isLive();
    els.body.innerHTML = wide
      ? `<div>${scores}${weight}</div><div>${timeline}${findings}</div>`
      : `<div>${scores}</div><div>${findings}${timeline}${weight}</div>`;
    renderScores(report);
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
        : "Não achei esse elemento na página. Ela pode ter mudado: meça de novo.");
    }, true);
  }

  async function copy(text, done, failed) {
    try {
      await navigator.clipboard.writeText(text);
      ctx.announce(done);
    } catch {
      ctx.announce(failed);
    }
  }

  root.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || !ctx.report) return;
    const locateButton = target.closest("[data-perf-locate]");
    if (locateButton) locate(locateButton.dataset.perfLocate);
    const copyButton = target.closest("[data-perf-copy]");
    if (copyButton) copy(copyButton.dataset.perfCopy, "Seletor copiado.", "Não deu para copiar o seletor.");
    const exportButton = target.closest("[data-perf-export]");
    if (exportButton) {
      const kind = EXPORTS[exportButton.dataset.perfExport];
      downloadFile(kind.build(ctx.report), exportFilename(ctx.report, kind.extension), kind.mime);
      ctx.announce(`Medição exportada em ${kind.label}.`);
    }
    if (target.closest("#perf-copy-summary")) copy(reportSummaryMarkdown(ctx.report), "Resumo copiado.", "Não deu para copiar o resumo.");
  });

  return { render, renderScores };
}
