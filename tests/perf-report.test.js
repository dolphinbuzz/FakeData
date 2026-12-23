// Exportações, comparação e limites de armazenamento da aba Performance.
import { describe, expect, it } from "vitest";
import { buildReport } from "../src/scripts/domain/perf-analysis.js";
import { compareReports } from "../src/scripts/domain/perf-compare.js";
import { exportFilename, formatMeasuredAt, reportSummaryMarkdown, reportToCsv, reportToHtml, reportToJson, reportToMarkdown } from "../src/scripts/domain/perf-report.js";
import { MAX_REPORT_BYTES, MAX_SAVED_REPORTS, MAX_TOTAL_REPORT_BYTES, planSave, removeEntries, sanitizeIndex, totalSavedBytes } from "../src/scripts/domain/perf-report-store.js";
import { MAX_TOTAL_REPORT_BYTES as MAX_A11Y_BYTES } from "../src/scripts/domain/a11y-report-store.js";
import { performanceSample } from "./fixtures/performance-sample.js";

const at = "2026-12-22T14:32:00";
const make = (samples = [performanceSample()], meta = {}) => buildReport(samples, { id: "perf-1", measuredAt: at, mode: "reload", simulation: { network: "off", cpu: 1 }, ...meta });
const withMetrics = (metrics, meta) => make([performanceSample({ metrics })], meta);

describe("exportações", () => {
  const formats = { markdown: reportToMarkdown, csv: reportToCsv, json: reportToJson, html: reportToHtml, resumo: reportSummaryMarkdown };

  it.each(Object.keys(formats))("%s traz o endereço, a data, as medidas e como foi medido", (name) => {
    const text = formats[name](make());
    expect(text).toContain("https://loja.test/vitrine");
    expect(text).toMatch(name === "json" ? /"lcp": 4390/ : /4,39 s|4390/);
    expect(text).toMatch(/desta máquina|"mode": "reload"|recarga/);
  });

  it("INP que não foi medido aparece como não medido, nunca como zero", () => {
    expect(JSON.parse(reportToJson(make())).metrics.inp).toBeNull();
    expect(reportToMarkdown(make())).toMatch(/INP.*não medido/);
    expect(reportToCsv(make())).toMatch(/"INP","","ms","não medido"/);
  });

  it("tamanho não informado não vira zero em nenhum formato", () => {
    const pixel = JSON.parse(reportToJson(make())).resources.find((item) => item.url.endsWith("pixel.js"));
    expect(pixel.bytes).toBeNull();
    expect(reportToMarkdown(make())).toContain("1 arquivo de outra origem não informa o tamanho");
    expect(reportToCsv(make())).toContain('"https://cdn.x.test/pixel.js","","bytes","não informado"');
  });

  it("declara recarga sem cache, simulação e aplicação de página única", () => {
    const text = reportToMarkdown(make([performanceSample({ spa: true })], { simulation: { network: "slow4g", cpu: 4 } }));
    expect(text).toContain("sem usar o cache");
    expect(text).toContain("com rede 4G lento e processador 4 vezes mais lento");
    expect(text).toContain("sem recarregar");
    expect(reportToMarkdown(make(undefined, { mode: "current" }))).toContain("carregamento que já tinha acontecido");
  });

  it("limpeza parcial aparece em todos os formatos", () => {
    const report = make([performanceSample({ partialCleanup: true })]);
    Object.values(formats).forEach((format) => expect(format(report)).toMatch(/texto demais|"partialCleanup": true/));
    expect(reportToMarkdown(make())).not.toContain("texto demais");
  });

  it("texto da página é escapado em cada formato", () => {
    const report = make();
    report.page.url = "https://loja.test/<img src=x>|`a`";
    report.findings = [{ kind: "image", title: "<b>x</b>|y", detail: "=1+1", fix: "f", selector: "#a|`b`" }];
    expect(reportToHtml(report)).not.toContain("<img src=x>");
    expect(reportToHtml(report)).not.toContain("<b>x</b>");
    expect(reportToMarkdown(report)).toContain("\\<b\\>x\\</b\\>\\|y");
    report.resources = [{ url: "=cmd()", type: "image", bytes: 1, start: 0, end: 1 }];
    expect(reportToCsv(report)).toContain("\"'=cmd()\"");
  });

  it("HTML é um arquivo só, sem rede e sem script", () => {
    const html = reportToHtml(make());
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/<script|src=|<link/);
    expect(new DOMParser().parseFromString(html, "text/html").querySelectorAll("table").length).toBeGreaterThan(2);
  });

  it("resumo é curto, para colar no bug", () => {
    const lines = reportSummaryMarkdown(make()).split("\n");
    expect(lines.length).toBeLessThanOrEqual(6);
    expect(lines.join("\n")).toContain("banner-verao.png pesa 2,1 MB");
  });

  it("nome do arquivo e data", () => {
    expect(formatMeasuredAt(at)).toBe("22/12/2026 às 14:32");
    expect(formatMeasuredAt("x")).toBe("");
    expect(exportFilename(make(), "md")).toBe("performance-loja-test-2026-12-22-1432.md");
  });
});

describe("compareReports", () => {
  const before = withMetrics({ lcp: 5120, cls: 0.19, fcp: 1980, ttfb: 430, load: 5000 }, { id: "a", measuredAt: "2026-12-20T10:05:00" });
  const after = withMetrics({ lcp: 4390, cls: 0.04, fcp: 1910, ttfb: 600, load: 5000 }, { id: "b" });

  it("ordena da mais antiga para a mais nova, com sinal e palavra", () => {
    const result = compareReports(after, before);
    expect(result.before.id).toBe("a");
    const rows = Object.fromEntries(result.rows.map((row) => [row.id, row]));
    expect(rows.lcp).toMatchObject({ change: "−14%", verdict: "melhorou" });
    expect(rows.cls).toMatchObject({ change: "−79%", verdict: "melhorou" });
    expect(rows.fcp).toMatchObject({ change: "−4%", verdict: "quase igual" });
    expect(rows.ttfb).toMatchObject({ change: "+40%", verdict: "piorou" });
    expect(rows.load).toMatchObject({ change: "0%", verdict: "quase igual" });
  });

  it("medida que falta em uma das duas fica fora", () => {
    expect(compareReports(before, after).rows.map((row) => row.id)).not.toContain("inp");
    expect(compareReports({ ...before, metrics: { ...before.metrics, lcp: null } }, after).rows.map((row) => row.id)).not.toContain("lcp");
  });

  it("exatamente 10% já conta como mudança e 9% não", () => {
    const of = (lcp) => compareReports({ ...before, metrics: { ...before.metrics, lcp: 1000 } }, { ...after, metrics: { ...after.metrics, lcp } }).rows[0].verdict;
    expect(of(1100)).toBe("piorou");
    expect(of(1090)).toBe("quase igual");
  });

  it("partindo de CLS zero não divide por zero", () => {
    const of = (cls) => compareReports({ ...before, metrics: { ...before.metrics, cls: 0 } }, { ...after, metrics: { ...after.metrics, cls } }).rows.find((row) => row.id === "cls");
    expect(of(0)).toMatchObject({ change: "0%", verdict: "quase igual" });
    expect(of(0.004)).toMatchObject({ change: "", verdict: "quase igual" });
    expect(of(0.2)).toMatchObject({ change: "", verdict: "piorou" });
  });

  it("avisa quando as condições são diferentes", () => {
    expect(compareReports(before, after).warnings).toEqual([]);
    expect(compareReports(before, after).conditions).toBe("As duas têm 1 medição, com recarga, sem simulação de rede ou de processador.");
    const other = make([performanceSample({ page: { url: "https://loja.test/checkout" } }), performanceSample()], { mode: "current", simulation: { network: "3g", cpu: 1 } });
    const { warnings } = compareReports(before, { ...other, page: { url: "https://loja.test/checkout" } });
    expect(warnings.join(" ")).toMatch(/páginas diferentes/);
    expect(warnings.join(" ")).toMatch(/simulação/);
    expect(warnings.join(" ")).toMatch(/recarreg/);
  });
});

describe("limites do armazenamento", () => {
  const entries = (count, bytes = 10) => Array.from({ length: count }, (_, index) => ({ id: `r${index}`, bytes }));

  it("guarda o relatório e um resumo para a lista", () => {
    const plan = planSave([], make(), at);
    expect(plan.ok).toBe(true);
    expect(plan.index[0]).toMatchObject({ id: "perf-1", url: "https://loja.test/vitrine", lcp: 4390, runs: 1, mode: "reload", simulated: false });
    expect(plan.index[0].bytes).toBeGreaterThan(500);
  });

  it("recusa o 21º, mas salvar de novo o mesmo substitui", () => {
    const full = entries(MAX_SAVED_REPORTS);
    expect(planSave(full, make(), at)).toEqual({ ok: false, reason: "limit" });
    expect(planSave(full, make(undefined, { id: "r3" }), at).index).toHaveLength(MAX_SAVED_REPORTS);
  });

  it("recusa relatório grande demais e soma acima do total", () => {
    const huge = { ...make(), resources: [{ url: "x".repeat(MAX_REPORT_BYTES) }] };
    expect(planSave([], huge, at)).toEqual({ ok: false, reason: "too-large" });
    expect(planSave(entries(2, MAX_TOTAL_REPORT_BYTES / 2), make(), at)).toEqual({ ok: false, reason: "total" });
  });

  it("um relatório comum cabe, e o total convive com o da Acessibilidade nos 10 MB", () => {
    const resources = Array.from({ length: 500 }, (_, index) => ({ url: `https://loja.test/assets/arquivo-com-nome-comprido-${index % 90}.png`, type: "image", bytes: 1000, start: 0, end: 10, blocking: false, cached: false }));
    expect(planSave([], make(Array.from({ length: 10 }, () => performanceSample({ resources }))), at).ok).toBe(true);
    expect(MAX_TOTAL_REPORT_BYTES + MAX_A11Y_BYTES).toBeLessThanOrEqual(6 * 1024 * 1024);
  });

  it("índice estragado não derruba a lista", () => {
    expect(sanitizeIndex("x")).toEqual([]);
    expect(sanitizeIndex([null, { id: "" }, { id: "a" }])).toEqual([{ id: "a" }]);
    expect(totalSavedBytes([{ id: "a", bytes: 5 }, { id: "b" }])).toBe(5);
    expect(removeEntries(entries(3), ["r0", "r2"]).map((item) => item.id)).toEqual(["r1"]);
  });
});
