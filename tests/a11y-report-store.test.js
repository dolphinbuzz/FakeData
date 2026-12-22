import { describe, expect, it } from "vitest";
import {
  MAX_HTML_LENGTH,
  MAX_NODES_PER_ISSUE,
  MAX_READER_ROWS,
  MAX_REPORT_BYTES,
  MAX_SAVED_REPORTS,
  MAX_TOTAL_REPORT_BYTES,
  totalSavedBytes,
  compactReport,
  indexEntry,
  planSave,
  removeEntry,
  sanitizeIndex
} from "../src/scripts/domain/a11y-report-store.js";

const view = { levelId: "wcag21aa", severities: ["critical", "serious", "moderate", "minor", "review"], showBestPractices: true };

function report(overrides = {}) {
  return {
    version: 1,
    id: "a11y-abc",
    page: { title: "Cadastro", url: "https://loja.test/cadastro" },
    analyzedAt: "2026-12-21T17:32:00.000Z",
    durationMs: 900,
    withReader: false,
    axeVersion: "4.14.1",
    rules: [],
    issues: [{
      key: "k", ruleId: "button-name", source: "axe-core", outcome: "violation", severity: "critical", kind: "wcag",
      tags: ["wcag2a", "wcag412"], criteria: ["4.1.2"], conformance: "A", title: "Botão sem nome", summary: "", why: "", fix: "", example: "",
      nodes: [{ selector: "#a", html: "<button>", summary: "", label: "" }]
    }],
    reader: null,
    ...overrides
  };
}

describe("compactReport", () => {
  it("corta trechos de HTML longos e limita elementos por problema, guardando quantos ficaram de fora", () => {
    const nodes = Array.from({ length: MAX_NODES_PER_ISSUE + 5 }, (_, i) => ({ selector: `#n${i}`, html: "x".repeat(MAX_HTML_LENGTH + 50), summary: "", label: "" }));
    const compact = compactReport(report({ issues: [{ ...report().issues[0], nodes }] }));
    expect(compact.issues[0].nodes).toHaveLength(MAX_NODES_PER_ISSUE);
    expect(compact.issues[0].omittedNodes).toBe(5);
    expect(compact.issues[0].nodes[0].html).toHaveLength(MAX_HTML_LENGTH + 1);
    expect(compact.issues[0].nodes[0].html.endsWith("…")).toBe(true);
  });

  it("limita as linhas do leitor", () => {
    const rows = Array.from({ length: MAX_READER_ROWS + 10 }, () => ({ name: "a" }));
    const compact = compactReport(report({ withReader: true, reader: { reading: rows, tab: rows } }));
    expect(compact.reader.reading).toHaveLength(MAX_READER_ROWS);
    expect(compact.reader.tab).toHaveLength(MAX_READER_ROWS);
  });

  it("não altera o relatório original", () => {
    const original = report();
    compactReport(original);
    expect(original.issues[0].omittedNodes).toBeUndefined();
  });
});

describe("indexEntry", () => {
  it("resume o relatório para a lista: data, página, nível e totais", () => {
    expect(indexEntry(report(), view, "2026-12-21T18:00:00.000Z", 1234)).toEqual({
      id: "a11y-abc",
      savedAt: "2026-12-21T18:00:00.000Z",
      analyzedAt: "2026-12-21T17:32:00.000Z",
      title: "Cadastro",
      url: "https://loja.test/cadastro",
      levelId: "wcag21aa",
      levelLabel: "WCAG 2.1 AA",
      withReader: false,
      counts: { critical: 1, serious: 0, moderate: 0, minor: 0, review: 0 },
      issues: 1,
      elements: 1,
      bytes: 1234
    });
  });
});

describe("planSave", () => {
  const now = "2026-12-21T18:00:00.000Z";

  it("salva no topo da lista", () => {
    const older = indexEntry(report({ id: "velho" }), view, now);
    const plan = planSave([older], report(), view, now);
    expect(plan.ok).toBe(true);
    expect(plan.index.map((entry) => entry.id)).toEqual(["a11y-abc", "velho"]);
    expect(plan.report.id).toBe("a11y-abc");
  });

  it("salvar de novo o mesmo relatório substitui em vez de duplicar", () => {
    const first = planSave([], report(), view, now);
    const again = planSave(first.index, report(), { ...view, levelId: "wcag22aa" }, now);
    expect(again.ok).toBe(true);
    expect(again.index).toHaveLength(1);
    expect(again.index[0].levelId).toBe("wcag22aa");
  });

  it("recusa quando chega no limite de relatórios", () => {
    const full = Array.from({ length: MAX_SAVED_REPORTS }, (_, i) => indexEntry(report({ id: `r${i}` }), view, now));
    expect(planSave(full, report(), view, now)).toEqual({ ok: false, reason: "limit" });
  });

  it("recusa relatório grande demais mesmo depois de compactado", () => {
    const big = report({ rules: [{ id: "x".repeat(MAX_REPORT_BYTES), tags: [], outcome: "pass" }] });
    expect(planSave([], big, view, now)).toEqual({ ok: false, reason: "too-large" });
  });
});

describe("limite total dos relatórios salvos", () => {
  const now = "2026-12-21T18:00:00.000Z";

  it("cada item do índice guarda o tamanho do relatório", () => {
    const plan = planSave([], report(), view, now);
    expect(plan.entry.bytes).toBeGreaterThan(100);
    expect(totalSavedBytes(plan.index)).toBe(plan.entry.bytes);
  });

  it("recusa quando a soma passaria do limite total, mesmo abaixo de 20 relatórios", () => {
    const heavy = Array.from({ length: 9 }, (_, i) => ({ id: `r${i}`, bytes: 500 * 1024 }));
    expect(totalSavedBytes(heavy)).toBeGreaterThan(MAX_TOTAL_REPORT_BYTES - 100 * 1024);
    expect(planSave(heavy, report(), view, now)).toEqual({ ok: false, reason: "total" });
  });

  it("substituir um relatório desconta o tamanho antigo dele", () => {
    const heavy = Array.from({ length: 8 }, (_, i) => ({ id: i === 0 ? "a11y-abc" : `r${i}`, bytes: 520 * 1024 }));
    expect(planSave(heavy, report(), view, now).ok).toBe(true);
  });

  it("item sem tamanho (lixo ou formato antigo) conta como zero", () => {
    expect(totalSavedBytes([{ id: "a" }, { id: "b", bytes: "x" }, { id: "c", bytes: 10 }])).toBe(10);
  });
});

describe("removeEntry e sanitizeIndex", () => {
  it("tira o relatório da lista pelo id", () => {
    const index = [{ id: "a" }, { id: "b" }];
    expect(removeEntry(index, "a")).toEqual([{ id: "b" }]);
  });

  it("ignora lixo vindo do storage", () => {
    expect(sanitizeIndex(null)).toEqual([]);
    expect(sanitizeIndex([{ id: "ok", url: "u" }, null, { url: "sem id" }, "x"])).toEqual([{ id: "ok", url: "u" }]);
  });
});
