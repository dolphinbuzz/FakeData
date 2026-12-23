// Regras para guardar relatórios de acessibilidade em chrome.storage.local (lógica pura; o
// acesso ao storage fica em services/a11y-reports-repository.js). O relatório guarda trechos
// da página analisada, então há limite de quantidade e de tamanho: o storage.local da
// extensão tem 10 MB, dividido com mapeamentos, temas e histórico.
import { findLevel } from "./a11y-levels.js";
import { countBySeverity, filterIssues, totals } from "./a11y-issues.js";

export const MAX_SAVED_REPORTS = 20;
export const MAX_REPORT_BYTES = 512 * 1024;
// Soma de todos os relatórios: deixa a maior parte dos 10 MB do storage.local para o resto.
export const MAX_TOTAL_REPORT_BYTES = 4 * 1024 * 1024;
export const MAX_NODES_PER_ISSUE = 100;
export const MAX_HTML_LENGTH = 400;
export const MAX_READER_ROWS = 1000;

function truncate(text, max) {
  const value = String(text || "");
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export function compactReport(report) {
  return {
    ...report,
    issues: (report.issues || []).map((issue) => {
      const omitted = Math.max(0, issue.nodes.length - MAX_NODES_PER_ISSUE) + (issue.omittedNodes || 0);
      return {
        ...issue,
        nodes: issue.nodes.slice(0, MAX_NODES_PER_ISSUE).map((node) => ({ ...node, html: truncate(node.html, MAX_HTML_LENGTH) })),
        ...(omitted ? { omittedNodes: omitted } : {})
      };
    }),
    reader: report.reader
      ? {
        reading: (report.reader.reading || []).slice(0, MAX_READER_ROWS),
        tab: (report.reader.tab || []).slice(0, MAX_READER_ROWS)
      }
      : null
  };
}

// Relatórios salvos quando a extensão se chamava FakeData trazem o nome antigo na origem e no
// id das checagens próprias; a tela e as exportações esperam o atual (ADR 023).
export function upgradeSavedReport(report) {
  if (!Array.isArray(report.issues)) return report;
  return {
    ...report,
    issues: report.issues.map((issue) => {
      if (!issue || issue.source !== "FakeData") return issue;
      const ruleId = String(issue.ruleId).replace(/^fakedata-/, "qatools-");
      return { ...issue, source: "QATools", ruleId, key: `QATools:${ruleId}:${issue.outcome}` };
    })
  };
}

// Item da lista "Relatórios salvos": o que a pessoa vê sem abrir o relatório.
export function indexEntry(report, view, savedAt, bytes = 0) {
  const level = findLevel(view && view.levelId);
  const issues = filterIssues(report.issues, { levelId: level.id, showBestPractices: !(view && view.showBestPractices === false) });
  const confirmed = issues.filter((issue) => issue.severity !== "review");
  const sum = totals(confirmed);
  return {
    id: report.id,
    savedAt,
    analyzedAt: report.analyzedAt,
    title: report.page.title,
    url: report.page.url,
    levelId: level.id,
    levelLabel: level.label,
    withReader: Boolean(report.withReader && report.reader),
    counts: countBySeverity(issues),
    issues: sum.issues,
    elements: sum.elements,
    bytes
  };
}

function byteLength(value) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

export function planSave(index, report, view, savedAt) {
  const current = sanitizeIndex(index);
  const replacing = current.some((entry) => entry.id === report.id);
  if (!replacing && current.length >= MAX_SAVED_REPORTS) return { ok: false, reason: "limit" };
  const compact = compactReport(report);
  const bytes = byteLength(compact);
  if (bytes > MAX_REPORT_BYTES) return { ok: false, reason: "too-large" };
  const others = current.filter((entry) => entry.id !== report.id);
  if (totalSavedBytes(others) + bytes > MAX_TOTAL_REPORT_BYTES) return { ok: false, reason: "total" };
  const entry = indexEntry(compact, view, savedAt, bytes);
  return { ok: true, entry, report: compact, index: [entry, ...others] };
}

export function totalSavedBytes(index) {
  return sanitizeIndex(index).reduce((sum, entry) => sum + (Number.isFinite(entry.bytes) ? entry.bytes : 0), 0);
}

export function removeEntry(index, id) {
  return sanitizeIndex(index).filter((entry) => entry.id !== id);
}

export function sanitizeIndex(raw) {
  return Array.isArray(raw)
    ? raw.filter((entry) => entry && typeof entry === "object" && typeof entry.id === "string" && entry.id)
    : [];
}
