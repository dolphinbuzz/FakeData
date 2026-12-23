// Medições de performance salvas em chrome.storage.local, com callbacks e checagem de
// chrome.runtime.lastError. Um índice com o resumo de cada uma e uma chave por medição.
import { planSave, removeEntries, sanitizeIndex } from "../domain/perf-report-store.js";

export const PERF_INDEX_KEY = "fakedata-perf-reports";

export function perfReportKey(id) {
  return `fakedata-perf-report-${id}`;
}

function lastError() {
  const error = chrome.runtime.lastError;
  return error ? new Error(error.message || String(error)) : null;
}

export function listPerfReports(callback) {
  chrome.storage.local.get({ [PERF_INDEX_KEY]: [] }, (result) => {
    const error = lastError();
    callback(error, error ? [] : sanitizeIndex(result && result[PERF_INDEX_KEY]));
  });
}

// callback(error, { saved, reason?, index })
export function savePerfReport(report, callback) {
  listPerfReports((readError, index) => {
    if (readError) {
      callback(readError, { saved: false, index });
      return;
    }
    const plan = planSave(index, report, new Date().toISOString());
    if (!plan.ok) {
      callback(null, { saved: false, reason: plan.reason, index });
      return;
    }
    chrome.storage.local.set({ [perfReportKey(report.id)]: report, [PERF_INDEX_KEY]: plan.index }, () => {
      const error = lastError();
      callback(error, error ? { saved: false, index } : { saved: true, index: plan.index });
    });
  });
}

export function loadPerfReport(id, callback) {
  const key = perfReportKey(id);
  chrome.storage.local.get({ [key]: null }, (result) => {
    const error = lastError();
    const report = error ? null : result && result[key];
    callback(error, report && typeof report === "object" ? report : null);
  });
}

// callback(error, índice atualizado)
export function deletePerfReports(ids, callback) {
  chrome.storage.local.remove(ids.map(perfReportKey), () => {
    const removeError = lastError();
    if (removeError) {
      callback(removeError, null);
      return;
    }
    listPerfReports((readError, index) => {
      if (readError) {
        callback(readError, null);
        return;
      }
      const next = removeEntries(index, ids);
      chrome.storage.local.set({ [PERF_INDEX_KEY]: next }, () => {
        const error = lastError();
        callback(error, error ? index : next);
      });
    });
  });
}
