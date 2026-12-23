// Medidas da aba Performance: faixas oficiais do web.dev, cálculo do CLS e do INP a partir das
// entradas do navegador, mediana e formatos em português. Lógica pura, usada na página e no painel.

export const METRICS = Object.freeze([
  Object.freeze({ id: "lcp", short: "LCP", description: "maior conteúdo na tela", good: 2500, poor: 4000, limits: ["2,5 s", "4 s"] }),
  Object.freeze({ id: "cls", short: "CLS", description: "quanto a tela pula sozinha", good: 0.1, poor: 0.25, limits: ["0,1", "0,25"] }),
  Object.freeze({ id: "inp", short: "INP", description: "demora para reagir ao clique", good: 200, poor: 500, limits: ["200 ms", "500 ms"] }),
  Object.freeze({ id: "fcp", short: "FCP", description: "primeiro conteúdo na tela", good: 1800, poor: 3000, limits: ["1,8 s", "3 s"] }),
  Object.freeze({ id: "ttfb", short: "TTFB", description: "servidor começar a responder", good: 800, poor: 1800, limits: ["800 ms", "1,8 s"] })
]);

export const RATING_LABELS = Object.freeze({ good: "Bom", needs: "Precisa melhorar", poor: "Ruim", none: "Sem medida" });

export function metricById(id) {
  return METRICS.find((metric) => metric.id === id) || null;
}

export function isMeasured(value) {
  return typeof value === "number" && Number.isFinite(value);
}

export function rateMetric(id, value) {
  const metric = metricById(id);
  if (!metric || !isMeasured(value)) return "none";
  if (value <= metric.good) return "good";
  return value <= metric.poor ? "needs" : "poor";
}

// Posição (0 a 1) na régua de três terços: bom, precisa melhorar e ruim.
export function bandPosition(metric, value) {
  if (value <= metric.good) return value / metric.good / 3;
  if (value <= metric.poor) return (1 + (value - metric.good) / (metric.poor - metric.good)) / 3;
  return Math.min(0.97, (2 + (value - metric.poor) / metric.poor) / 3);
}

// CLS: maior soma de uma janela de sessão (pausa menor que 1 s, no máximo 5 s de janela).
export function cumulativeLayoutShift(shifts) {
  let worst = 0;
  let current = 0;
  let first = 0;
  let last = 0;
  shifts.filter((shift) => !shift.hadRecentInput).forEach((shift) => {
    if (current && shift.startTime - last < 1000 && shift.startTime - first < 5000) {
      current += shift.value;
    } else {
      current = shift.value;
      first = shift.startTime;
    }
    last = shift.startTime;
    worst = Math.max(worst, current);
  });
  return worst;
}

// INP: a pior interação, sem contar uma a cada 50. `total` é performance.interactionCount,
// porque o navegador só entrega os eventos mais lentos. Sem interação, null.
export function interactionToNextPaint(entries, total = 0) {
  const byInteraction = new Map();
  let firstInput = null;
  entries.forEach((entry) => {
    if (entry.interactionId) {
      byInteraction.set(entry.interactionId, Math.max(byInteraction.get(entry.interactionId) || 0, entry.duration));
    } else if (entry.entryType === "first-input") {
      firstInput = entry.duration;
    }
  });
  if (!byInteraction.size && firstInput !== null) byInteraction.set("first-input", firstInput);
  if (!byInteraction.size) return null;
  const interactions = Math.max(total || 0, byInteraction.size);
  const slowest = [...byInteraction.values()].sort((a, b) => b - a);
  return { value: slowest[Math.min(slowest.length - 1, Math.floor(interactions / 50))], interactions };
}

export function median(values) {
  const sorted = values.filter(isMeasured).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function formatDecimal(value, digits = 1) {
  return value.toFixed(digits).replace(".", ",");
}

export function formatCount(value) {
  return Math.round(value).toLocaleString("pt-BR");
}

export function formatMs(value) {
  if (!isMeasured(value)) return "não medido";
  return Math.round(value) < 1000 ? `${Math.round(value)} ms` : `${formatDecimal(value / 1000, 2)} s`;
}

export function formatBytes(bytes) {
  if (!isMeasured(bytes)) return "não informado";
  if (bytes >= 1e6) return `${formatDecimal(bytes / 1e6)} MB`;
  return `${bytes > 0 ? Math.max(1, Math.round(bytes / 1000)) : 0} KB`;
}

export function formatMetric(id, value) {
  if (!isMeasured(value)) return "não medido";
  return id === "cls" ? formatDecimal(value, 2) : formatMs(value);
}

export function plural(count, one, many) {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}
