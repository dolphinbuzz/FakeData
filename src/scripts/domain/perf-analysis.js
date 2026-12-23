// Monta o relatório da aba Performance a partir das medições devolvidas pela página: mediana,
// peso, linha do tempo, o que mais pesa e a conclusão. Lógica pura. Os textos só afirmam o que
// foi medido; as sugestões ficam separadas em `fix`.
import { METRICS, formatBytes, formatCount, formatMetric, formatMs, isMeasured, median, plural, rateMetric } from "./perf-metrics.js";
import { resourceLabel } from "./perf-privacy.js";

export const REPORT_VERSION = 1;
export const MAX_REPORT_RESOURCES = 30;
const MAX_FINDINGS = 12;
const HEAVY_IMAGE_BYTES = 500_000;
const HEAVY_SCRIPT_BYTES = 300_000;
const LONG_TASK_MS = 50;
// Acima disto o Lighthouse aponta excesso de elementos.
const MAX_DOM_ELEMENTS = 1400;
const MAX_BARS = 12;

export const NETWORKS = Object.freeze([
  Object.freeze({ id: "off", label: "Sem simulação" }),
  Object.freeze({ id: "slow4g", label: "4G lento" }),
  Object.freeze({ id: "3g", label: "3G" })
]);
export const CPU_RATES = Object.freeze([
  Object.freeze({ id: 1, label: "Sem simulação" }),
  Object.freeze({ id: 4, label: "4 vezes mais lento" }),
  Object.freeze({ id: 6, label: "6 vezes mais lento" })
]);

const TYPE_LABELS = Object.freeze({ image: "Imagens", script: "JavaScript", font: "Fontes", css: "CSS", api: "API", html: "HTML", other: "Outros" });
const TIMELINE_TYPES = [["style", "CSS e fontes", ["css", "font"]], ["script", "JavaScript", ["script"]], ["image", "Imagens", ["image"]], ["api", "Chamadas de API", ["api"]], ["other", "Outros arquivos", ["other"]]];

export function isSimulated(simulation) {
  return Boolean(simulation) && (simulation.network !== "off" || simulation.cpu !== 1);
}

export function simulationText(simulation) {
  if (!isSimulated(simulation)) return "sem simulação de rede ou de processador";
  const parts = [];
  if (simulation.network !== "off") parts.push(`rede ${NETWORKS.find((item) => item.id === simulation.network).label}`);
  if (simulation.cpu !== 1) parts.push(`processador ${simulation.cpu} vezes mais lento`);
  return `com ${parts.join(" e ")}`;
}

function listNames(items) {
  const names = items.map((item) => resourceLabel(item.url));
  const shown = names.slice(0, 3);
  if (names.length > 3) return `${shown.join(", ")} e mais ${names.length - 3}`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} e ${shown.at(-1)}` : shown[0];
}

// ---------- mediana e execução que explica o resultado ----------

function detailIndex(samples, target) {
  const distance = (sample) => (isMeasured(sample.metrics.lcp) && target !== null ? Math.abs(sample.metrics.lcp - target) : Infinity);
  return samples.reduce((best, sample, index) => (distance(sample) < distance(samples[best]) ? index : best), 0);
}

// ---------- peso ----------

function buildWeight(resources, afterLoad) {
  const known = resources.filter((item) => isMeasured(item.bytes));
  const types = Object.entries(TYPE_LABELS).map(([type, label]) => {
    const items = known.filter((item) => item.type === type);
    return { type, label, count: items.length, bytes: items.reduce((sum, item) => sum + item.bytes, 0) };
  }).filter((item) => item.count).sort((a, b) => b.bytes - a.bytes);
  return {
    bytes: known.reduce((sum, item) => sum + item.bytes, 0),
    files: known.length,
    unknown: resources.length - known.length,
    cached: resources.filter((item) => item.cached).length,
    afterLoad: afterLoad || 0,
    types
  };
}

// ---------- linha do tempo ----------

function mergeBars(items) {
  const bars = [];
  items.filter((item) => item.end > item.start).sort((a, b) => a.start - b.start).forEach(({ start, end }) => {
    const last = bars.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else bars.push([start, end]);
  });
  // Barras demais não dão para ler: a partir daí mostra do primeiro ao último.
  return bars.length > MAX_BARS ? [[bars[0][0], bars.at(-1)[1]]] : bars;
}

function buildTimeline(sample) {
  const { ttfb, fcp, lcp, load } = sample.metrics;
  const html = sample.resources.find((item) => item.type === "html" && item.start === 0);
  const rows = [
    { id: "server", label: "Servidor", bars: isMeasured(ttfb) && ttfb > 0 ? [[0, ttfb]] : [] },
    { id: "html", label: "HTML", bars: html && isMeasured(ttfb) && html.end > ttfb ? [[ttfb, html.end]] : [] },
    ...TIMELINE_TYPES.map(([id, label, types]) => ({ id, label, bars: mergeBars(sample.resources.filter((item) => types.includes(item.type))) })),
    { id: "long-tasks", label: "Tarefas longas", bars: sample.longTasks.slice(0, 60).map((task) => [task.start, task.start + task.duration]) }
  ].filter((row) => row.bars.length);
  const marks = [["fcp", "FCP", fcp], ["lcp", "LCP", lcp], ["load", "Carregada", load]]
    .filter(([, , at]) => isMeasured(at)).map(([id, label, at]) => ({ id, label, at }));
  return { rows, marks, end: Math.max(0, ...rows.flatMap((row) => row.bars.map((bar) => bar[1])), ...marks.map((mark) => mark.at)) };
}

export function timelineScale(end) {
  const steps = [50, 100, 200, 500];
  let factor = 1;
  let step = steps[0];
  for (let index = 0; step * 6 < end; index += 1) {
    if (index && index % steps.length === 0) factor *= 10;
    step = steps[index % steps.length] * factor;
  }
  const count = Math.max(1, Math.ceil(end / step));
  return { end: count * step, ticks: Array.from({ length: count + 1 }, (_, index) => index * step) };
}

// ---------- o que mais pesa e o que fazer ----------

const size = ([width, height]) => `${formatCount(width)} × ${formatCount(height)} px`;

function imageFindings(sample) {
  const lcpUrl = sample.lcpElement ? sample.lcpElement.url : "";
  const isLcp = (image) => Boolean(sample.lcpElement) && Boolean(image.url) && image.url === lcpUrl &&
    (!image.selector || image.selector === sample.lcpElement.selector);
  const oversized = sample.images;
  const heavy = sample.resources
    .filter((item) => item.type === "image" && item.bytes >= HEAVY_IMAGE_BYTES && !oversized.some((image) => image.url === item.url))
    .map((item) => ({ url: item.url, bytes: item.bytes, selector: item.url === lcpUrl ? sample.lcpElement.selector : null }));
  return [...oversized, ...heavy].map((image) => {
    const name = resourceLabel(image.url);
    const lcp = isLcp(image);
    const fix = [];
    if (image.natural) fix.push(`Exporte com ${size(image.needed)}, o que ela ocupa nesta tela. Hoje tem ${size(image.natural)}.`);
    if (/\.(?:png|jpe?g|bmp|gif)$/i.test(image.url)) fix.push("WebP ou AVIF costumam ficar menores no mesmo tamanho.");
    if (lcp) fix.push('Peça prioridade com fetchpriority="high".');
    if (!fix.length) fix.push("Aumente a compressão ou exporte num tamanho menor.");
    return {
      kind: "image",
      title: image.bytes >= HEAVY_IMAGE_BYTES || !image.natural ? `${name} pesa ${formatBytes(image.bytes)}` : `${name} é maior do que o espaço que ocupa`,
      detail: lcp ? "É o maior conteúdo da tela, o que define o LCP." : image.natural ? `Aparece com ${size(image.shown)}.` : "É uma das imagens mais pesadas da página.",
      fix: fix.join(" "),
      selector: image.selector,
      order: lcp ? 0 : 5
    };
  });
}

function blockingFindings(sample) {
  const { fcp } = sample.metrics;
  const blocking = sample.resources.filter((item) => item.blocking && (!isMeasured(fcp) || item.start < fcp));
  const describe = (items, kind, one, many, fix) => (items.length ? [{
    kind,
    title: items.length === 1 ? `${resourceLabel(items[0].url)} segura o primeiro conteúdo` : `${items.length} ${many} seguram o primeiro conteúdo`,
    detail: items.length === 1 ? `O ${one} chegou em ${formatMs(items[0].end)}.` : `${listNames(items)}. O último chegou em ${formatMs(Math.max(...items.map((item) => item.end)))}.`,
    fix,
    selector: null,
    order: 2
  }] : []);
  return [
    ...describe(blocking.filter((item) => item.type === "css"), "blocking-css", "arquivo CSS", "arquivos CSS", "Deixe no início da página só o CSS da primeira tela e carregue o resto sem bloquear."),
    ...describe(blocking.filter((item) => item.type === "script"), "blocking-script", "script", "scripts", "Use defer ou async no que não é necessário para a primeira tela.")
  ];
}

function scriptFindings(sample) {
  const slow = sample.slowScripts.map((script) => {
    const file = sample.resources.find((item) => item.url === script.url && item.type === "script");
    return {
      kind: "slow-script",
      title: script.inline ? `Um script dentro da própria página trava a tela por ${formatMs(script.duration)}` : `${resourceLabel(script.url)} trava a página por ${formatMs(script.duration)}`,
      detail: file && isMeasured(file.bytes) ? `O arquivo tem ${formatBytes(file.bytes)}. Enquanto ele roda, a página não responde.` : "Enquanto ele roda, a página não responde.",
      fix: "Rode só o que a primeira tela usa e deixe o resto para depois, com import() ou em partes menores.",
      selector: null,
      order: 3
    };
  });
  const heavy = sample.resources
    .filter((item) => item.type === "script" && item.bytes >= HEAVY_SCRIPT_BYTES && !sample.slowScripts.some((script) => script.url === item.url))
    .map((item) => ({
      kind: "heavy-script",
      title: `${resourceLabel(item.url)} pesa ${formatBytes(item.bytes)}`,
      detail: `Levou ${formatMs(item.end - item.start)} para carregar.`,
      fix: "Separe o que a primeira tela usa e carregue o resto quando for preciso, com import().",
      selector: null,
      order: 6
    }));
  const total = sample.longTasks.reduce((sum, task) => sum + task.duration, 0);
  const unknown = !slow.length && total >= LONG_TASK_MS ? [{
    kind: "long-tasks",
    title: `${plural(sample.longTasks.length, "tarefa longa travou", "tarefas longas travaram")} a página por ${formatMs(total)}`,
    detail: "O navegador não informou qual script causou.",
    fix: "Abra o painel Performance do DevTools para ver o que rodou nesse intervalo.",
    selector: null,
    order: 3
  }] : [];
  return [...slow, ...unknown, ...heavy];
}

function otherFindings(sample, metrics, simulation) {
  const list = [];
  if (rateMetric("ttfb", metrics.ttfb) !== "good" && isMeasured(metrics.ttfb)) {
    list.push({
      kind: "server",
      title: `O servidor levou ${formatMs(metrics.ttfb)} para começar a responder`,
      detail: `Nada aparece antes disso.${simulation.network !== "off" ? " O tempo inclui a rede simulada." : ""}`,
      fix: "Confira redirecionamentos, cache no servidor e consultas demoradas.",
      selector: null,
      order: 1
    });
  }
  if (metrics.cls > 0.1) {
    list.push({
      kind: "layout-shift",
      title: `O conteúdo muda de lugar sozinho (CLS ${formatMetric("cls", metrics.cls)})`,
      detail: sample.shift ? `O elemento que mais se moveu é um <${sample.shift.tag}>.` : "O elemento que se moveu não está mais na página.",
      fix: "Reserve o espaço do que chega depois (imagens, avisos, anúncios) com width e height ou min-height.",
      selector: sample.shift ? sample.shift.selector : null,
      order: 4
    });
  }
  if (sample.dom.count > MAX_DOM_ELEMENTS) {
    const { largest } = sample.dom;
    list.push({
      kind: "elements",
      title: `A página tem ${formatCount(sample.dom.count)} elementos`,
      detail: largest ? `${formatCount(largest.count)} deles estão dentro de um mesmo <${largest.tag}>.` : "Estão espalhados pela página.",
      fix: "Mostre listas longas em partes, conforme a pessoa rola. Acima de 1.400 elementos o Lighthouse já aponta excesso.",
      selector: largest ? largest.selector : null,
      order: 7
    });
  }
  return list;
}

function buildFindings(sample, metrics, simulation) {
  return [...imageFindings(sample), ...blockingFindings(sample), ...scriptFindings(sample), ...otherFindings(sample, metrics, simulation)]
    .sort((a, b) => a.order - b.order).slice(0, MAX_FINDINGS)
    .map(({ kind, title, detail, fix, selector }) => ({ kind, title, detail, fix, selector: selector || null }));
}

// ---------- relatório ----------

export function buildReport(samples, { id, measuredAt, mode, simulation }) {
  const metricOf = (key) => {
    const value = median(samples.map((sample) => sample.metrics[key]));
    return value === null || key === "cls" ? value : Math.round(value);
  };
  const metrics = { lcp: metricOf("lcp"), cls: metricOf("cls"), inp: null, fcp: metricOf("fcp"), ttfb: metricOf("ttfb"), load: metricOf("load") };
  const last = samples.at(-1);
  if (last.inp) metrics.inp = last.inp.value;
  const index = detailIndex(samples, metrics.lcp);
  const sample = samples[index];
  const resources = [...sample.resources].sort((a, b) => (b.bytes || 0) - (a.bytes || 0) || (b.end - b.start) - (a.end - a.start));
  return {
    version: REPORT_VERSION,
    id,
    measuredAt,
    mode,
    simulation: { network: simulation.network, cpu: simulation.cpu },
    page: { url: sample.page.url },
    viewport: sample.viewport,
    spa: sample.spa,
    restored: sample.restored,
    partialCleanup: samples.some((item) => item.partialCleanup === true),
    metrics,
    interactions: last.inp ? last.inp.interactions : 0,
    runMetrics: samples.map((item) => ({ ...item.metrics })),
    detailRun: index + 1,
    longTasks: { count: sample.longTasks.length, total: sample.longTasks.reduce((sum, task) => sum + task.duration, 0) },
    dom: { count: sample.dom.count },
    lcpElement: sample.lcpElement ? { ...sample.lcpElement, bytes: (sample.resources.find((item) => item.type === "image" && item.url === sample.lcpElement.url) || {}).bytes ?? null } : null,
    weight: buildWeight(sample.resources, sample.afterLoad),
    timeline: buildTimeline(sample),
    resources: resources.slice(0, MAX_REPORT_RESOURCES),
    findings: buildFindings(sample, metrics, simulation)
  };
}

export function withInteraction(report, inp) {
  return inp ? { ...report, metrics: { ...report.metrics, inp: inp.value }, interactions: inp.interactions } : report;
}

// ---------- conclusão ----------

const TITLES = Object.freeze({
  lcp: ["A página demora a aparecer", "A página pode aparecer mais rápido"],
  fcp: ["A página demora a aparecer", "A página pode aparecer mais rápido"],
  cls: ["O conteúdo muda de lugar sozinho", "O conteúdo se mexe um pouco sozinho"],
  inp: ["A página demora a reagir", "A página pode reagir mais rápido"],
  ttfb: ["O servidor demora a responder", "O servidor pode responder mais rápido"]
});

export function summarize(report) {
  const ratings = METRICS.map((metric) => ({ id: metric.id, rating: rateMetric(metric.id, report.metrics[metric.id]) })).filter((item) => item.rating !== "none");
  if (!ratings.length) return { rating: "none", title: "Não deu para medir a página", detail: "O navegador não informou nenhuma medida deste carregamento." };
  const poor = ratings.filter((item) => item.rating === "poor");
  const needs = ratings.filter((item) => item.rating === "needs");
  if (!poor.length && !needs.length) {
    return { rating: "good", title: "A página carrega rápido", detail: `As ${ratings.length} medidas feitas estão na faixa boa.` };
  }
  const worst = poor[0] || needs[0];
  const counts = [
    poor.length ? plural(poor.length, "medida ruim", "medidas ruins") : "",
    needs.length ? (poor.length ? `${needs.length} para melhorar` : plural(needs.length, "medida para melhorar", "medidas para melhorar")) : ""
  ].filter(Boolean).join(" e ");
  const { lcpElement } = report;
  const image = rateMetric("lcp", report.metrics.lcp) !== "good" && lcpElement && lcpElement.bytes
    ? ` O maior conteúdo da tela é uma imagem de ${formatBytes(lcpElement.bytes)}.` : "";
  return { rating: worst.rating || "needs", title: TITLES[worst.id][poor.length ? 0 : 1], detail: `${counts}.${image}` };
}
