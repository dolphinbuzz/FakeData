// Modelo de problema da aba Acessibilidade: transforma o resultado cru da análise (axe-core e
// checagens próprias, vindos do content script) em problemas com gravidade, critério WCAG ou
// "Boa prática", textos em português e os elementos afetados. Lógica pura, sem DOM.
import { RULE_TEXTS } from "../data/a11y-rule-texts.js";
import { AXE_RULE_TEXTS_PT } from "../data/axe-texts-pt-br.js";
import { failureSummaryPt } from "./a11y-failure-summary.js";
import {
  DEFAULT_LEVEL_ID,
  conformanceOf,
  isBestPractice,
  isIgnoredRule,
  matchesLevel,
  wcagCriteria
} from "./a11y-levels.js";

// A gravidade é sempre mostrada com ícone e palavra, nunca só com cor.
export const SEVERITIES = Object.freeze([
  Object.freeze({ id: "critical", label: "Crítico", plural: "críticos" }),
  Object.freeze({ id: "serious", label: "Grave", plural: "graves" }),
  Object.freeze({ id: "moderate", label: "Moderado", plural: "moderados" }),
  Object.freeze({ id: "minor", label: "Leve", plural: "leves" }),
  Object.freeze({ id: "review", label: "Para conferir", plural: "para conferir" })
]);

const SEVERITY_IDS = SEVERITIES.map((severity) => severity.id);
const IMPACTS = new Set(["critical", "serious", "moderate", "minor"]);

export function severityLabel(severityId) {
  const found = SEVERITIES.find((severity) => severity.id === severityId);
  return found ? found.label : "";
}

function severityOf(result) {
  // "incomplete" do axe: a regra não conseguiu decidir sozinha (ex.: texto sobre imagem).
  if (result.outcome === "incomplete") return "review";
  return IMPACTS.has(result.impact) || result.impact === "review" ? result.impact : "moderate";
}

function toNode(node) {
  return {
    selector: typeof node.selector === "string" && node.selector ? node.selector : null,
    html: String(node.html || ""),
    summary: String(node.summary || failureSummaryPt(node.checks)),
    label: String(node.label || "")
  };
}

function toIssue(result) {
  const tags = Array.isArray(result.tags) ? result.tags : [];
  const texts = RULE_TEXTS[result.ruleId] || {};
  const axeTexts = result.source === "FakeData" ? {} : AXE_RULE_TEXTS_PT[result.ruleId] || {};
  const severity = severityOf(result);
  return {
    key: `${result.source}:${result.ruleId}:${result.outcome}`,
    ruleId: String(result.ruleId),
    source: result.source === "FakeData" ? "FakeData" : "axe-core",
    outcome: result.outcome,
    severity,
    kind: isBestPractice(tags) ? "best-practice" : "wcag",
    tags,
    criteria: wcagCriteria(tags),
    conformance: conformanceOf(tags),
    // Só textos fixos dos catálogos (ou o id da regra): o help/description que vem da página não
    // é usado, porque estes campos não passam pela limpeza dos valores (a11y-field-values.js).
    title: texts.title || axeTexts.help || String(result.ruleId),
    summary: texts.summary || axeTexts.description || "",
    why: texts.why || "",
    fix: texts.fix || "",
    example: texts.example || "",
    nodes: result.nodes.map(toNode)
  };
}

// Gravidade primeiro; na mesma gravidade, critério WCAG antes de boa prática e depois quem
// afeta mais elementos.
function bySeverity(a, b) {
  return SEVERITY_IDS.indexOf(a.severity) - SEVERITY_IDS.indexOf(b.severity) ||
    Number(a.kind === "best-practice") - Number(b.kind === "best-practice") ||
    b.nodes.length - a.nodes.length;
}

export function mapAuditToIssues(raw) {
  const results = raw && Array.isArray(raw.results) ? raw.results : [];
  return results
    .filter((result) => result && result.ruleId && Array.isArray(result.nodes) && result.nodes.length)
    .filter((result) => !isIgnoredRule(result.tags))
    .map(toIssue)
    .sort(bySeverity);
}

// Visão atual: nível WCAG, gravidades marcadas e se as boas práticas aparecem.
export function filterIssues(issues, {
  levelId = DEFAULT_LEVEL_ID,
  severities = SEVERITY_IDS,
  showBestPractices = true
} = {}) {
  const shownSeverities = new Set(severities);
  return (issues || []).filter((issue) => {
    if (!shownSeverities.has(issue.severity)) return false;
    if (issue.kind === "best-practice") return showBestPractices;
    return matchesLevel(issue.tags, levelId);
  });
}

export function countBySeverity(issues) {
  const counts = Object.fromEntries(SEVERITY_IDS.map((id) => [id, 0]));
  (issues || []).forEach((issue) => { counts[issue.severity] += 1; });
  return counts;
}

// Elementos distintos: o mesmo seletor em duas regras conta uma vez; sem seletor (iframe,
// shadow DOM) cada ocorrência conta separada.
export function totals(issues) {
  const selectors = new Set();
  let withoutSelector = 0;
  (issues || []).forEach((issue) => issue.nodes.forEach((node) => {
    if (node.selector) selectors.add(node.selector);
    else withoutSelector += 1;
  }));
  return { issues: (issues || []).length, elements: selectors.size + withoutSelector };
}

export function rulesChecked(rules, levelId, includeBestPractices) {
  return (rules || []).filter((rule) => {
    if (isIgnoredRule(rule.tags)) return false;
    if (isBestPractice(rule.tags)) return Boolean(includeBestPractices);
    return matchesLevel(rule.tags, levelId);
  }).length;
}
