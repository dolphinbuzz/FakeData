// Relatórios da aba Acessibilidade: Markdown (para o bug), CSV (planilha), JSON (automação),
// HTML autocontido e o resumo curto do "Copiar resumo". Todos exportam o que a tela mostra:
// o nível WCAG escolhido, as gravidades marcadas e as boas práticas se estiverem visíveis.
// Todo texto vindo da página analisada (título, URL, seletor, trecho de HTML) é escapado para
// o formato de destino: Markdown, CSV (com proteção contra fórmula) ou HTML.
import { escapeHtml } from "./html-utils.js";
import { quoteCsvCell } from "./batch-export.js";
import { criterionLabel, findLevel } from "./a11y-levels.js";
import { SEVERITIES, countBySeverity, filterIssues, severityLabel, totals } from "./a11y-issues.js";
import { spokenText } from "./a11y-reader.js";

const pad = (value) => String(value).padStart(2, "0");

export function formatAnalyzedAt(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} às ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function hostSlug(url) {
  try {
    return new URL(url).hostname.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "pagina";
  } catch {
    return "pagina";
  }
}

export function exportFilename(report, extension) {
  const date = new Date(report.analyzedAt);
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `acessibilidade-${hostSlug(report.page && report.page.url)}-${stamp}.${extension}`;
}

// ---------- partes comuns ----------

function visibleIssues(report, view) {
  return filterIssues(report.issues, view);
}

// Problemas contam sem os itens "Para conferir", que vão numa frase à parte.
function countsSentence(issues) {
  const confirmed = issues.filter((issue) => issue.severity !== "review");
  const counts = countBySeverity(issues);
  const { issues: total, elements } = totals(confirmed);
  const head = `${total} ${total === 1 ? "problema" : "problemas"} em ${elements} ${elements === 1 ? "elemento" : "elementos"}`;
  const parts = SEVERITIES.filter((severity) => severity.id !== "review" && counts[severity.id])
    .map((severity) => `${counts[severity.id]} ${counts[severity.id] === 1 ? severity.label.toLowerCase() : severity.plural}`);
  const review = counts.review
    ? ` ${counts.review} ${counts.review === 1 ? "item" : "itens"} para conferir à mão.`
    : "";
  return { head, detail: parts.length ? `${parts.join(", ")}.` : "", review };
}

function rulesLabel(view) {
  const level = findLevel(view && view.levelId).label;
  return view && view.showBestPractices === false ? level : `${level} e boas práticas`;
}

function engineSentence(report) {
  return report.withReader && report.reader
    ? `axe-core ${report.axeVersion} e árvore de acessibilidade do Chrome`
    : `axe-core ${report.axeVersion}`;
}

function criteriaText(issue) {
  if (issue.kind === "best-practice") return "Boa prática";
  return issue.criteria.length ? issue.criteria.map((criterion) => `WCAG ${criterion}`).join(", ") : "WCAG";
}

// Fala do leitor por seletor (quando a análise teve o leitor).
function spokenBySelector(report) {
  const map = new Map();
  const rows = report.reader ? [...(report.reader.reading || []), ...(report.reader.tab || [])] : [];
  rows.forEach((row) => {
    if (row.selector && !map.has(row.selector)) map.set(row.selector, spokenText(row));
  });
  return map;
}

// ---------- Markdown ----------

function mdText(value) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").replace(/[\\`*_[\]<>#|]/g, "\\$&");
}

function mdCode(value) {
  const text = String(value).replace(/\s+/g, " ");
  const longest = Math.max(0, ...(text.match(/`+/g) || []).map((run) => run.length));
  if (!longest) return `\`${text}\``;
  const fence = "`".repeat(longest + 1);
  return `${fence} ${text} ${fence}`;
}

// Avisos que acompanham o relatório em todas as saídas (tela, arquivos e resumo).
export function reportWarnings(report) {
  const warnings = [];
  if (report && report.cleaningIncomplete) {
    warnings.push("Atenção: a página tinha campos demais (ou valores grandes demais) e a limpeza dos valores ficou incompleta. Parte do que foi digitado pode aparecer neste relatório: confira antes de compartilhar.");
  }
  if (report && report.axeFailed) {
    warnings.push("Atenção: o axe-core não conseguiu analisar esta página (um formulário dela esconde membros do DOM); só as checagens do FakeData rodaram.");
  }
  return warnings;
}

export function reportToMarkdown(report, view) {
  const issues = visibleIssues(report, view);
  const spoken = spokenBySelector(report);
  const { head, detail, review } = countsSentence(issues);
  const lines = [
    `## Acessibilidade: ${mdText(report.page.title || "Sem título")} (${mdText(report.page.url)})`,
    "",
    `Analisada em ${formatAnalyzedAt(report.analyzedAt)} pelo FakeData (${engineSentence(report)}). Regras: ${rulesLabel(view)}.`,
    ""
  ];
  reportWarnings(report).forEach((warning) => lines.push(`> ${mdText(warning)}`, ""));
  if (!issues.length) {
    lines.push("Nenhum problema nas regras automáticas. Regras automáticas pegam só parte dos problemas: confira também com o teclado e um leitor de tela.");
    return `${lines.join("\n")}\n`;
  }
  lines.push(`**${head}**${detail ? `: ${detail}` : "."}${review}`, "");
  issues.forEach((issue) => {
    lines.push(`### ${severityLabel(issue.severity)}: ${mdText(issue.title)} (${criteriaText(issue)}, regra ${mdText(issue.ruleId)})`);
    if (issue.summary) lines.push(mdText(issue.summary));
    issue.nodes.forEach((node) => {
      const where = node.selector ? mdCode(node.selector) : "elemento dentro de iframe ou shadow DOM";
      const says = node.selector && spoken.has(node.selector) ? `: o leitor diz "${mdText(spoken.get(node.selector))}"` : "";
      lines.push(`- ${where}${says}`);
    });
    if (issue.fix) lines.push("", `Como corrigir: ${mdText(issue.fix)}`);
    lines.push("");
  });
  return `${lines.join("\n")}`;
}

export function reportSummaryMarkdown(report, view) {
  const issues = visibleIssues(report, view);
  const { head, detail, review } = countsSentence(issues);
  const lines = [
    `**Acessibilidade: ${mdText(report.page.title || "Sem título")}** (${mdText(report.page.url)})`,
    `${head}${detail ? `: ${detail}` : "."}${review} ${rulesLabel(view)}.`,
    ...reportWarnings(report)
  ];
  issues.forEach((issue) => {
    const count = issue.nodes.length;
    lines.push(`- ${severityLabel(issue.severity)}: ${mdText(issue.title)} (${count} ${count === 1 ? "elemento" : "elementos"}, ${criteriaText(issue)})`);
  });
  return lines.join("\n");
}

// ---------- CSV ----------

const CSV_HEADERS = ["gravidade", "criterio", "tipo", "regra", "origem", "problema", "seletor", "o_que_o_leitor_diz", "como_corrigir"];

export function reportToCsv(report, view) {
  const spoken = spokenBySelector(report);
  const rows = visibleIssues(report, view).flatMap((issue) => issue.nodes.map((node) => [
    severityLabel(issue.severity),
    issue.kind === "best-practice" ? "" : issue.criteria.map((criterion) => `${criterion}${issue.conformance ? ` (${issue.conformance})` : ""}`).join("; "),
    issue.kind === "best-practice" ? "Boa prática" : "WCAG",
    issue.ruleId,
    issue.source,
    issue.title,
    node.selector || "",
    node.selector ? spoken.get(node.selector) || "" : "",
    issue.fix
  ]));
  const warnings = reportWarnings(report).map((warning) => ["Aviso", "", "", "", "FakeData", warning, "", "", ""]);
  return `\uFEFF${[CSV_HEADERS, ...warnings, ...rows].map((row) => row.map(quoteCsvCell).join(",")).join("\r\n")}`;
}

// ---------- JSON ----------

function orderRows(rows) {
  return (rows || []).map((row, index) => ({
    order: index + 1,
    spoken: spokenText(row),
    selector: row.selector || null,
    problem: row.problem ? row.problem.title : null
  }));
}

export function reportToJson(report, view) {
  const issues = visibleIssues(report, view);
  const spoken = spokenBySelector(report);
  const withReader = Boolean(report.withReader && report.reader);
  const level = findLevel(view && view.levelId);
  return JSON.stringify({
    tool: "FakeData",
    page: { title: report.page.title, url: report.page.url },
    analyzedAt: report.analyzedAt,
    durationMs: report.durationMs,
    standard: level.id,
    standardLabel: level.label,
    bestPractices: !(view && view.showBestPractices === false),
    engines: withReader ? [`axe-core ${report.axeVersion}`, "chrome-accessibility-tree"] : [`axe-core ${report.axeVersion}`],
    warnings: reportWarnings(report),
    summary: countBySeverity(issues),
    totals: totals(issues.filter((issue) => issue.severity !== "review")),
    issues: issues.map((issue) => ({
      severity: issue.severity,
      ruleId: issue.ruleId,
      source: issue.source,
      kind: issue.kind,
      wcag: issue.criteria,
      conformance: issue.conformance,
      title: issue.title,
      summary: issue.summary,
      fix: issue.fix,
      nodes: issue.nodes.map((node) => ({
        selector: node.selector,
        html: node.html,
        failure: node.summary,
        spoken: node.selector ? spoken.get(node.selector) || null : null
      }))
    })),
    readingOrder: withReader ? orderRows(report.reader.reading) : null,
    tabOrder: withReader ? orderRows(report.reader.tab) : null
  }, null, 2);
}

// ---------- HTML ----------

// Estilo fixo do arquivo exportado (fora da extensão não há tokens de tema). Cores escolhidas
// com contraste AA no fundo branco; a gravidade aparece sempre em palavra.
const HTML_STYLE = [
  "body{margin:0 auto;max-width:860px;padding:32px 20px;font:15px/1.55 system-ui,sans-serif;color:#1a1d22;background:#fff}",
  "h1{font-size:22px;margin:0 0 6px}h2{font-size:18px;margin:32px 0 10px;border-bottom:1px solid #d5d9e0;padding-bottom:4px}",
  "h3{font-size:16px;margin:22px 0 4px}.meta{color:#5a6371;margin:0}.counts{font-weight:700}",
  ".tag{display:inline-block;margin-right:6px;padding:0 8px;border:1px solid #8a93a1;border-radius:999px;font-size:13px}",
  "code,pre{font:13px/1.5 ui-monospace,monospace}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#eceef2;padding:8px 10px;border-radius:6px}",
  "ul,ol{padding-left:22px}li{margin:4px 0}.problem{color:#a3261f;font-weight:700}"
].join("");

const h = escapeHtml;

function htmlIssue(issue, spoken) {
  const tags = [
    issue.kind === "best-practice" ? "Boa prática" : issue.criteria.map((criterion) => criterionLabel(criterion, issue.conformance)).join(", "),
    `regra ${issue.ruleId}`,
    `origem ${issue.source}`
  ].filter(Boolean).map((tag) => `<span class="tag">${h(tag)}</span>`).join("");
  const nodes = issue.nodes.map((node) => {
    const where = node.selector ? `<code>${h(node.selector)}</code>` : "Elemento dentro de iframe ou shadow DOM";
    const says = node.selector && spoken.has(node.selector) ? ` (o leitor diz “${h(spoken.get(node.selector))}”)` : "";
    const snippet = node.html ? `<pre>${h(node.html)}</pre>` : "";
    return `<li>${where}${says}${snippet}</li>`;
  }).join("");
  return [
    `<section><h3>${h(severityLabel(issue.severity))}: ${h(issue.title)}</h3>`,
    `<p>${tags}</p>`,
    issue.summary ? `<p>${h(issue.summary)}</p>` : "",
    issue.why ? `<p><strong>Por que importa:</strong> ${h(issue.why)}</p>` : "",
    issue.fix ? `<p><strong>Como corrigir:</strong> ${h(issue.fix)}</p>` : "",
    issue.example ? `<pre>${h(issue.example)}</pre>` : "",
    `<ul>${nodes}</ul></section>`
  ].join("");
}

function htmlOrder(title, rows) {
  const items = (rows || []).map((row) => {
    const problem = row.problem ? ` <span class="problem">${h(severityLabel(row.problem.severity))}: ${h(row.problem.title)}</span>` : "";
    const selector = row.selector ? ` <code>${h(row.selector)}</code>` : "";
    return `<li>“${h(spokenText(row))}”${selector}${problem}</li>`;
  }).join("");
  return `<h3>${h(title)}</h3>${items ? `<ol>${items}</ol>` : "<p>Nada para mostrar.</p>"}`;
}

export function reportToHtml(report, view) {
  const issues = visibleIssues(report, view);
  const spoken = spokenBySelector(report);
  const { head, detail, review } = countsSentence(issues);
  const title = `Acessibilidade: ${report.page.title || "Sem título"}`;
  const reader = report.withReader && report.reader
    ? `<h2>O que o leitor diz</h2>${htmlOrder("Ordem de leitura", report.reader.reading)}${htmlOrder("Ordem do Tab", report.reader.tab)}`
    : "";
  const body = issues.length
    ? `<p class="counts">${h(head)}${detail ? `: ${h(detail)}` : "."}${h(review)}</p>${issues.map((issue) => htmlIssue(issue, spoken)).join("")}`
    : "<p>Nenhum problema nas regras automáticas. Regras automáticas pegam só parte dos problemas: confira também com o teclado e um leitor de tela.</p>";
  return [
    "<!doctype html>",
    "<html lang=\"pt-BR\"><head><meta charset=\"utf-8\">",
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">",
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
    `<title>${h(title)}</title><style>${HTML_STYLE}</style></head><body>`,
    `<h1>${h(title)}</h1>`,
    `<p class="meta">${h(report.page.url)}</p>`,
    `<p class="meta">Analisada em ${h(formatAnalyzedAt(report.analyzedAt))} pelo FakeData (${h(engineSentence(report))}). Regras: ${h(rulesLabel(view))}. Relatório gerado no navegador; nada foi enviado para fora dele.</p>`,
    ...reportWarnings(report).map((warning) => `<p class="problem">${h(warning)}</p>`),
    `<h2>Problemas</h2>${body}`,
    reader,
    "</body></html>",
    ""
  ].join("\n");
}
