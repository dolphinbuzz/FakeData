// Relatórios da aba Performance: Markdown, CSV, JSON, HTML de um arquivo só e o resumo curto.
// Todos saem do mesmo relatório já reduzido (perf-privacy.js); aqui só se escapa o texto para
// cada formato.
import { escapeHtml } from "./html-utils.js";
import { quoteCsvCell } from "./batch-export.js";
import { METRICS, RATING_LABELS, formatBytes, formatCount, formatMetric, formatMs, isMeasured, plural, rateMetric } from "./perf-metrics.js";
import { simulationText, summarize } from "./perf-analysis.js";

const pad = (value) => String(value).padStart(2, "0");

export function formatMeasuredAt(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} às ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function exportFilename(report, extension) {
  let host = "pagina";
  try {
    host = new URL(report.page.url).hostname.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "") || host;
  } catch {
    // Endereço que não abre como URL: o nome genérico serve.
  }
  const date = new Date(report.measuredAt);
  return `performance-${host}-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.${extension}`;
}

// Como foi medido, em frases. A tela e todos os formatos usam as mesmas.
const PARTIAL_NOTE = "Havia texto demais nos campos da página: só parte dele foi usada para limpar os endereços e seletores. Confira antes de compartilhar.";

export function conditionNotes(report) {
  const runs = report.runMetrics.length;
  const notes = [
    report.mode === "reload"
      ? `${runs === 1 ? "Uma medição" : `Mediana de ${runs} medições`}, com recarga sem usar o cache, ${simulationText(report.simulation)}.`
      : "Uma medição, do carregamento que já tinha acontecido. Ele pode ter usado o cache do navegador."
  ];
  if (runs > 1) notes.push(`O gráfico, o peso e a lista são da ${report.detailRun}ª medição, a de LCP mais perto da mediana.`);
  if (report.spa) notes.push("A página trocou de tela sem recarregar depois disso: os números são da primeira tela.");
  if (report.restored) notes.push("A página voltou do cache de navegação: os números são do carregamento original.");
  if (report.partialCleanup) notes.push(PARTIAL_NOTE);
  return notes;
}

// O que ficou fora da soma do peso.
export function weightNotes({ unknown, cached, afterLoad }) {
  return [
    unknown ? `${plural(unknown, "arquivo de outra origem não informa o tamanho e ficou", "arquivos de outras origens não informam o tamanho e ficaram")} fora da soma.` : "",
    cached ? `${plural(cached, "arquivo veio", "arquivos vieram")} do cache.` : "",
    afterLoad ? `${plural(afterLoad, "arquivo pedido", "arquivos pedidos")} bem depois do carregamento não ${afterLoad === 1 ? "entrou" : "entraram"}.` : ""
  ].filter(Boolean);
}

export const MACHINE_NOTE = "Medido nesta máquina e nesta rede. Em outro aparelho os números mudam: use para comparar antes e depois, não como nota oficial.";

const ratingOf = (report, metric) => RATING_LABELS[rateMetric(metric.id, report.metrics[metric.id])];

function facts(report) {
  return [
    ["Carregada", formatMs(report.metrics.load)],
    ["Tarefas longas", report.longTasks.count ? `${formatCount(report.longTasks.count)}, somando ${formatMs(report.longTasks.total)}` : "nenhuma"],
    ["Elementos", formatCount(report.dom.count)],
    ["Peso", `${formatBytes(report.weight.bytes)} em ${plural(report.weight.files, "arquivo", "arquivos")}`]
  ];
}

// ---------- Markdown ----------

const md = (value) => String(value == null ? "" : value).replace(/\s+/g, " ").replace(/[\\`*_[\]<>#|]/g, "\\$&");

function mdCode(value) {
  const text = String(value).replace(/\s+/g, " ");
  if (!text.includes("`")) return `\`${text}\``;
  const fence = "`".repeat(Math.max(...text.match(/`+/g).map((run) => run.length)) + 1);
  return `${fence} ${text} ${fence}`;
}

const mdHead = (report) => `${mdCode(report.page.url)}`;

export function reportToMarkdown(report) {
  const summary = summarize(report);
  return [
    `## Performance: ${mdHead(report)}`,
    "",
    `Medida em ${formatMeasuredAt(report.measuredAt)} pelo FakeData, desta máquina. ${conditionNotes(report).join(" ")}`,
    "",
    `**${md(summary.title)}.** ${md(summary.detail)}`,
    "",
    "| Medida | Valor | Faixa | Bom até |",
    "|---|---|---|---|",
    ...METRICS.map((metric) => `| ${metric.short} (${metric.description}) | ${formatMetric(metric.id, report.metrics[metric.id])} | ${ratingOf(report, metric)} | ${metric.limits[0]} |`),
    "",
    ...facts(report).map(([label, value]) => `- ${label}: ${value}`),
    ...weightNotes(report.weight).map((note) => `- ${note}`),
    "",
    ...(report.findings.length ? ["### O que mais pesa e o que fazer", "", ...report.findings.flatMap((item) => [
      `- **${md(item.title)}**: ${md(item.detail)} ${md(item.fix)}${item.selector ? ` Elemento: ${mdCode(item.selector)}` : ""}`
    ]), ""] : []),
    MACHINE_NOTE,
    ""
  ].join("\n");
}

export function reportSummaryMarkdown(report) {
  const metrics = METRICS.filter((metric) => isMeasured(report.metrics[metric.id]))
    .map((metric) => `${metric.short} ${formatMetric(metric.id, report.metrics[metric.id])} (${ratingOf(report, metric).toLowerCase()})`);
  return [
    `**Performance: ${md(summarize(report).title)}** (${mdHead(report)})`,
    `${metrics.join(", ")}. Medida em ${formatMeasuredAt(report.measuredAt)}, desta máquina. ${conditionNotes(report)[0]}${report.partialCleanup ? ` ${PARTIAL_NOTE}` : ""}`,
    ...report.findings.slice(0, 3).map((item) => `- ${md(item.title)}`)
  ].join("\n");
}

// ---------- CSV ----------

export function reportToCsv(report) {
  const value = (number) => (isMeasured(number) ? String(number) : "");
  const unit = (id) => (id === "cls" ? "" : "ms");
  const rows = [
    ["grupo", "nome", "valor", "unidade", "detalhe"],
    ["condicao", "Página", report.page.url, "", ""],
    ["condicao", "Medida em", formatMeasuredAt(report.measuredAt), "", conditionNotes(report).join(" ")],
    ...METRICS.map((metric) => ["medida", metric.short, value(report.metrics[metric.id]), unit(metric.id), isMeasured(report.metrics[metric.id]) ? ratingOf(report, metric) : "não medido"]),
    ["medida", "Carregada", value(report.metrics.load), "ms", ""],
    ["medida", "Tarefas longas", value(report.longTasks.total), "ms", plural(report.longTasks.count, "tarefa", "tarefas")],
    ["medida", "Elementos", value(report.dom.count), "", ""],
    ["medida", "Peso", value(report.weight.bytes), "bytes", weightNotes(report.weight).join(" ")],
    ...report.runMetrics.flatMap((run, index) => METRICS.filter((metric) => metric.id !== "inp")
      .map((metric) => [`execucao ${index + 1}`, metric.short, value(run[metric.id]), unit(metric.id), isMeasured(run[metric.id]) ? "" : "não medido"])),
    ...report.resources.map((item) => ["arquivo", item.url, value(item.bytes), "bytes", isMeasured(item.bytes) ? `de ${formatMs(item.start)} a ${formatMs(item.end)}` : "não informado"]),
    ...report.findings.map((item) => ["o que fazer", item.title, item.selector || "", "", `${item.detail} ${item.fix}`])
  ];
  return `\uFEFF${rows.map((row) => row.map(quoteCsvCell).join(",")).join("\r\n")}`;
}

// ---------- JSON ----------

export function reportToJson(report) {
  return JSON.stringify({
    tool: "FakeData",
    type: "page-performance",
    ...report,
    ratings: Object.fromEntries(METRICS.map((metric) => [metric.id, rateMetric(metric.id, report.metrics[metric.id])])),
    summary: summarize(report)
  }, null, 2);
}

// ---------- HTML ----------

const h = escapeHtml;
// Cores fixas: o arquivo abre fora da extensão, sem os tokens de tema. Contraste AA no branco.
const HTML_STYLE = [
  "body{margin:0 auto;max-width:860px;padding:32px 20px;font:15px/1.55 system-ui,sans-serif;color:#1a1d22;background:#fff}",
  "h1{font-size:22px;margin:0 0 6px}h2{font-size:18px;margin:30px 0 8px}.meta{color:#5a6371;margin:4px 0;overflow-wrap:anywhere}",
  "table{width:100%;border-collapse:collapse}th,td{padding:7px 8px;border-bottom:1px solid #d5d9e0;text-align:left;vertical-align:top;overflow-wrap:anywhere}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}",
  ".track{position:relative;height:14px;min-width:180px;background:#eceef2}.track i{position:absolute;top:0;height:14px;min-width:2px;background:#2450e0}",
  "code{font:13px/1.5 ui-monospace,monospace}li{margin:10px 0}"
].join("");

function htmlTable(headers, rows) {
  const head = headers.map(([label, numeric]) => `<th scope="col"${numeric ? ' class="n"' : ""}>${h(label)}</th>`).join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${rows.map((cells) => `<tr>${cells.map((cell, index) => (cell && cell.html ? `<td>${cell.html}</td>` : `<td${headers[index][1] ? ' class="n"' : ""}>${h(cell)}</td>`)).join("")}</tr>`).join("")}</tbody></table>`;
}

function htmlTrack(bars, end) {
  return { html: `<div class="track" aria-hidden="true">${bars.map(([from, to]) => `<i style="left:${(from / end * 100).toFixed(2)}%;width:${((to - from) / end * 100).toFixed(2)}%"></i>`).join("")}</div>` };
}

export function reportToHtml(report) {
  const summary = summarize(report);
  const end = report.timeline.end || 1;
  const heaviest = Math.max(1, ...report.weight.types.map((item) => item.bytes));
  const findings = report.findings.map((item) => `<li><strong>${h(item.title)}</strong><br>${h(item.detail)} ${h(item.fix)}${item.selector ? `<br><code>${h(item.selector)}</code>` : ""}</li>`).join("");
  return [
    "<!doctype html>",
    '<html lang="pt-BR"><head><meta charset="utf-8">',
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">",
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>Performance: ${h(report.page.url)}</title><style>${HTML_STYLE}</style></head><body>`,
    `<h1>${h(summary.title)}</h1><p class="meta">${h(report.page.url)}</p>`,
    `<p class="meta">Medida em ${h(formatMeasuredAt(report.measuredAt))} pelo FakeData, desta máquina. ${h(conditionNotes(report).join(" "))}</p>`,
    `<p>${h(summary.detail)}</p>`,
    "<h2>Medidas</h2>",
    htmlTable([["Medida"], ["O que é"], ["Valor", true], ["Faixa"], ["Bom até", true]], METRICS.map((metric) => [metric.short, metric.description, formatMetric(metric.id, report.metrics[metric.id]), ratingOf(report, metric), metric.limits[0]])),
    htmlTable([["Também"], ["Valor", true]], facts(report)),
    report.findings.length ? `<h2>O que mais pesa e o que fazer</h2><ul>${findings}</ul>` : "",
    "<h2>O que aconteceu durante o carregamento</h2>",
    htmlTable([["Etapa"], ["Quando"], ["De", true], ["Até", true]], report.timeline.rows.map((row) => [row.label, htmlTrack(row.bars, end), formatMs(row.bars[0][0]), formatMs(row.bars.at(-1)[1])])),
    "<h2>Peso por tipo</h2>",
    htmlTable([["Tipo"], ["Parte"], ["Arquivos", true], ["Tamanho", true]], report.weight.types.map((item) => [item.label, htmlTrack([[0, item.bytes]], heaviest), formatCount(item.count), formatBytes(item.bytes)])),
    `<p class="meta">${h(weightNotes(report.weight).join(" "))}</p>`,
    `<p class="meta">${h(MACHINE_NOTE)} Relatório gerado no navegador; nada foi enviado para fora dele.</p>`,
    "</body></html>",
    ""
  ].join("\n");
}
