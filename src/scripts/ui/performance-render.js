// HTML da aba Performance montado em string: progresso, conclusão, medidas, o que mais pesa,
// lista de medições salvas e comparação. Todo texto dinâmico passa por escapeHtml.
import { escapeHtml } from "../domain/html-utils.js";
import { qaSelectorAttr } from "../domain/qa-selector.js";
import { METRICS, RATING_LABELS, bandPosition, formatCount, formatBytes, formatMetric, formatMs, isMeasured, plural, rateMetric } from "../domain/perf-metrics.js";
import { summarize } from "../domain/perf-analysis.js";
import { MACHINE_NOTE, formatMeasuredAt } from "../domain/perf-report.js";
import { ICONS, ratingIcon } from "./performance-icons.js";

const h = escapeHtml;

export function renderSteps(steps) {
  return steps.map((step, index) =>
    `<li class="perf-step is-${step.state}"${qaSelectorAttr("performance-item-step")}>${ICONS[step.state]}<span>${index + 1}ª medição${step.text ? `: ${h(step.text)}` : ""}</span></li>`).join("");
}

export function renderSummary(report) {
  const { rating, title, detail } = summarize(report);
  return `<div class="perf-summary">${ratingIcon(rating)}<div><h3 id="perf-result-title" class="perf-heading" tabindex="-1"${qaSelectorAttr("performance-text-result-title")}>${h(title)}</h3>` +
    `<p class="perf-muted"${qaSelectorAttr("performance-text-result-detail")}>${h(detail)}</p></div></div>`;
}

function metricBand(metric, value, rating) {
  const active = { good: 0, needs: 1, poor: 2 }[rating];
  return `<span class="perf-band is-${rating}" aria-hidden="true">${[0, 1, 2].map((index) => `<i${index === active ? ' class="is-on"' : ""}></i>`).join("")}` +
    `<b style="left:${(bandPosition(metric, value) * 100).toFixed(1)}%"></b></span>` +
    `<span class="perf-band-limits" aria-hidden="true"><span>${metric.limits[0]}</span><span>${metric.limits[1]}</span></span>`;
}

function missingText(metric, live) {
  if (metric.id !== "inp") return "O navegador não informou esta medida neste carregamento.";
  return live ? "Clique ou digite na página: o INP mede essa reação e aparece aqui na hora." : "Ninguém interagiu com a página durante a medição.";
}

function metricItem(metric, value, live) {
  const rating = rateMetric(metric.id, value);
  const measured = isMeasured(value);
  const missing = metric.id === "inp" && live ? "Falta interagir" : "Não medido";
  return `<li class="perf-metric"${qaSelectorAttr("performance-item-metric", metric.id)}><span class="perf-metric-name">${metric.short}<small>${metric.description}</small></span>` +
    `<span class="perf-metric-value">${measured ? formatMetric(metric.id, value) : missing}<small>${ratingIcon(rating)}${RATING_LABELS[rating]}</small></span>` +
    (measured ? metricBand(metric, value, rating) : `<span class="perf-metric-missing">${missingText(metric, live)}</span>`) + "</li>";
}

export function renderMetrics(report, { live }) {
  return METRICS.map((metric) => metricItem(metric, report.metrics[metric.id], live)).join("");
}

export function renderFacts(report) {
  const { count, total } = report.longTasks;
  return [
    ["carregada", formatMs(report.metrics.load)],
    [count === 1 ? "1 tarefa longa" : `${formatCount(count)} tarefas longas`, formatMs(total)],
    ["elementos", formatCount(report.dom.count)],
    ["peso", formatBytes(report.weight.bytes)]
  ].map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("");
}

export function renderRuns(report) {
  const runs = report.runMetrics;
  if (runs.length < 2) return "";
  const head = runs.map((_run, index) => `<th scope="col" class="is-number">${index + 1}ª</th>`).join("");
  const rows = METRICS.filter((metric) => metric.id !== "inp").map((metric) =>
    `<tr><th scope="row">${metric.short}</th>${runs.map((run) => `<td class="is-number">${formatMetric(metric.id, run[metric.id])}</td>`).join("")}</tr>`).join("");
  return `<details class="perf-fold"><summary${qaSelectorAttr("performance-summary-runs")}>Ver as ${runs.length} medições</summary><div class="perf-fold-body perf-scroll" tabindex="0" role="region" aria-label="Valores de cada medição">` +
    `<table class="perf-table"><thead><tr><th scope="col">Medida</th>${head}</tr></thead><tbody>${rows}</tbody></table></div></details>`;
}

export function renderNotes(notes) {
  return `<p class="perf-note"${qaSelectorAttr("performance-text-conditions")}>${h([...notes, MACHINE_NOTE].join(" "))}</p>`;
}

function findingItem(item, open) {
  const actions = item.selector
    ? `<code class="perf-selector">${h(item.selector)}</code><div class="perf-actions">` +
      `<button class="perf-mini" type="button" data-perf-locate="${h(item.selector)}"${qaSelectorAttr("performance-item-button-locate")}>${ICONS.locate}Localizar na página</button>` +
      `<button class="perf-mini" type="button" data-perf-copy="${h(item.selector)}"${qaSelectorAttr("performance-item-button-copy-selector")}>${ICONS.copy}Copiar seletor</button></div>`
    : "";
  return `<li${qaSelectorAttr("performance-item-finding", item.kind)}><details${open ? " open" : ""}><summary${qaSelectorAttr("performance-item-summary-finding", item.kind)}>` +
    `<span>${h(item.title)}<small>${h(item.detail)}</small></span>${ICONS.chevron}</summary><div class="perf-finding-body"><p>${h(item.fix)}</p>${actions}</div></details></li>`;
}

export function renderFindings(findings) {
  const body = findings.length
    ? `<ul class="perf-findings"${qaSelectorAttr("performance-list-findings")}>${findings.map((item, index) => findingItem(item, index === 0)).join("")}</ul>`
    : `<p class="perf-muted"${qaSelectorAttr("performance-text-no-findings")}>Nada passou dos limites: imagens no tamanho certo, sem arquivos segurando a tela e sem scripts travando a página.</p>`;
  return `<section class="perf-card"${qaSelectorAttr("performance-panel-findings")}><h4 class="perf-subheading">O que mais pesa e o que fazer</h4>${body}</section>`;
}

// ---------- medições salvas e comparação ----------

function savedDetail(entry) {
  if (entry.damaged) return "Não dá para abrir esta medição. Você pode apagá-la.";
  const how = entry.mode === "reload" ? plural(entry.runs || 1, "medição", "medições") : "sem recarregar";
  return `${formatMeasuredAt(entry.measuredAt)}, LCP ${formatMs(entry.lcp)}, ${how}${entry.simulated ? ", com simulação" : ""}`;
}

export function renderSavedList(index, picked) {
  if (!index.length) return `<li class="perf-saved-empty"${qaSelectorAttr("performance-text-saved-empty")}>Nenhuma medição salva. Depois de medir, use Salvar.</li>`;
  return index.map((entry) => {
    const id = `perf-pick-${h(entry.id)}`;
    return `<li${qaSelectorAttr("performance-item-saved", entry.id)}><input type="checkbox" id="${id}" data-perf-pick="${h(entry.id)}"${picked.has(entry.id) ? " checked" : ""}${qaSelectorAttr("performance-item-checkbox-pick", entry.id)}>` +
      `<label for="${id}"><b>${entry.damaged ? "Medição danificada" : h(String(entry.url || "").replace(/^https?:\/\//, ""))}</b><small>${h(savedDetail(entry))}</small></label>` +
      (entry.damaged ? "" : `<button class="perf-mini" type="button" data-perf-open="${h(entry.id)}" aria-label="${h(`Abrir medição de ${formatMeasuredAt(entry.measuredAt)}`)}"${qaSelectorAttr("performance-item-button-open-saved", entry.id)}>Abrir</button>`) + "</li>";
  }).join("");
}

const shortDate = (iso) => formatMeasuredAt(iso).replace(/\/\d{4} às/, "");

export function renderComparison({ before, after, rows, warnings, conditions }) {
  const body = rows.map((item) =>
    `<tr${qaSelectorAttr("performance-item-comparison", item.id)}><th scope="row">${h(item.label)}</th><td class="is-number">${h(item.before)}</td><td class="is-number">${h(item.after)}</td>` +
    `<td class="is-number is-change">${h(item.change)}<small>${h(item.verdict)}</small></td></tr>`).join("");
  return `<p class="perf-muted perf-address">${h(after.page.url)}</p>` +
    warnings.map((warning) => `<p class="perf-warning">${ratingIcon("needs")}<span>${h(warning)}</span></p>`).join("") +
    `<div class="perf-card perf-scroll" tabindex="0" role="region" aria-label="Comparação das duas medições"><table class="perf-table"${qaSelectorAttr("performance-list-comparison")}><thead><tr><th scope="col">Medida</th>` +
    `<th scope="col" class="is-number">${h(shortDate(before.measuredAt))}</th><th scope="col" class="is-number">${h(shortDate(after.measuredAt))}</th><th scope="col" class="is-number">Mudança</th></tr></thead><tbody>${body}</tbody></table></div>` +
    `<p class="perf-note">Diferença menor que 10% aparece como “quase igual”: pode ser só variação da rede. ${h(conditions)}</p>`;
}
