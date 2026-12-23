import { describe, expect, it } from "vitest";
import { METRICS, bandPosition, cumulativeLayoutShift, formatBytes, formatMetric, formatMs, interactionToNextPaint, median, metricById, rateMetric } from "../src/scripts/domain/perf-metrics.js";

describe("faixas oficiais do web.dev", () => {
  it.each([
    ["lcp", 2500, 4000], ["cls", 0.1, 0.25], ["inp", 200, 500], ["fcp", 1800, 3000], ["ttfb", 800, 1800]
  ])("%s: bom até %s e ruim acima de %s, com o limite na faixa melhor", (id, good, poor) => {
    const step = id === "cls" ? 0.001 : 1;
    expect(rateMetric(id, good)).toBe("good");
    expect(rateMetric(id, good + step)).toBe("needs");
    expect(rateMetric(id, poor)).toBe("needs");
    expect(rateMetric(id, poor + step)).toBe("poor");
  });

  it("sem valor não tem nota (nem vira zero)", () => {
    expect(rateMetric("inp", null)).toBe("none");
    expect(rateMetric("inp", undefined)).toBe("none");
    expect(rateMetric("cls", 0)).toBe("good");
  });

  it("mostra as cinco medidas na ordem da proposta", () => {
    expect(METRICS.map((metric) => metric.id)).toEqual(["lcp", "cls", "inp", "fcp", "ttfb"]);
  });
});

describe("cumulativeLayoutShift: maior janela de sessão", () => {
  it("soma o que está a menos de 1 s e recomeça depois disso", () => {
    expect(cumulativeLayoutShift([
      { value: 0.1, startTime: 0 }, { value: 0.05, startTime: 900 }, { value: 0.12, startTime: 2500 }
    ])).toBeCloseTo(0.15);
  });

  it("fecha a janela em 5 s mesmo sem pausa", () => {
    const shifts = Array.from({ length: 10 }, (_, index) => ({ value: 0.1, startTime: index * 900 }));
    expect(cumulativeLayoutShift(shifts)).toBeCloseTo(0.6);
  });

  it("ignora mudança causada pela pessoa e lista vazia dá 0", () => {
    expect(cumulativeLayoutShift([{ value: 0.4, startTime: 5, hadRecentInput: true }])).toBe(0);
    expect(cumulativeLayoutShift([])).toBe(0);
  });
});

describe("interactionToNextPaint", () => {
  it("sem interação não existe INP", () => {
    expect(interactionToNextPaint([])).toBeNull();
    expect(interactionToNextPaint([{ interactionId: 0, duration: 900, entryType: "event" }])).toBeNull();
  });

  it("junta os eventos da mesma interação e pega a pior", () => {
    expect(interactionToNextPaint([
      { interactionId: 1, duration: 40 }, { interactionId: 1, duration: 264 }, { interactionId: 2, duration: 80 }
    ])).toEqual({ value: 264, interactions: 2 });
  });

  it("descarta uma a cada 50 interações (percentil 98)", () => {
    const entries = Array.from({ length: 50 }, (_, index) => ({ interactionId: index + 1, duration: index === 7 ? 900 : 100 + index }));
    expect(interactionToNextPaint(entries).value).toBe(149);
    // O total real pode ser maior que o de eventos lentos recebidos.
    expect(interactionToNextPaint(entries.slice(0, 10), 120)).toEqual({ value: 108, interactions: 120 });
  });

  it("usa a primeira interação quando o evento não traz id", () => {
    expect(interactionToNextPaint([{ entryType: "first-input", duration: 24 }])).toEqual({ value: 24, interactions: 1 });
  });
});

describe("mediana e formatos", () => {
  it("mediana ignora valores ausentes e não altera a lista", () => {
    const list = [3, 1, null, 2];
    expect(median(list)).toBe(2);
    expect(list).toEqual([3, 1, null, 2]);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([null, undefined])).toBeNull();
  });

  it("tempos, CLS e tamanhos em português", () => {
    expect(formatMs(420.4)).toBe("420 ms");
    expect(formatMs(999.6)).toBe("1,00 s");
    expect(formatMs(4390)).toBe("4,39 s");
    expect(formatMetric("cls", 0.0412)).toBe("0,04");
    expect(formatMetric("lcp", null)).toBe("não medido");
    expect(formatBytes(2_100_000)).toBe("2,1 MB");
    expect(formatBytes(812_400)).toBe("812 KB");
    expect(formatBytes(1)).toBe("1 KB");
    expect(formatBytes(0)).toBe("0 KB");
    expect(formatBytes(null)).toBe("não informado");
  });

  it("posição na faixa: cada terço é uma nota e nunca passa da ponta", () => {
    const lcp = metricById("lcp");
    expect(bandPosition(lcp, 1250)).toBeCloseTo(1 / 6);
    expect(bandPosition(lcp, 2500)).toBeCloseTo(1 / 3);
    expect(bandPosition(lcp, 4000)).toBeCloseTo(2 / 3);
    expect(bandPosition(lcp, 90000)).toBe(0.97);
  });
});
