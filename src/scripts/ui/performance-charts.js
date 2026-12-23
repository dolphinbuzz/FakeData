// Gráficos da aba Performance: linha do tempo do carregamento e peso por tipo. A linha do
// tempo é lida com o ponteiro ou com as setas (uma barra por vez) e tem a mesma informação em
// tabela. O peso já traz os valores em texto.
import { escapeHtml } from "../domain/html-utils.js";
import { qaSelectorAttr } from "../domain/qa-selector.js";
import { formatBytes, formatDecimal, formatMs, plural } from "../domain/perf-metrics.js";
import { timelineScale } from "../domain/perf-analysis.js";
import { weightNotes } from "../domain/perf-report.js";

const h = escapeHtml;
const percent = (value, end) => `${Math.min(100, value / end * 100).toFixed(2)}%`;

function tickLabel(value, end) {
  if (!value) return "0";
  if (end < 1000) return `${value} ms`;
  return `${formatDecimal(value / 1000, value % 1000 ? 1 : 0)} s`;
}

// Perto das bordas o texto alinha por dentro, para não sair do gráfico.
function edgeClass(position) {
  if (position < 0.25) return " is-start";
  return position > 0.75 ? " is-end" : "";
}

function timelineBar(row, [from, to], end) {
  const kind = row.id === "long-tasks" ? " is-long" : "";
  return `<span class="perf-bar${kind}" data-perf-tip data-lead="${h(row.label)}: " data-value="${h(formatMs(to - from))}" data-tail="${h(`, de ${formatMs(from)} a ${formatMs(to)}.`)}"` +
    ` style="left:${percent(from, end)};width:${percent(to - from, end)}"></span>`;
}

function timelineTable(rows) {
  const body = rows.flatMap((row) => row.bars.map(([from, to]) =>
    `<tr><th scope="row">${h(row.label)}</th><td class="is-number">${formatMs(from)}</td><td class="is-number">${formatMs(to)}</td></tr>`)).join("");
  return `<details class="perf-fold"><summary${qaSelectorAttr("performance-summary-timeline-table")}>Ver em tabela</summary><div class="perf-fold-body">` +
    `<table class="perf-table"><thead><tr><th scope="col">Etapa</th><th scope="col" class="is-number">Início</th><th scope="col" class="is-number">Fim</th></tr></thead><tbody>${body}</tbody></table></div></details>`;
}

export function renderTimeline({ rows, marks, end: lastMoment }) {
  if (!rows.length) return "";
  const { end, ticks } = timelineScale(lastMoment);
  const heads = marks.map((mark) => `<span class="${edgeClass(mark.at / end).trim()}" style="left:${percent(mark.at, end)}">${h(mark.label)} ${formatMs(mark.at)}</span>`).join("");
  const lines = ticks.slice(1).map((tick) => `<i style="left:${percent(tick, end)}"></i>`).join("") +
    marks.map((mark) => `<i class="is-mark" style="left:${percent(mark.at, end)}"></i>`).join("");
  const last = rows.filter((row) => row.id !== "long-tasks").reduce((a, b) => (b.bars.at(-1)[1] > a.bars.at(-1)[1] ? b : a), rows[0]);
  return `<section class="perf-card"${qaSelectorAttr("performance-panel-timeline")}><h4 class="perf-subheading">O que aconteceu durante o carregamento</h4>` +
    `<div class="perf-plot" tabindex="0" role="group" data-perf-plot${qaSelectorAttr("performance-chart-timeline")}` +
    ` aria-label="Linha do tempo do carregamento, de 0 a ${h(tickLabel(end, end))}. Use as setas para ler cada barra; os valores também estão na tabela abaixo.">` +
    `<div class="perf-marks" aria-hidden="true">${heads}</div>` +
    `<div class="perf-tracks"><div class="perf-grid" aria-hidden="true">${lines}</div>` +
    `${rows.map((row) => `<div class="perf-track" aria-hidden="true"><span>${h(row.label)}</span><span class="perf-track-line">${row.bars.map((bar) => timelineBar(row, bar, end)).join("")}</span></div>`).join("")}</div>` +
    `<div class="perf-axis" aria-hidden="true">${ticks.map((tick) => `<span style="left:${percent(tick, end)}">${tickLabel(tick, end)}</span>`).join("")}</div></div>` +
    `<p class="perf-reading" data-perf-reading${qaSelectorAttr("performance-text-timeline-reading")}>O que termina por último: ${h(last.label)}, em <b>${formatMs(last.bars.at(-1)[1])}</b>.</p>` +
    `${timelineTable(rows)}</section>`;
}

export function renderWeight(weight) {
  if (!weight.files && !weight.unknown) return "";
  const heaviest = Math.max(1, ...weight.types.map((item) => item.bytes));
  const items = weight.types.map((item) =>
    `<li><span>${h(item.label)} <span class="perf-muted">(${item.count})</span></span>` +
    `<span class="perf-weight-track" aria-hidden="true"><i style="width:${Math.max(1.5, item.bytes / heaviest * 100).toFixed(1)}%"></i></span><b>${formatBytes(item.bytes)}</b></li>`).join("");
  const notes = weightNotes(weight).join(" ");
  return `<section class="perf-card"${qaSelectorAttr("performance-panel-weight")}><h4 class="perf-subheading">Peso: ${formatBytes(weight.bytes)} em ${plural(weight.files, "arquivo", "arquivos")}</h4>` +
    `<ul class="perf-weight">${items}</ul>${notes ? `<p class="perf-note">${h(notes)}</p>` : ""}</section>`;
}

function readBar(plot, bar, announceIt) {
  const reading = plot.parentElement.querySelector("[data-perf-reading]");
  plot.querySelectorAll(".is-on").forEach((item) => item.classList.remove("is-on"));
  bar.classList.add("is-on");
  // Com o teclado o leitor de tela anuncia cada barra; com o ponteiro, não.
  if (announceIt) reading.setAttribute("aria-live", "polite");
  else reading.removeAttribute("aria-live");
  const strong = document.createElement("b");
  strong.textContent = bar.dataset.value;
  reading.replaceChildren(bar.dataset.lead, strong, bar.dataset.tail);
}

// Leitura das barras em qualquer gráfico dentro de `root` (delegação: o HTML é refeito).
export function initPlotReading(root) {
  root.addEventListener("pointerover", (event) => {
    const bar = event.target instanceof Element ? event.target.closest("[data-perf-tip]") : null;
    if (bar) readBar(bar.closest("[data-perf-plot]"), bar, false);
  });
  root.addEventListener("keydown", (event) => {
    const plot = event.target;
    if (!(plot instanceof Element) || !plot.matches("[data-perf-plot]")) return;
    const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!move && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const bars = [...plot.querySelectorAll("[data-perf-tip]")];
    const current = bars.findIndex((bar) => bar.classList.contains("is-on"));
    let next = current + move;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = bars.length - 1;
    else if (current < 0) next = move > 0 ? 0 : bars.length - 1;
    readBar(plot, bars[(next + bars.length) % bars.length], true);
  });
}
