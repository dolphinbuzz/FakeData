// HTML da aba Acessibilidade montado em string. Todo texto vindo da página analisada (seletor,
// trecho de HTML, nome acessível, título) passa por escapeHtml; os qa-selector levam só chaves
// estáveis do domínio (gravidade, id da regra, id do relatório), nunca índice nem texto.
import { escapeHtml } from "../domain/html-utils.js";
import { qaSelectorAttr } from "../domain/qa-selector.js";
import { SEVERITIES, severityLabel } from "../domain/a11y-issues.js";
import { criterionLabel } from "../domain/a11y-levels.js";
import { formatAnalyzedAt } from "../domain/a11y-report.js";

const h = escapeHtml;

// Cada gravidade tem forma própria (octógono, triângulo, círculo, círculo tracejado, olho):
// dá para distinguir sem cor. A palavra vem sempre junto.
const SEVERITY_ICONS = Object.freeze({
  critical: '<svg class="a11y-sev-icon" viewBox="0 0 16 16" aria-hidden="true"><path class="a11y-sev-fill" d="M5 1.2h6L14.8 5v6L11 14.8H5L1.2 11V5z"></path><path class="a11y-sev-mark" d="M8 4.4v4.4M8 11.1v.5"></path></svg>',
  serious: '<svg class="a11y-sev-icon" viewBox="0 0 16 16" aria-hidden="true"><path class="a11y-sev-line" d="M8 1.6 15 14.2H1z"></path><path class="a11y-sev-line" d="M8 6.2v3.7M8 11.9v.3"></path></svg>',
  moderate: '<svg class="a11y-sev-icon" viewBox="0 0 16 16" aria-hidden="true"><circle class="a11y-sev-line" cx="8" cy="8" r="6.3"></circle><path class="a11y-sev-line" d="M8 4.8v3.8M8 10.9v.3"></path></svg>',
  minor: '<svg class="a11y-sev-icon" viewBox="0 0 16 16" aria-hidden="true"><circle class="a11y-sev-line a11y-sev-dashed" cx="8" cy="8" r="6.3"></circle><path class="a11y-sev-line" d="M8 7.4v3.8M8 4.9v.3"></path></svg>',
  review: '<svg class="a11y-sev-icon" viewBox="0 0 16 16" aria-hidden="true"><path class="a11y-sev-line" d="M1.3 8S3.8 3.4 8 3.4 14.7 8 14.7 8 12.2 12.6 8 12.6 1.3 8 1.3 8z"></path><circle class="a11y-sev-fill" cx="8" cy="8" r="2.1"></circle></svg>'
});
const BEST_PRACTICE_ICON = '<svg class="a11y-sev-icon" viewBox="0 0 16 16" aria-hidden="true"><path class="a11y-sev-line" d="M8 1.5l1.9 4 4.4.5-3.3 3 .9 4.3L8 11.1l-3.9 2.2.9-4.3-3.3-3 4.4-.5z"></path></svg>';
const CHECK = '<svg class="a11y-chip-check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7"></path></svg>';
const CHEVRON = '<svg class="a11y-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>';
const BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"></path></svg>';
const LOCATE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"></circle><path d="M12 2v4M12 18v4M2 12h4M18 12h4"></path></svg>';
const COPY = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"></rect><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"></path></svg>';
const STEP_ICONS = Object.freeze({
  done: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>',
  now: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4a8 8 0 1 1-8 8"></path></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"></circle></svg>'
});

export function severityIcon(severity) {
  return SEVERITY_ICONS[severity] || SEVERITY_ICONS.moderate;
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

function issueTag(issue) {
  if (issue.kind === "best-practice") return "Boa prática";
  return issue.criteria.length ? issue.criteria.map((criterion) => `WCAG ${criterion}`).join(", ") : "WCAG";
}

// ---------- progresso ----------

export function renderSteps(steps) {
  return steps.map((step) => {
    const suffix = step.state === "now" ? ' <span class="a11y-muted">(agora)</span>' : "";
    return `<li class="a11y-step is-${h(step.state)}"${qaSelectorAttr("accessibility-item-step", step.id)}>${STEP_ICONS[step.state]}<span>${h(step.label)}${suffix}</span></li>`;
  }).join("");
}

// ---------- filtros ----------

export function renderFilters({ counts, severities, showBestPractices, bestPracticeCount }) {
  const shown = new Set(severities);
  const chips = SEVERITIES.map((severity) => {
    const pressed = shown.has(severity.id);
    return `<button class="a11y-chip" type="button" aria-pressed="${pressed}" data-a11y-severity="${h(severity.id)}"${qaSelectorAttr("accessibility-filter", severity.id)}>` +
      `${CHECK}${severityIcon(severity.id)}<span>${h(severity.label)}</span><span class="a11y-chip-num">${counts[severity.id] || 0}</span></button>`;
  });
  chips.push(`<button class="a11y-chip a11y-chip-bp" type="button" aria-pressed="${Boolean(showBestPractices)}" data-a11y-best-practice${qaSelectorAttr("accessibility-filter-best-practice")}>` +
    `${CHECK}${BEST_PRACTICE_ICON}<span>Boas práticas</span><span class="a11y-chip-num">${bestPracticeCount}</span></button>`);
  return chips.join("");
}

// ---------- lista de problemas ----------

function issueButton(issue, selectedKey) {
  const selected = issue.key === selectedKey;
  const pills = [
    `<span class="a11y-pill${issue.kind === "best-practice" ? " is-bp" : ""}">${h(issueTag(issue))}</span>`,
    `<span class="a11y-pill">${h(plural(issue.nodes.length + (issue.omittedNodes || 0), "elemento", "elementos"))}</span>`,
    issue.source === "FakeData" ? '<span class="a11y-pill">FakeData</span>' : ""
  ].join("");
  return `<li><button class="a11y-issue${selected ? " is-selected" : ""}" type="button" data-a11y-issue="${h(issue.key)}"` +
    `${selected ? ' aria-current="true"' : ""}${qaSelectorAttr("accessibility-item-button-details", issue.ruleId, issue.outcome === "incomplete" ? "review" : "")}>` +
    `<span class="a11y-issue-title">${h(issue.title)}</span>` +
    (issue.summary ? `<span class="a11y-issue-summary">${h(issue.summary)}</span>` : "") +
    `<span class="a11y-issue-meta">${pills}</span>${CHEVRON}</button></li>`;
}

export function renderIssueGroups(issues, selectedKey = null) {
  return SEVERITIES.map((severity) => {
    const group = issues.filter((issue) => issue.severity === severity.id);
    if (!group.length) return "";
    return `<section class="a11y-group is-${h(severity.id)}" aria-labelledby="a11y-group-${h(severity.id)}"${qaSelectorAttr("accessibility-group", severity.id)}>` +
      `<h4 class="a11y-group-title" id="a11y-group-${h(severity.id)}">${severityIcon(severity.id)}${h(severity.label)}<span class="a11y-muted">(${group.length})</span></h4>` +
      `<ul class="a11y-issue-list"${qaSelectorAttr("accessibility-list-issues", severity.id)}>${group.map((issue) => issueButton(issue, selectedKey)).join("")}</ul></section>`;
  }).join("");
}

export function renderNoMatches() {
  return `<p class="a11y-empty-line"${qaSelectorAttr("accessibility-text-no-matches")}>Nenhum problema com os filtros marcados. Marque outras gravidades ou as boas práticas.</p>`;
}

export function renderNoIssues({ rulesCount, levelLabel, durationText, withReader }) {
  const readerButton = withReader
    ? `<button class="a11y-cta" type="button" data-a11y-open-reader${qaSelectorAttr("accessibility-button-open-reader")}>Ver o que o leitor diz</button>`
    : "";
  return `<div class="a11y-empty"${qaSelectorAttr("accessibility-panel-no-issues")}>` +
    '<svg class="a11y-big-icon is-ok" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>' +
    '<h3 class="a11y-heading">Nenhum problema nas regras automáticas</h3>' +
    `<p>${h(plural(rulesCount, "regra", "regras"))} de ${h(levelLabel)} conferidas${durationText ? ` em ${h(durationText)}` : ""}.</p>` +
    "<p>Isso não garante que a página é acessível: regras automáticas pegam só parte dos problemas. Ouça a ordem de leitura e percorra a página com o Tab.</p>" +
    `${readerButton}</div>`;
}

// ---------- detalhe ----------

function nodeItem(node, index, total, spoken) {
  const says = node.selector && spoken.get(node.selector);
  const where = node.selector
    ? `<code class="a11y-selector">${h(node.selector)}</code>`
    : '<p class="a11y-muted">Dentro de iframe ou shadow DOM: sem seletor para localizar.</p>';
  const actions = node.selector
    ? '<div class="a11y-node-actions">' +
      `<button class="a11y-mini" type="button" data-a11y-locate="${h(node.selector)}"${qaSelectorAttr("accessibility-item-button-locate")}>${LOCATE}<span>Localizar</span></button>` +
      `<button class="a11y-mini" type="button" data-a11y-copy="${h(node.selector)}"${qaSelectorAttr("accessibility-item-button-copy-selector")}>${COPY}<span>Copiar seletor</span></button></div>`
    : "";
  return `<li class="a11y-node"><div class="a11y-node-head">${node.label ? h(node.label) : "Elemento"}<span class="a11y-muted">${index + 1} de ${total}</span></div>` +
    where +
    (says ? `<p class="a11y-node-says">O leitor diz: <q>${h(says)}</q></p>` : "") +
    (node.summary ? `<p class="a11y-node-summary">${h(node.summary)}</p>` : "") +
    (node.html ? `<pre class="a11y-snippet">${h(node.html)}</pre>` : "") +
    `${actions}</li>`;
}

export function renderDetail(issue, { spoken = new Map(), showBack = true } = {}) {
  const criteria = issue.kind === "best-practice"
    ? "Boa prática"
    : issue.criteria.map((criterion) => criterionLabel(criterion, issue.conformance)).join(", ") || "WCAG";
  const total = issue.nodes.length;
  const omitted = issue.omittedNodes
    ? `<p class="a11y-muted">Mais ${h(plural(issue.omittedNodes, "elemento ficou", "elementos ficaram"))} de fora do relatório salvo.</p>`
    : "";
  const source = issue.source === "FakeData"
    ? "Encontrado por uma checagem própria do FakeData."
    : `Encontrado pela regra ${issue.ruleId} do axe-core.`;
  return `<div class="a11y-detail"${qaSelectorAttr("accessibility-panel-detail")}>` +
    (showBack ? `<button class="a11y-back" type="button" data-a11y-back${qaSelectorAttr("accessibility-button-back")}>${BACK}Problemas</button>` : "") +
    `<div class="a11y-detail-head"><span class="a11y-badge is-${h(issue.severity)}">${severityIcon(issue.severity)}${h(severityLabel(issue.severity))}</span>` +
    `<span class="a11y-pill${issue.kind === "best-practice" ? " is-bp" : ""}">${h(criteria)}</span>` +
    `<h3 class="a11y-heading" id="a11y-detail-title" tabindex="-1">${h(issue.title)}</h3></div>` +
    (issue.summary ? `<p>${h(issue.summary)}</p>` : "") +
    (issue.why ? `<div class="a11y-dl"><b>Por que importa</b><p>${h(issue.why)}</p></div>` : "") +
    (issue.fix ? `<div class="a11y-dl"><b>Como corrigir</b><p>${h(issue.fix)}</p>${issue.example ? `<pre class="a11y-snippet">${h(issue.example)}</pre>` : ""}</div>` : "") +
    `<div class="a11y-dl"><b>Elementos (${total + (issue.omittedNodes || 0)})</b></div>` +
    `<ul class="a11y-nodes"${qaSelectorAttr("accessibility-list-elements")}>${issue.nodes.map((node, index) => nodeItem(node, index, total, spoken)).join("")}</ul>` +
    omitted +
    `<p class="a11y-muted">${h(source)}</p></div>`;
}

// ---------- o que o leitor diz ----------

function phrase(row) {
  if (row.kind === "landmark") return `<span class="a11y-phrase"><span class="a11y-name">${h(row.name)}</span>, ${h(row.roleLabel)}</span>`;
  const rest = [row.roleLabel, ...(row.states || [])].filter(Boolean).join(", ");
  const name = row.name ? `<span class="a11y-name">${h(row.name)}</span><span class="a11y-role">, ${h(rest)}</span>` : `<span class="a11y-role">${h(rest)}</span>`;
  return `<span class="a11y-phrase">“${name}”</span>`;
}

export function renderReaderRows(rows, { onlyProblems = false } = {}) {
  const visible = rows.map((row, index) => ({ row, order: index + 1 })).filter(({ row }) => !onlyProblems || row.problem);
  if (!visible.length) {
    return `<p class="a11y-empty-line"${qaSelectorAttr("accessibility-text-reader-empty")}>${onlyProblems ? "Nenhuma linha com problema." : "O leitor não encontrou nada para dizer nesta página."}</p>`;
  }
  return `<ol class="a11y-reading"${qaSelectorAttr("accessibility-list-reading-order")} aria-label="O que o leitor de tela vai dizer, em ordem">` + visible.map(({ row, order }) => {
    const bad = row.problem && ["critical", "serious"].includes(row.problem.severity);
    const indent = row.depth ? `<span class="a11y-indent a11y-depth-${Math.min(row.depth, 4)}" aria-hidden="true"></span>` : "";
    const locate = row.selector && row.kind !== "landmark"
      ? `<button class="a11y-locate-row" type="button" data-a11y-locate="${h(row.selector)}" aria-label="${h(`Localizar ${row.name || row.roleLabel} na página`)}"${qaSelectorAttr("accessibility-item-button-locate")}>${LOCATE}</button>`
      : "";
    const problem = row.problem
      ? `<span class="a11y-why is-${h(row.problem.severity)}">${severityIcon(row.problem.severity)}<span class="visually-hidden">${h(severityLabel(row.problem.severity))}: </span>${h(row.problem.title)}</span>`
      : "";
    return `<li class="a11y-row${row.kind === "landmark" ? " is-landmark" : ""}${bad ? " is-bad" : ""}"><span class="a11y-order" aria-hidden="true">${order}</span>` +
      `<span class="a11y-row-text">${indent}${phrase(row)}</span>${locate}${problem}</li>`;
  }).join("") + "</ol>";
}

export function renderReaderTools({ mode, onlyProblems }) {
  return '<div class="a11y-reader-tools">' +
    '<div class="a11y-segmented" role="group" aria-label="Ordem">' +
    `<button type="button" aria-pressed="${mode === "reading"}" data-a11y-order="reading"${qaSelectorAttr("accessibility-option-order-reading")}>Ordem de leitura</button>` +
    `<button type="button" aria-pressed="${mode === "tab"}" data-a11y-order="tab"${qaSelectorAttr("accessibility-option-order-tab")}>Ordem do Tab</button></div>` +
    `<label class="checkbox-option"><input type="checkbox" data-a11y-only-problems${onlyProblems ? " checked" : ""}${qaSelectorAttr("accessibility-checkbox-only-problems")}><span>Só com problema</span></label></div>` +
    `<p class="page-fields-status">${mode === "reading"
      ? "Prévia do que o leitor de tela fala ao percorrer a página, do topo para baixo: nome, papel e estado, como “Enviar, botão”."
      : "Na ordem em que o Tab passa. Mostra o que recebe foco sem ser anunciado."}</p>`;
}

export function renderReaderUnavailable() {
  return `<div class="a11y-empty"${qaSelectorAttr("accessibility-panel-reader-unavailable")}>` +
    '<svg class="a11y-big-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"></path><path d="M3 3l18 18"></path></svg>' +
    '<h3 class="a11y-heading">Esta análise foi só com as regras WCAG</h3>' +
    "<p>Sem o depurador do Chrome não dá para saber o que o leitor de tela diz. Analise de novo com o leitor para ver a ordem de leitura e a do Tab.</p>" +
    `<button class="a11y-cta" type="button" data-a11y-analyze-reader${qaSelectorAttr("accessibility-button-analyze-reader")}>Analisar com o leitor</button></div>`;
}

// ---------- relatórios salvos ----------

function countsLine(entry) {
  const parts = SEVERITIES.filter((severity) => severity.id !== "review" && entry.counts && entry.counts[severity.id])
    .map((severity) => `${entry.counts[severity.id]} ${entry.counts[severity.id] === 1 ? severity.label.toLowerCase() : severity.plural}`);
  const head = plural(entry.issues || 0, "problema", "problemas");
  return parts.length ? `${head}: ${parts.join(", ")}` : head;
}

export function renderSavedList(index) {
  if (!index.length) {
    return `<li class="a11y-empty-line"${qaSelectorAttr("accessibility-text-saved-empty")}>Nenhum relatório salvo. Depois de analisar, use Salvar.</li>`;
  }
  return index.map((entry) => `<li class="a11y-saved-item"${qaSelectorAttr("accessibility-item-saved", entry.id)}>` +
    `<div class="a11y-saved-text"><span class="a11y-saved-title">${h(entry.title || "Sem título")}</span>` +
    `<span class="a11y-saved-url">${h(entry.url)}</span>` +
    `<span class="a11y-muted">${h(formatAnalyzedAt(entry.analyzedAt))} · ${h(entry.levelLabel || "")}${entry.withReader ? " · com o leitor" : ""}</span>` +
    `<span>${h(countsLine(entry))}</span></div>` +
    '<div class="a11y-node-actions">' +
    `<button class="a11y-mini" type="button" data-a11y-open-saved="${h(entry.id)}" aria-label="${h(`Abrir relatório de ${entry.title || entry.url}`)}"${qaSelectorAttr("accessibility-item-button-open-saved", entry.id)}><span>Abrir</span></button>` +
    `<button class="a11y-mini is-danger" type="button" data-a11y-delete-saved="${h(entry.id)}" aria-label="${h(`Excluir relatório de ${entry.title || entry.url}`)}"${qaSelectorAttr("accessibility-item-button-delete-saved", entry.id)}><span>Excluir</span></button>` +
    "</div></li>").join("");
}
