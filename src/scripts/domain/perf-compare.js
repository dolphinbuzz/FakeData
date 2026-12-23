// Comparação de duas medições: mudança com sinal e palavra. Diferença menor que 10% é
// "quase igual", porque pode ser só variação da rede ou da máquina.
import { METRICS, formatBytes, formatCount, formatMetric, isMeasured, plural } from "./perf-metrics.js";
import { simulationText } from "./perf-analysis.js";

const SAME_PERCENT = 10;
// Partindo de zero não existe percentual: no CLS, até aqui a diferença não se percebe.
const SAME_FROM_ZERO = 0.01;

function changeOf(before, after) {
  if (before === after) return { change: "0%", verdict: "quase igual" };
  if (!before) return { change: "", verdict: after <= SAME_FROM_ZERO ? "quase igual" : "piorou" };
  const percent = (after - before) / before * 100;
  const rounded = Math.round(Math.abs(percent));
  const sign = !rounded ? "" : percent > 0 ? "+" : "−";
  // A folga evita que 10% exatos virem "quase igual" por erro de ponto flutuante.
  const same = Math.abs(percent) < SAME_PERCENT - 1e-9;
  return { change: `${sign}${formatCount(rounded)}%`, verdict: same ? "quase igual" : percent < 0 ? "melhorou" : "piorou" };
}

function row(id, label, before, after, format) {
  if (!isMeasured(before) || !isMeasured(after)) return null;
  return { id, label, before: format(before), after: format(after), ...changeOf(before, after) };
}

const modeText = (report) => (report.mode === "reload" ? "com recarga" : "do carregamento que já tinha acontecido");
const runsText = (report) => plural(report.runMetrics.length, "medição", "medições");

export function compareReports(first, second) {
  const [before, after] = [first, second].sort((a, b) => new Date(a.measuredAt) - new Date(b.measuredAt));
  const metric = (id, label) => row(id, label, before.metrics[id], after.metrics[id], (value) => formatMetric(id, value));
  const warnings = [];
  if (before.page.url !== after.page.url) warnings.push("São de páginas diferentes.");
  if (simulationText(before.simulation) !== simulationText(after.simulation)) {
    warnings.push(`A simulação é diferente: a primeira foi feita ${simulationText(before.simulation)}; a segunda, ${simulationText(after.simulation)}.`);
  }
  if (before.mode !== after.mode) warnings.push("Só uma delas recarregou a página sem usar o cache.");
  else if (before.runMetrics.length !== after.runMetrics.length) warnings.push(`Uma tem ${runsText(before)} e a outra, ${runsText(after)}.`);
  return {
    before,
    after,
    rows: [
      ...METRICS.map(({ id, short }) => metric(id, short)),
      metric("load", "Carregada"),
      row("weight", "Peso", before.weight.bytes, after.weight.bytes, formatBytes)
    ].filter(Boolean),
    warnings,
    conditions: warnings.length ? "" : `As duas têm ${runsText(before)}, ${modeText(before)}, ${simulationText(before.simulation)}.`
  };
}
