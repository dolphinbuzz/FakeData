// Medições de performance salvas em chrome.storage.local, com callbacks e checagem de
// chrome.runtime.lastError. Um índice com o resumo de cada uma e uma chave por medição.
import { isReadableReport, planSave, removeEntries, repairIndex, sanitizeIndex } from "../domain/perf-report-store.js";

export const PERF_INDEX_KEY = "fakedata-perf-reports";

const REPORT_PREFIX = "fakedata-perf-report-";

export function perfReportKey(id) {
  return `${REPORT_PREFIX}${id}`;
}

function lastError() {
  const error = chrome.runtime.lastError;
  return error ? new Error(error.message || String(error)) : null;
}

// Chaves do storage sem ler os valores, quando o navegador tem getKeys (Chrome 130+).
function readKeys(callback) {
  const { local } = chrome.storage;
  if (typeof local.getKeys === "function") local.getKeys((keys) => callback(lastError(), keys || []));
  else local.get(null, (all) => callback(lastError(), Object.keys(all || {})));
}

export function listPerfReports(callback) {
  readKeys((keysError, keys) => {
    if (keysError) {
      callback(keysError, []);
      return;
    }
    const ids = keys.filter((key) => key.startsWith(REPORT_PREFIX)).map((key) => key.slice(REPORT_PREFIX.length));
    chrome.storage.local.get({ [PERF_INDEX_KEY]: [] }, (result) => {
      const error = lastError();
      if (error) {
        callback(error, []);
        return;
      }
      const index = sanitizeIndex(result && result[PERF_INDEX_KEY]);
      const lost = ids.filter((id) => id && !index.some((entry) => entry.id === id));
      if (!lost.length) {
        callback(null, repairIndex(index, ids, []));
        return;
      }
      chrome.storage.local.get(lost.map(perfReportKey), (reports) => {
        const lostError = lastError();
        callback(lostError, lostError ? [] : repairIndex(index, ids, lost.map((id) => ({ id, report: reports[perfReportKey(id)] }))));
      });
    });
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
    callback(error, isReadableReport(report) ? { ...report, id } : null);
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
