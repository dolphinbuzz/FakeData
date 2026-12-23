// Regras para guardar medições de performance em chrome.storage.local (lógica pura; o acesso
// fica em services/perf-reports-repository.js). O storage.local tem 10 MB no total: a
// Acessibilidade usa até 4 MB e estas medições até 1 MB.
import { isSimulated } from "./perf-analysis.js";

export const MAX_SAVED_REPORTS = 20;
export const MAX_REPORT_BYTES = 64 * 1024;
export const MAX_TOTAL_REPORT_BYTES = 1024 * 1024;

export function sanitizeIndex(raw) {
  return Array.isArray(raw) ? raw.filter((entry) => entry && typeof entry === "object" && typeof entry.id === "string" && entry.id) : [];
}

export function totalSavedBytes(index) {
  return sanitizeIndex(index).reduce((sum, entry) => sum + (Number.isFinite(entry.bytes) ? entry.bytes : 0), 0);
}

export function removeEntries(index, ids) {
  return sanitizeIndex(index).filter((entry) => !ids.includes(entry.id));
}

function entryOf(report, savedAt, bytes) {
  return {
    id: report.id,
    savedAt,
    measuredAt: report.measuredAt,
    url: report.page.url,
    lcp: report.metrics.lcp,
    runs: report.runMetrics.length,
    mode: report.mode,
    simulated: isSimulated(report.simulation),
    bytes
  };
}

const sizeOf = (report) => new TextEncoder().encode(JSON.stringify(report)).length;

// Junta o índice com as medições guardadas. Duas janelas salvando ao mesmo tempo deixam uma
// medição fora do índice: ela volta. Item cuja medição foi apagada em outra janela sai.
export function repairIndex(index, storedIds, orphans) {
  const kept = sanitizeIndex(index).filter((entry) => storedIds.includes(entry.id));
  const lost = orphans.filter((report) => report && report.id && report.page && typeof report.page.url === "string" && report.metrics && Array.isArray(report.runMetrics))
    .map((report) => entryOf(report, report.measuredAt, sizeOf(report)));
  return [...kept, ...lost];
}

export function planSave(index, report, savedAt) {
  const current = sanitizeIndex(index);
  const others = current.filter((entry) => entry.id !== report.id);
  if (others.length >= MAX_SAVED_REPORTS) return { ok: false, reason: "limit" };
  const bytes = sizeOf(report);
  if (bytes > MAX_REPORT_BYTES) return { ok: false, reason: "too-large" };
  if (totalSavedBytes(others) + bytes > MAX_TOTAL_REPORT_BYTES) return { ok: false, reason: "total" };
  const entry = entryOf(report, savedAt, bytes);
  return { ok: true, entry, index: [entry, ...others] };
}
