import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import {
  REPORTS_INDEX_KEY,
  deleteReport,
  listSavedReports,
  loadReport,
  reportStorageKey,
  saveReport
} from "../src/scripts/services/a11y-reports-repository.js";
import { MAX_SAVED_REPORTS } from "../src/scripts/domain/a11y-report-store.js";

const view = { levelId: "wcag21aa", severities: ["critical", "serious", "moderate", "minor", "review"], showBestPractices: true };

function report(id = "a11y-1") {
  return {
    version: 1, id, page: { title: "Cadastro", url: "https://loja.test/cadastro" }, analyzedAt: "2026-12-21T17:32:00.000Z",
    durationMs: 900, withReader: false, axeVersion: "4.14.1", rules: [], reader: null,
    issues: [{
      key: "k", ruleId: "label", source: "axe-core", outcome: "violation", severity: "serious", kind: "wcag",
      tags: ["wcag2a", "wcag412"], criteria: ["4.1.2"], conformance: "A", title: "Campo sem rótulo", summary: "", why: "", fix: "", example: "",
      nodes: [{ selector: "#cpf", html: "<input id=\"cpf\">", summary: "", label: "" }]
    }]
  };
}

const call = (fn, ...args) => new Promise((resolve) => fn(...args, (...result) => resolve(result)));

describe("repositório de relatórios de acessibilidade", () => {
  beforeEach(() => {
    globalThis.chrome = createChromeMock();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => { delete globalThis.chrome; });

  it("salva o relatório numa chave própria e o resumo no índice", async () => {
    const [error, result] = await call(saveReport, report(), view);
    expect(error).toBe(null);
    expect(result.saved).toBe(true);
    const data = chrome.__testUtils.getStorageData();
    expect(data[REPORTS_INDEX_KEY].map((entry) => entry.id)).toEqual(["a11y-1"]);
    expect(data[reportStorageKey("a11y-1")].issues[0].title).toBe("Campo sem rótulo");
  });

  it("lista, abre e exclui um relatório salvo", async () => {
    await call(saveReport, report("a"), view);
    await call(saveReport, report("b"), view);
    const [, list] = await call(listSavedReports);
    expect(list.map((entry) => entry.id)).toEqual(["b", "a"]);

    const [, opened] = await call(loadReport, "a");
    expect(opened.id).toBe("a");

    const [deleteError, after] = await call(deleteReport, "a");
    expect(deleteError).toBe(null);
    expect(after.map((entry) => entry.id)).toEqual(["b"]);
    expect(chrome.__testUtils.getStorageData()[reportStorageKey("a")]).toBeUndefined();
  });

  it("abre um relatório salvo como FakeData já com o nome e as regras do QATools", async () => {
    const old = report("antigo");
    old.issues.push({ ...old.issues[0], key: "FakeData:fakedata-placeholder-label:violation", ruleId: "fakedata-placeholder-label", source: "FakeData" });
    await call(saveReport, old, view);
    const [, opened] = await call(loadReport, "antigo");
    expect(opened.issues[0]).toEqual(old.issues[0]);
    expect(opened.issues[1]).toEqual({
      ...old.issues[1], key: "QATools:qatools-placeholder-label:violation", ruleId: "qatools-placeholder-label", source: "QATools"
    });
  });

  it("relatório que não existe abre como null", async () => {
    const [error, opened] = await call(loadReport, "nenhum");
    expect(error).toBe(null);
    expect(opened).toBe(null);
  });

  it("não grava além do limite e avisa o motivo", async () => {
    chrome.__testUtils.setStorageData({
      [REPORTS_INDEX_KEY]: Array.from({ length: MAX_SAVED_REPORTS }, (_, i) => ({ id: `r${i}` }))
    });
    const [error, result] = await call(saveReport, report("novo"), view);
    expect(error).toBe(null);
    expect(result).toMatchObject({ saved: false, reason: "limit" });
    expect(chrome.__testUtils.getStorageData()[reportStorageKey("novo")]).toBeUndefined();
  });

  it("repassa o erro do storage (chrome.runtime.lastError) sem quebrar", async () => {
    globalThis.chrome = createChromeMock({ storageLocalError: "QUOTA_BYTES quota exceeded" });
    const [saveError] = await call(saveReport, report(), view);
    expect(saveError.message).toContain("QUOTA_BYTES");
    const [deleteError] = await call(deleteReport, "a11y-1");
    expect(deleteError.message).toContain("QUOTA_BYTES");
  });

  it("erro na leitura vira lista vazia com o erro", async () => {
    chrome.storage.local.get = vi.fn((defaults, callback) => {
      chrome.runtime.lastError = { message: "falhou" };
      callback(undefined);
      chrome.runtime.lastError = null;
    });
    const [error, list] = await call(listSavedReports);
    expect(error.message).toBe("falhou");
    expect(list).toEqual([]);
    const [loadError, opened] = await call(loadReport, "a");
    expect(loadError.message).toBe("falhou");
    expect(opened).toBe(null);
  });
});
