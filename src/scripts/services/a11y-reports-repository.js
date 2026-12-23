// Relatórios de acessibilidade salvos em chrome.storage.local, com callbacks e checagem de
// chrome.runtime.lastError. O índice (resumos para a lista) fica numa chave e cada relatório
// na sua, para a lista abrir sem ler todos os relatórios. Nada sai do navegador.
import { planSave, removeEntry, sanitizeIndex, upgradeSavedReport } from "../domain/a11y-report-store.js";

export const REPORTS_INDEX_KEY = "fakedata-a11y-reports";

export function reportStorageKey(id) {
  return `fakedata-a11y-report-${id}`;
}

function lastError() {
  const error = chrome.runtime.lastError;
  return error ? new Error(error.message || String(error)) : null;
}

export function listSavedReports(callback) {
  chrome.storage.local.get({ [REPORTS_INDEX_KEY]: [] }, (result) => {
    const error = lastError();
    if (error) {
      callback(error, []);
      return;
    }
    callback(null, sanitizeIndex(result && result[REPORTS_INDEX_KEY]));
  });
}

// callback(error, { saved, reason?, entry?, index })
export function saveReport(report, view, callback) {
  listSavedReports((readError, index) => {
    if (readError) {
      callback(readError, { saved: false, index });
      return;
    }
    const plan = planSave(index, report, view, new Date().toISOString());
    if (!plan.ok) {
      callback(null, { saved: false, reason: plan.reason, index });
      return;
    }
    chrome.storage.local.set({ [reportStorageKey(report.id)]: plan.report, [REPORTS_INDEX_KEY]: plan.index }, () => {
      const error = lastError();
      if (error) {
        console.error("Não foi possível salvar o relatório de acessibilidade.", error);
        callback(error, { saved: false, index });
        return;
      }
      callback(null, { saved: true, entry: plan.entry, index: plan.index });
    });
  });
}

export function loadReport(id, callback) {
  const key = reportStorageKey(id);
  chrome.storage.local.get({ [key]: null }, (result) => {
    const error = lastError();
    if (error) {
      callback(error, null);
      return;
    }
    const report = result && result[key];
    callback(null, report && typeof report === "object" ? upgradeSavedReport(report) : null);
  });
}

// callback(error, índice atualizado)
export function deleteReport(id, callback) {
  chrome.storage.local.remove(reportStorageKey(id), () => {
    const removeError = lastError();
    if (removeError) {
      callback(removeError, null);
      return;
    }
    listSavedReports((readError, index) => {
      if (readError) {
        callback(readError, index);
        return;
      }
      const next = removeEntry(index, id);
      chrome.storage.local.set({ [REPORTS_INDEX_KEY]: next }, () => {
        const error = lastError();
        callback(error, error ? index : next);
      });
    });
  });
}
