// Leitura da aba Performance dentro da página, no mundo isolado (ADR 022). Transforma as
// entradas guardadas por performance-collector.js no resultado que vai para a extensão:
// números, endereços reduzidos (reduceUrl) e seletores seguros. Nenhum texto, trecho de HTML
// ou valor de campo sai daqui; os valores dos campos são lidos só para garantir isso.
import { createFieldValueCheck, isPlainIdentifier, reduceUrl } from "./domain/perf-privacy.js";
import { cumulativeLayoutShift, interactionToNextPaint } from "./domain/perf-metrics.js";
import { dom } from "./performance-dom.js";
import { PERFORMANCE_INP_PORT } from "./messages.js";

const COLLECTOR_KEY = "__fakedataPerformance";
const OWN_CONTROLS = '[data-fakedata-control], [id^="fakedata-"], [class^="fakedata-"]';
// Entradas pedidas até este tempo depois do carregamento ainda contam como parte dele.
const LOAD_MARGIN_MS = 3000;
const QUIET_MS = 1000;
const MAX_SETTLE_MS = 5000;
const CONNECT_WAIT_MS = 10000;
const LONG_TASK_MS = 50;
const MAX_ITEMS = 2000;
const MAX_IMAGES = 10;
const EDITABLE = '[contenteditable]:not([contenteditable="false"])';
const NO_TYPED_VALUE = new Set(["button", "submit", "reset", "image", "checkbox", "radio", "file"]);

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const round = (value) => Math.round(value);

function deepRoots(root = document) {
  const roots = [root];
  for (let index = 0; index < roots.length; index += 1) {
    dom.all(roots[index], "*").forEach((element) => {
      const shadow = dom.shadowRoot(element);
      if (shadow) roots.push(shadow);
      if (dom.localName(element) !== "iframe") return;
      try {
        if (element.contentDocument) roots.push(element.contentDocument);
      } catch {
        // iframe de outra origem: o navegador não deixa ler.
      }
    });
  }
  return roots;
}

function fieldValues() {
  return deepRoots().flatMap((root) => {
    const values = [];
    dom.all(root, "input, textarea").forEach((field) => {
      if (!NO_TYPED_VALUE.has(field.type)) values.push(field.value, field.defaultValue);
    });
    dom.all(root, "select").forEach((select) => {
      [...select.options].filter((option) => option.selected).forEach((option) => values.push(option.value, option.textContent));
    });
    dom.all(root, EDITABLE).forEach((element) => values.push(dom.textContent(element)));
    dom.all(root, "[aria-valuetext]").forEach((element) => values.push(dom.attribute(element, "aria-valuetext")));
    return values;
  });
}

function mayBeTyped(field) {
  if (field.type === "checkbox" || field.type === "radio") return field.checked !== field.defaultChecked;
  if (field.type === "file") return field.files.length > 0;
  if (field.type === "hidden" || NO_TYPED_VALUE.has(field.type)) return false;
  if (field.type === "range" || field.type === "color") return field.value !== field.defaultValue && field.defaultValue !== "";
  // Igual ao valor inicial não prova nada: React e outros copiam o digitado para o atributo.
  return field.value !== "" || field.defaultValue !== "";
}

// Só diz sim ou não. Na dúvida (texto em campo ou editor) diz sim: perguntar à toa custa
// menos do que apagar o que a pessoa escreveu.
export function hasTypedContent() {
  return deepRoots().some((root) =>
    dom.all(root, "input, textarea").some(mayBeTyped) ||
    dom.all(root, EDITABLE).some((element) => dom.textContent(element).trim() !== "") ||
    dom.all(root, "select").some((select) => {
      const initial = [...select.options].filter((option) => option.defaultSelected);
      const chosen = [...select.options].filter((option) => option.selected);
      if (!initial.length && !select.multiple) return select.selectedIndex > 0;
      return initial.length !== chosen.length || initial.some((option) => !option.selected);
    }));
}

function isOnly(selector, element) {
  const matches = dom.all(document, selector);
  return matches.length === 1 && matches[0] === element;
}

// Atributo de teste ou id com cara de nome da equipe; em qualquer dúvida, o caminho por tags.
function safeSelector(element, isFieldValue) {
  if (!element || !dom.isConnected(element) || dom.rootNode(element) !== document) return null;
  for (const name of ["data-cy", "data-test", "data-testid", "id"]) {
    const value = dom.attribute(element, name);
    if (!value || !isPlainIdentifier(value) || isFieldValue(value)) continue;
    const selector = name === "id" ? `#${value}` : `[${name}="${value}"]`;
    if (isOnly(selector, element)) return selector;
  }
  const parts = [];
  for (let node = element; node; node = dom.parentElement(node)) {
    const name = dom.localName(node);
    const tag = /^[a-z][a-z-]*\d?$/.test(name) && !isFieldValue(name) ? name : null;
    const parent = dom.parentElement(node);
    const siblings = parent ? dom.children(parent) : [node];
    const same = tag ? siblings.filter((item) => dom.localName(item) === tag) : siblings;
    const position = same.length > 1 || !tag ? `:nth-${tag ? "of-type" : "child"}(${same.indexOf(node) + 1})` : "";
    parts.unshift((tag || "*") + position);
    const selector = parts.join(" > ");
    if (isOnly(selector, element)) return selector;
  }
  return null;
}

const tagOf = (element) => (/^[a-z][a-z0-9]*$/.test(dom.localName(element)) ? dom.localName(element) : "componente");

function resourceType(entry) {
  const path = entry.name.split(/[?#]/)[0].toLowerCase();
  const kind = String(entry.initiatorType || "").toLowerCase();
  if (kind === "fetch" || kind === "xmlhttprequest" || kind === "beacon") return "api";
  if (kind === "iframe" || kind === "frame" || kind === "navigation") return "html";
  if (/\.(?:woff2?|ttf|otf|eot)$/.test(path)) return "font";
  if (/\.css$/.test(path)) return "css";
  if (/\.m?js$/.test(path) || kind === "script") return "script";
  if (/\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp)$/.test(path) || kind === "img" || kind === "image") return "image";
  if (kind === "link" && entry.renderBlockingStatus === "blocking") return "css";
  return "other";
}

// Tamanho comprimido. Tudo zerado quer dizer que o servidor de outra origem não informa
// (Timing-Allow-Origin): fica null, nunca 0.
function sizeOf(entry) {
  return entry.encodedBodySize || entry.transferSize || entry.decodedBodySize || null;
}

function describeResource(entry, type, reduce) {
  return {
    url: reduce(entry.name),
    type,
    bytes: sizeOf(entry),
    start: round(entry.startTime),
    end: round(entry.responseEnd || entry.startTime + entry.duration),
    blocking: entry.renderBlockingStatus === "blocking",
    cached: entry.transferSize === 0 && entry.decodedBodySize > 0
  };
}

function slowScripts(frames, reduce) {
  const pageUrl = document.location.href.split("#")[0];
  const totals = new Map();
  frames.flatMap((frame) => [...(frame.scripts || [])]).forEach((script) => {
    const source = script.sourceURL || "";
    if (script.duration < LONG_TASK_MS || !/^https?:/.test(source)) return;
    const inline = source.split("#")[0] === pageUrl;
    const key = inline ? "" : reduce(source);
    totals.set(key, (totals.get(key) || 0) + script.duration);
  });
  return [...totals].map(([url, duration]) => ({ url, inline: !url, duration: round(duration) }))
    .sort((a, b) => b.duration - a.duration).slice(0, 10);
}

// Imagem com pelo menos o dobro dos pontos que o espaço ocupa nesta tela.
function oversizedImages(resources, reduce, isFieldValue) {
  const ratio = globalThis.devicePixelRatio || 1;
  const sizes = new Map(resources.map((entry) => [entry.name, sizeOf(entry)]));
  return dom.all(document, "img").map((image) => {
    const box = dom.box(image);
    const source = image.currentSrc || image.src;
    if (!image.naturalWidth || box.width < 1 || box.height < 1 || /\.svg(?:$|[?#])|^data:image\/svg/i.test(source)) return null;
    const needed = [round(box.width * ratio), round(box.height * ratio)];
    if (image.naturalWidth * image.naturalHeight < 2 * needed[0] * needed[1]) return null;
    return {
      selector: safeSelector(image, isFieldValue),
      url: reduce(source),
      bytes: sizes.get(source) ?? null,
      natural: [image.naturalWidth, image.naturalHeight],
      shown: [round(box.width), round(box.height)],
      needed
    };
  }).filter(Boolean).sort((a, b) => (b.bytes || 0) - (a.bytes || 0)).slice(0, MAX_IMAGES);
}

function countElements(isFieldValue) {
  const own = new Set(dom.all(document, OWN_CONTROLS));
  own.forEach((element) => dom.all(element, "*").forEach((child) => own.add(child)));
  const elements = dom.all(document, "*").filter((element) => !own.has(element));
  const sizes = new Map();
  for (let index = elements.length - 1; index >= 0; index -= 1) {
    const element = elements[index];
    const size = (sizes.get(element) || 0) + 1;
    sizes.set(element, size);
    const parent = dom.parentElement(element);
    if (parent) sizes.set(parent, (sizes.get(parent) || 0) + size);
  }
  // Desce enquanto um único filho concentra mais da metade da página.
  let largest = null;
  for (let node = dom.body(); node;) {
    const next = dom.children(node).find((child) => (sizes.get(child) || 0) > elements.length / 2);
    if (next) largest = next;
    node = next;
  }
  return {
    count: elements.length,
    largest: largest ? { tag: tagOf(largest), selector: safeSelector(largest, isFieldValue), count: sizes.get(largest) } : null
  };
}

function navigationEntry() {
  return performance.getEntriesByType("navigation")[0] || null;
}

function changedRoute(navigation) {
  try {
    const first = new URL(navigation.name);
    return first.pathname + first.search !== document.location.pathname + document.location.search;
  } catch {
    return false;
  }
}

function hiddenTimes() {
  const times = performance.getEntriesByType("visibility-state").filter((entry) => entry.name === "hidden").map((entry) => entry.startTime);
  if (!times.length && dom.visibility() === "hidden") times.push(performance.now());
  return times;
}

// Espera a página terminar e ficar 1 s sem novidade (no máximo 5 s depois de carregar).
async function settled(collector) {
  while (!collector.stopped) {
    const navigation = navigationEntry();
    const loadEnd = navigation ? navigation.loadEventEnd : 0;
    if (loadEnd) {
      const now = performance.now();
      const quiet = now - Math.max(loadEnd, collector.data.lastActivity) >= QUIET_MS;
      if (quiet || now - loadEnd >= MAX_SETTLE_MS) return true;
    }
    await wait(100);
  }
  return false;
}

function currentInp(collector) {
  return interactionToNextPaint(collector.data.interactions, performance.interactionCount);
}

// Mantém só a leitura do INP, enquanto o painel estiver conectado.
function watchInp(collector) {
  collector.keepOnlyInteractions();
  let send = () => {};
  const listener = () => send();
  // Já conta como acompanhante antes de conectar: outra janela não desliga a coleta no meio.
  collector.listeners.add(listener);
  const close = () => {
    chrome.runtime.onConnect.removeListener(onConnect);
    collector.listeners.delete(listener);
    collector.release();
  };
  const timer = setTimeout(close, CONNECT_WAIT_MS);
  function onConnect(port) {
    if (port.name !== PERFORMANCE_INP_PORT) return;
    clearTimeout(timer);
    chrome.runtime.onConnect.removeListener(onConnect);
    send = () => port.postMessage({ inp: currentInp(collector) });
    port.onDisconnect.addListener(close);
    if (collector.data.interactions.length) send();
  }
  chrome.runtime.onConnect.addListener(onConnect);
}

function buildSample({ data }, reloaded) {
  const navigation = navigationEntry();
  const isFieldValue = createFieldValueCheck(fieldValues());
  // O mesmo arquivo aparece em várias listas, e páginas grandes repetem endereços.
  const reducedUrls = new Map();
  const reduce = (url) => {
    if (!reducedUrls.has(url)) reducedUrls.set(url, reduceUrl(url, isFieldValue));
    return reducedUrls.get(url);
  };
  const offset = navigation ? navigation.activationStart || 0 : 0;
  const since = (value) => (value ? Math.max(0, round(value - offset)) : null);
  const loadEnd = navigation ? navigation.loadEventEnd : 0;
  const loadLimit = Math.max(loadEnd || performance.now(), data.lcp ? data.lcp.startTime : 0) + LOAD_MARGIN_MS;
  const duringLoad = (entry) => entry.startTime <= loadLimit;
  const hiddenAt = hiddenTimes();
  const resources = data.resources.filter(duringLoad).slice(0, MAX_ITEMS);
  const lcpNode = data.lcp && dom.isElement(data.lcp.element) ? data.lcp.element : null;
  const lcpBox = lcpNode ? dom.box(lcpNode) : null;
  const shifts = data.shifts.filter((entry) => !entry.hadRecentInput);
  const worstShift = shifts.reduce((worst, entry) => (!worst || entry.value > worst.value ? entry : worst), null);
  const shiftNode = worstShift ? [...(worstShift.sources || [])].map((source) => source.node).map((node) => (dom.isElement(node) ? node : node && dom.parentElement(node))).find(Boolean) : null;
  return {
    page: { url: reduce(document.location.href) },
    spa: navigation ? changedRoute(navigation) : false,
    restored: data.restored,
    partialCleanup: isFieldValue.partial,
    hidden: hiddenAt.some((time) => reloaded || !loadEnd || time < loadEnd || !data.fcp || time < data.fcp),
    viewport: { width: innerWidth, height: innerHeight, ratio: globalThis.devicePixelRatio || 1 },
    metrics: {
      lcp: data.lcp ? since(data.lcp.startTime) : null,
      cls: Math.round(cumulativeLayoutShift(data.shifts) * 10000) / 10000,
      fcp: since(data.fcp),
      ttfb: navigation ? since(navigation.responseStart) : null,
      load: since(loadEnd)
    },
    inp: interactionToNextPaint(data.interactions, performance.interactionCount),
    lcpElement: lcpNode ? { tag: tagOf(lcpNode), width: round(lcpBox.width), height: round(lcpBox.height), selector: safeSelector(lcpNode, isFieldValue), url: data.lcp.url ? reduce(data.lcp.url) : "" } : null,
    shift: shiftNode ? { tag: tagOf(shiftNode), selector: safeSelector(shiftNode, isFieldValue), value: worstShift.value } : null,
    longTasks: data.longTasks.filter(duringLoad).map((entry) => ({ start: round(entry.startTime), duration: round(entry.duration) })).slice(0, 100),
    slowScripts: slowScripts(data.frames.filter(duringLoad), reduce),
    dom: countElements(isFieldValue),
    images: oversizedImages(data.resources, reduce, isFieldValue),
    resources: [
      ...(navigation ? [describeResource({ ...pick(navigation), initiatorType: "navigation" }, "html", reduce)] : []),
      ...resources.map((entry) => describeResource(entry, resourceType(entry), reduce))
    ],
    afterLoad: data.resources.length - resources.length
  };
}

// As entradas do navegador têm getters no protótipo: espalhar o objeto não copia os campos.
function pick(entry) {
  const { name, startTime, responseEnd, duration, encodedBodySize, transferSize, decodedBodySize } = entry;
  return { name, startTime, responseEnd, duration, encodedBodySize, transferSize, decodedBodySize };
}

// settle: espera a página recarregada terminar. watch: continua medindo o INP para o painel.
export async function readPerformanceSample({ settle = false, watch = false } = {}) {
  const collector = Object.hasOwn(globalThis, COLLECTOR_KEY) ? globalThis[COLLECTOR_KEY] : null;
  if (!collector) return null;
  if (settle && !(await settled(collector))) return null;
  // Dá tempo de as entradas guardadas pelo navegador chegarem aos observadores.
  await wait(50);
  if (collector.stopped) return null;
  const sample = buildSample(collector, settle);
  if (watch && !sample.hidden) watchInp(collector);
  else collector.release();
  return sample;
}
