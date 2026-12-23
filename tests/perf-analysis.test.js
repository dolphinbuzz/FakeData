import { describe, expect, it } from "vitest";
import { buildReport, simulationText, summarize, timelineScale } from "../src/scripts/domain/perf-analysis.js";
import { performanceSample } from "./fixtures/performance-sample.js";

const META = { id: "perf-1", measuredAt: "2026-12-22T17:32:00.000Z", mode: "reload", simulation: { network: "off", cpu: 1 } };
const report = (samples = [performanceSample()], meta = {}) => buildReport(samples, { ...META, ...meta });
const run = (lcp, extra = {}) => performanceSample({ metrics: { lcp }, ...extra });
const finding = (result, kind) => result.findings.find((item) => item.kind === kind);
const clean = () => performanceSample({
  metrics: { lcp: 900, cls: 0, fcp: 500, ttfb: 90, load: 1000 }, longTasks: [], slowScripts: [], images: [], shift: null,
  dom: { count: 200, largest: null }, lcpElement: { tag: "h1", width: 10, height: 10, selector: "h1", url: "" },
  resources: [{ url: "https://loja.test/", type: "html", bytes: 3000, start: 0, end: 100, blocking: false, cached: false }]
});

describe("buildReport: mediana das execuções", () => {
  it("cada medida tem a própria mediana e as execuções ficam guardadas", () => {
    const result = report([
      performanceSample({ metrics: { lcp: 4710, cls: 0.04, fcp: 2020 } }),
      performanceSample({ metrics: { lcp: 4180, cls: 0.04, fcp: 1850 } }),
      performanceSample({ metrics: { lcp: 4390, cls: 0.06, fcp: 1910 } })
    ]);
    expect(result.metrics).toMatchObject({ lcp: 4390, cls: 0.04, fcp: 1910, inp: null });
    expect(result.runMetrics.map((item) => item.lcp)).toEqual([4710, 4180, 4390]);
  });

  it("gráfico, peso e lista vêm da execução com LCP mais perto da mediana", () => {
    const result = report([run(9000, { dom: { count: 9, largest: null } }), run(4400, { dom: { count: 7, largest: null } }), run(4000, { dom: { count: 8, largest: null } })]);
    expect(result.dom.count).toBe(7);
    expect(result.detailRun).toBe(2);
  });

  it("o INP vem só da última página, a única que continua aberta", () => {
    const result = report([run(1, { inp: { value: 900, interactions: 1 } }), run(1, { inp: { value: 264, interactions: 2 } })]);
    expect(result.metrics.inp).toBe(264);
    expect(result.interactions).toBe(2);
  });
});

describe("peso", () => {
  it("soma só o que tem tamanho e conta à parte o que não informa", () => {
    const { weight } = report();
    expect(weight.bytes).toBe(38_000 + 90_000 + 58_000 + 812_000 + 2_100_000 + 96_000);
    expect(weight.files).toBe(6);
    expect(weight.unknown).toBe(1);
    expect(weight.types[0]).toEqual({ type: "image", label: "Imagens", count: 1, bytes: 2_100_000 });
    expect(weight.types.map((item) => item.type)).toEqual(["image", "script", "css", "api", "html"]);
  });

  it("guarda no máximo 30 arquivos, os mais pesados primeiro", () => {
    const resources = Array.from({ length: 50 }, (_, index) => ({ url: `https://loja.test/${index}.x`, type: "other", bytes: index || null, start: 0, end: 1, blocking: false, cached: index === 3 }));
    const result = report([performanceSample({ resources })]);
    expect(result.resources).toHaveLength(30);
    expect(result.resources[0].bytes).toBe(49);
    expect(result.weight).toMatchObject({ files: 49, unknown: 1, cached: 1 });
  });
});

describe("o que mais pesa", () => {
  it("imagem maior que o espaço: tamanhos medidos, prioridade e seletor", () => {
    const item = finding(report(), "image");
    expect(item.title).toBe("banner-verao.png pesa 2,1 MB");
    expect(item.detail).toContain("maior conteúdo da tela");
    expect(item.fix).toContain("4.000 × 2.000");
    expect(item.fix).toContain("1.200 × 600");
    expect(item.fix).toContain("WebP ou AVIF");
    expect(item.fix).toContain('fetchpriority="high"');
    expect(item.selector).toBe('[data-testid="hero-banner"]');
  });

  it("não sugere trocar o formato de quem já é WebP nem prioridade de quem não é o LCP", () => {
    const image = { selector: "img", url: "https://loja.test/a.webp", bytes: null, natural: [900, 900], shown: [90, 90], needed: [90, 90] };
    const item = report([performanceSample({ images: [image] })]).findings.find(({ title }) => title.startsWith("a.webp"));
    expect(item.title).toBe("a.webp é maior do que o espaço que ocupa");
    expect(item.fix).not.toMatch(/WebP ou AVIF|fetchpriority/);
  });

  it("imagem pesada no tamanho certo também aparece", () => {
    const item = finding(report([performanceSample({ images: [] })]), "image");
    expect(item.title).toBe("banner-verao.png pesa 2,1 MB");
    expect(item.fix).not.toContain("×");
  });

  it("CSS e scripts que seguram a primeira pintura, separados e com nomes", () => {
    const result = report();
    expect(finding(result, "blocking-css").title).toBe("2 arquivos CSS seguram o primeiro conteúdo");
    expect(finding(result, "blocking-css").detail).toBe("base.css e tema.css. O último chegou em 1,72 s.");
    expect(finding(result, "blocking-script").title).toBe("vendor.js segura o primeiro conteúdo");
  });

  it("arquivo bloqueante que começou depois do primeiro conteúdo não é acusado", () => {
    const resources = [{ url: "https://loja.test/tarde.css", type: "css", bytes: 10, start: 5000, end: 5100, blocking: true, cached: false }];
    expect(finding(report([performanceSample({ resources })]), "blocking-css")).toBeUndefined();
  });

  it("script que trava: tempo medido e tamanho", () => {
    const item = finding(report(), "slow-script");
    expect(item.title).toBe("vendor.js trava a página por 390 ms");
    expect(item.detail).toContain("812 KB");
    // O mesmo arquivo não aparece de novo só pelo peso.
    expect(finding(report(), "heavy-script")).toBeUndefined();
    expect(finding(report([performanceSample({ slowScripts: [] })]), "heavy-script").title).toBe("vendor.js pesa 812 KB");
  });

  it("script embutido e tarefa longa sem autor dizem o que se sabe, sem culpar um arquivo", () => {
    expect(finding(report([performanceSample({ slowScripts: [{ url: "", inline: true, duration: 210 }] })]), "slow-script").title).toBe("Um script dentro da própria página trava a tela por 210 ms");
    const unknown = finding(report([performanceSample({ slowScripts: [] })]), "long-tasks");
    expect(unknown.title).toBe("2 tarefas longas travaram a página por 620 ms");
    expect(unknown.detail).toContain("não informou");
  });

  it("salto de layout, excesso de elementos e servidor lento só acima do limite", () => {
    const bad = report([performanceSample({ metrics: { cls: 0.23, ttfb: 900 } })]);
    expect(finding(bad, "layout-shift")).toMatchObject({ title: "O conteúdo muda de lugar sozinho (CLS 0,23)", selector: "#ofertas" });
    expect(finding(bad, "server").title).toBe("O servidor levou 900 ms para começar a responder");
    expect(finding(bad, "elements")).toMatchObject({ title: "A página tem 1.842 elementos", selector: '[data-testid="product-grid"]' });
    const good = report([clean()]);
    expect(good.findings).toEqual([]);
  });

  it("com rede simulada, a demora do servidor avisa que inclui a simulação", () => {
    const item = finding(report([performanceSample({ metrics: { ttfb: 900 } })], { simulation: { network: "slow4g", cpu: 1 } }), "server");
    expect(item.detail).toContain("rede simulada");
  });
});

describe("summarize", () => {
  it("conta as medidas e diz o fato sobre a maior imagem", () => {
    const summary = summarize(report());
    expect(summary).toMatchObject({ rating: "poor", title: "A página demora a aparecer" });
    expect(summary.detail).toBe("1 medida ruim e 1 para melhorar. O maior conteúdo da tela é uma imagem de 2,1 MB.");
  });

  it("tudo bom, com o INP ainda por medir", () => {
    const summary = summarize(report([clean()]));
    expect(summary).toMatchObject({ rating: "good", title: "A página carrega rápido" });
    expect(summary.detail).toBe("As 4 medidas feitas estão na faixa boa.");
  });

  it("o título segue a pior medida", () => {
    const metrics = { lcp: 900, cls: 0, fcp: 500, ttfb: 90, load: 1000 };
    const of = (extra, inp = null) => summarize(report([{ ...clean(), metrics: { ...metrics, ...extra }, inp }])).title;
    expect(of({ cls: 0.4 })).toBe("O conteúdo muda de lugar sozinho");
    expect(of({}, { value: 700, interactions: 1 })).toBe("A página demora a reagir");
    expect(of({ ttfb: 2000 })).toBe("O servidor demora a responder");
    expect(of({ lcp: 3000 })).toBe("A página pode aparecer mais rápido");
  });

  it("sem nenhuma medida não inventa conclusão", () => {
    const summary = summarize(report([{ ...clean(), metrics: { lcp: null, cls: null, fcp: null, ttfb: null, load: null } }]));
    expect(summary).toMatchObject({ rating: "none", title: "Não deu para medir a página" });
  });
});

describe("linha do tempo", () => {
  it("monta as etapas, junta o que se sobrepõe e omite as vazias", () => {
    const { timeline } = report();
    expect(timeline.rows.map((row) => row.label)).toEqual(["Servidor", "HTML", "CSS e fontes", "JavaScript", "Imagens", "Chamadas de API", "Tarefas longas"]);
    const bars = Object.fromEntries(timeline.rows.map((row) => [row.id, row.bars]));
    expect(bars.server).toEqual([[0, 420]]);
    expect(bars.html).toEqual([[420, 610]]);
    expect(bars.style).toEqual([[630, 1720]]);
    expect(bars["long-tasks"]).toEqual([[1750, 1980], [2500, 2890]]);
    expect(timeline.marks.map((mark) => mark.label)).toEqual(["FCP", "LCP", "Carregada"]);
    expect(report([clean()]).timeline.rows.map((row) => row.id)).toEqual(["server", "html"]);
  });

  it("escala com marcas redondas que cobrem o fim", () => {
    expect(timelineScale(4620)).toEqual({ end: 5000, ticks: [0, 1000, 2000, 3000, 4000, 5000] });
    expect(timelineScale(130)).toEqual({ end: 150, ticks: [0, 50, 100, 150] });
    expect(timelineScale(61000).end).toBeGreaterThanOrEqual(61000);
    expect(timelineScale(0).end).toBeGreaterThan(0);
  });
});

describe("simulationText", () => {
  it("descreve a condição", () => {
    expect(simulationText({ network: "off", cpu: 1 })).toBe("sem simulação de rede ou de processador");
    expect(simulationText({ network: "slow4g", cpu: 4 })).toBe("com rede 4G lento e processador 4 vezes mais lento");
    expect(simulationText({ network: "3g", cpu: 1 })).toBe("com rede 3G");
    expect(simulationText({ network: "off", cpu: 6 })).toBe("com processador 6 vezes mais lento");
  });
});
