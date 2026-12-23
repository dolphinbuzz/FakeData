// O que a página devolve: medidas calculadas das entradas do navegador, e nenhum valor de
// campo, texto ou trecho de HTML. O PerformanceObserver é falso (jsdom não tem o de verdade).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createContentPageDOM } from "./fixtures/dom-factory.js";
import { PERFORMANCE_INP_PORT } from "../src/scripts/messages.js";

const COLLECTOR_KEY = "__fakedataPerformance";
const observers = [];
const boxes = new WeakMap();
let entries;
let navigation;
let connectListeners;

class FakeObserver {
  static supportedEntryTypes = ["largest-contentful-paint", "layout-shift", "longtask", "long-animation-frame", "event", "first-input", "resource", "paint"];
  constructor(callback) {
    this.callback = callback;
    this.active = false;
    observers.push(this);
  }
  observe(options) {
    this.options = options;
    this.active = true;
    this.emit(options.buffered ? entries[options.type] || [] : []);
  }
  emit(list) {
    if (this.active && list.length) this.callback({ getEntries: () => list }, this);
  }
  takeRecords() { return []; }
  disconnect() { this.active = false; }
}

const emit = (type, list) => observers.filter((observer) => observer.options.type === type).forEach((observer) => observer.emit(list));
const resource = (name, extra = {}) => ({ name, initiatorType: "img", startTime: 100, responseEnd: 400, duration: 300, encodedBodySize: 1000, transferSize: 1300, decodedBodySize: 2000, renderBlockingStatus: "non-blocking", ...extra });

function setRect(element, width, height) {
  boxes.set(element, { width, height, top: 0, left: 0, right: width, bottom: height });
}

function setup(html, { url = "https://loja.test/vitrine", visibility = [{ name: "visible", startTime: 0 }] } = {}) {
  createContentPageDOM({ html: `<!doctype html><body>${html}</body>`, url });
  window.Element.prototype.getBoundingClientRect = function box() { return boxes.get(this) || { width: 0, height: 0 }; };
  entries = { paint: [{ name: "first-contentful-paint", startTime: 900 }], "largest-contentful-paint": [], resource: [] };
  navigation = { name: url, responseStart: 120, activationStart: 0, loadEventEnd: 2000, domContentLoadedEventEnd: 900, startTime: 0, responseEnd: 150, encodedBodySize: 500, transferSize: 800, decodedBodySize: 900, requestStart: 10 };
  const fakePerformance = {
    now: () => 9000,
    interactionCount: 0,
    getEntriesByType: (type) => (type === "navigation" ? [navigation] : type === "visibility-state" ? visibility : [])
  };
  vi.stubGlobal("performance", fakePerformance);
  vi.stubGlobal("PerformanceObserver", FakeObserver);
  connectListeners = [];
  vi.stubGlobal("chrome", { runtime: { onConnect: { addListener: (listener) => connectListeners.push(listener), removeListener: (listener) => { connectListeners = connectListeners.filter((item) => item !== listener); } } } });
}

async function read(options = {}) {
  vi.resetModules();
  await import("../src/scripts/performance-collector.js");
  const audit = await import("../src/scripts/performance-page-audit.js");
  return audit.readPerformanceSample({ settle: false, watch: false, ...options });
}

beforeEach(() => { observers.length = 0; delete globalThis[COLLECTOR_KEY]; });
afterEach(() => {
  if (globalThis[COLLECTOR_KEY]) globalThis[COLLECTOR_KEY].stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("medidas", () => {
  it("lê LCP, CLS, FCP, TTFB, carregamento e tarefas longas", async () => {
    setup('<main><img id="hero-banner"></main>');
    const image = document.querySelector("img");
    setRect(image, 1200, 600);
    entries["largest-contentful-paint"] = [
      { startTime: 1000, element: document.querySelector("main") },
      { startTime: 1800.4, element: image, url: "https://loja.test/img/banner.png?sig=abc" }
    ];
    entries["layout-shift"] = [{ value: 0.2, startTime: 500, hadRecentInput: false, sources: [{ node: image }] }, { value: 0.9, startTime: 600, hadRecentInput: true, sources: [] }];
    entries.longtask = [{ startTime: 300, duration: 210 }, { startTime: 60000, duration: 400 }];
    const sample = await read();
    expect(sample.metrics).toEqual({ lcp: 1800, cls: 0.2, fcp: 900, ttfb: 120, load: 2000 });
    expect(sample.inp).toBeNull();
    // A de 60 s é muito depois do carregamento: não é do carregamento.
    expect(sample.longTasks).toEqual([{ start: 300, duration: 210 }]);
    expect(sample.lcpElement).toEqual({ tag: "img", width: 1200, height: 600, selector: "#hero-banner", url: "https://loja.test/img/banner.png" });
    expect(sample.shift).toEqual({ tag: "img", selector: "#hero-banner", value: 0.2 });
  });

  it("desconta o tempo antes da ativação (página pré-carregada)", async () => {
    setup("<p>a</p>");
    navigation.activationStart = 100;
    const sample = await read();
    expect(sample.metrics.fcp).toBe(800);
    expect(sample.metrics.ttfb).toBe(20);
    expect(sample.metrics.load).toBe(1900);
  });

  it("sem LCP, sem load e sem interação ficam null, nunca zero", async () => {
    setup("<p>a</p>");
    entries.paint = [];
    navigation.loadEventEnd = 0;
    const sample = await read();
    expect(sample.metrics.lcp).toBeNull();
    expect(sample.metrics.fcp).toBeNull();
    expect(sample.metrics.load).toBeNull();
  });
});

describe("medição em segundo plano e navegação", () => {
  it("invalida quando a página ficou escondida antes de terminar de carregar", async () => {
    setup("<p>a</p>", { visibility: [{ name: "visible", startTime: 0 }, { name: "hidden", startTime: 1500 }] });
    expect((await read()).hidden).toBe(true);
  });

  it("vale quando a página só foi escondida depois de carregar", async () => {
    setup("<p>a</p>", { visibility: [{ name: "visible", startTime: 0 }, { name: "hidden", startTime: 5000 }] });
    expect((await read()).hidden).toBe(false);
  });

  it("página aberta em segundo plano não vale", async () => {
    setup("<p>a</p>", { visibility: [{ name: "hidden", startTime: 0 }, { name: "visible", startTime: 8000 }] });
    expect((await read()).hidden).toBe(true);
  });

  it("numa recarga, esconder a página até a leitura também descarta", async () => {
    setup("<p>a</p>", { visibility: [{ name: "visible", startTime: 0 }, { name: "hidden", startTime: 5000 }] });
    expect((await read({ settle: true })).hidden).toBe(true);
  });

  it("marca a mudança de tela sem recarregar (aplicação de página única)", async () => {
    setup("<p>a</p>");
    expect((await read()).spa).toBe(false);
    window.history.pushState({}, "", "/checkout");
    expect((await read()).spa).toBe(true);
  });

  it("marca a página devolvida pelo cache de voltar (bfcache)", async () => {
    setup("<p>a</p>");
    await read({ watch: true });
    window.dispatchEvent(Object.assign(new window.Event("pageshow"), { persisted: true }));
    expect((await read()).restored).toBe(true);
  });
});

describe("arquivos", () => {
  it("separa por tipo e tamanho não informado continua sem número", async () => {
    setup("<p>a</p>");
    entries.resource = [
      resource("https://loja.test/a.png"),
      resource("https://cdn.x.test/lib.js", { initiatorType: "script", encodedBodySize: 0, transferSize: 0, decodedBodySize: 0 }),
      resource("https://loja.test/estilo.css", { initiatorType: "link", renderBlockingStatus: "blocking" }),
      resource("https://loja.test/fonte.woff2", { initiatorType: "css" }),
      resource("https://loja.test/api/itens", { initiatorType: "fetch", encodedBodySize: 0, transferSize: 300 }),
      resource("https://loja.test/do-cache.js", { initiatorType: "script", transferSize: 0 }),
      resource("https://loja.test/depois.png", { startTime: 70000 }),
      resource("blob:https://loja.test/uuid-secreto", { initiatorType: "img" })
    ];
    const sample = await read();
    const byUrl = Object.fromEntries(sample.resources.map((item) => [item.url, item]));
    expect(sample.resources[0]).toMatchObject({ type: "html", url: "https://loja.test/vitrine", bytes: 500 });
    expect(byUrl["https://loja.test/a.png"]).toMatchObject({ type: "image", bytes: 1000, start: 100, end: 400, blocking: false, cached: false });
    expect(byUrl["https://cdn.x.test/lib.js"]).toMatchObject({ type: "script", bytes: null, cached: false });
    expect(byUrl["https://loja.test/estilo.css"]).toMatchObject({ type: "css", blocking: true });
    expect(byUrl["https://loja.test/fonte.woff2"].type).toBe("font");
    expect(byUrl["https://loja.test/api/itens"]).toMatchObject({ type: "api", bytes: 300 });
    expect(byUrl["https://loja.test/do-cache.js"]).toMatchObject({ cached: true, bytes: 1000 });
    expect(byUrl["blob:"]).toBeTruthy();
    expect(byUrl["https://loja.test/depois.png"]).toBeUndefined();
    expect(sample.afterLoad).toBe(1);
  });

  it("tempo de script: soma por arquivo, sem a própria extensão, e o embutido sem endereço", async () => {
    setup("<p>a</p>");
    entries["long-animation-frame"] = [
      { startTime: 200, duration: 500, scripts: [{ sourceURL: "https://loja.test/vendor.js?v=1", duration: 300 }, { sourceURL: "https://loja.test/vitrine", duration: 120 }, { sourceURL: "chrome-extension://x/y.js", duration: 90 }, { sourceURL: "https://loja.test/leve.js", duration: 10 }] },
      { startTime: 900, duration: 100, scripts: [{ sourceURL: "https://loja.test/vendor.js?v=1", duration: 90 }] },
      { startTime: 90000, duration: 400, scripts: [{ sourceURL: "https://loja.test/tarde.js", duration: 400 }] }
    ];
    expect((await read()).slowScripts).toEqual([
      { url: "https://loja.test/vendor.js", inline: false, duration: 390 },
      { url: "", inline: true, duration: 120 }
    ]);
  });
});

describe("imagens e elementos", () => {
  it("aponta a imagem com mais pontos do que o espaço que ocupa, contando a densidade da tela", async () => {
    setup('<img id="grande" src="/g.png"><img id="certa" src="/c.png"><img id="vetor" src="/v.svg"><img id="oculta" src="/o.png">');
    vi.stubGlobal("devicePixelRatio", 2);
    const size = (id, natural, shown) => {
      const image = document.querySelector(id);
      Object.defineProperties(image, { naturalWidth: { value: natural[0] }, naturalHeight: { value: natural[1] }, currentSrc: { value: image.src } });
      setRect(image, ...shown);
    };
    size("#grande", [4000, 2000], [400, 200]);
    size("#certa", [800, 400], [400, 200]);
    size("#vetor", [4000, 4000], [40, 40]);
    size("#oculta", [4000, 4000], [0, 0]);
    entries.resource = [resource("https://loja.test/g.png", { encodedBodySize: 2_100_000 })];
    const sample = await read();
    expect(sample.images).toEqual([
      { selector: "#grande", url: "https://loja.test/g.png", bytes: 2_100_000, natural: [4000, 2000], shown: [400, 200], needed: [800, 400] }
    ]);
  });

  it("conta os elementos da página, sem os controles do FakeData, e diz onde estão", async () => {
    setup(`<div data-fakedata-control><b></b></div><main><ul data-testid="product-grid">${"<li><a></a></li>".repeat(30)}</ul></main>`);
    const { dom } = await read();
    expect(dom.count).toBe(document.querySelectorAll("*").length - 2);
    expect(dom.largest).toEqual({ tag: "ul", selector: '[data-testid="product-grid"]', count: 61 });
  });
});

describe("privacidade", () => {
  it("valor de campo nunca sai: nem em seletor, nem em endereço, nem como texto", async () => {
    setup(`<h1>Olá, Joana Canario</h1><input id="nome"><input type="hidden" value="tok-canario-77"><select><option selected value="op-canario">Plano Canario</option></select>
      <div contenteditable="true">texto livre canario</div>
      <section id="joana-canario" data-testid="card-joana"><img id="tok-canario" src="/perfil-canario/foto.png"></section>`);
    document.querySelector("#nome").value = "Joana Canario";
    const image = document.querySelector("img");
    setRect(image, 10, 10);
    entries["largest-contentful-paint"] = [{ startTime: 1800, element: image, url: "https://loja.test/fotos/joana_canario.png?t=1" }];
    entries["layout-shift"] = [{ value: 0.3, startTime: 10, sources: [{ node: document.querySelector("section") }] }];
    entries.resource = [resource("https://loja.test/x/op-canario/plano.png"), resource("https://loja.test/x/texto-livre/a.png")];
    const text = JSON.stringify(await read()).toLowerCase();
    expect(text).not.toContain("canario");
    expect(text).not.toContain("joana");
    expect(text).not.toContain("olá");
    expect(text).not.toContain("texto-livre");
    // O seletor continua existindo e achando o elemento certo, pelo caminho de tags.
    const { lcpElement, shift } = await read();
    expect(document.querySelectorAll(lcpElement.selector)).toHaveLength(1);
    expect(document.querySelector(lcpElement.selector)).toBe(image);
    expect(document.querySelector(shift.selector)).toBe(document.querySelector("section"));
  });

  it("campo enorme com muitos arquivos não trava, e avisa que a limpeza foi parcial", async () => {
    setup("<textarea></textarea><p>a</p>");
    let text = "canariocomeco ";
    for (let index = 0; text.length < 5_000_000; index += 1) text += `palavra${index} `;
    document.querySelector("textarea").value = text;
    entries.resource = Array.from({ length: 2000 }, (_, index) => resource(`https://loja.test/pasta-${index % 700}/canariocomeco/arquivo.png`));
    const startedAt = Date.now();
    const sample = await read();
    expect(Date.now() - startedAt).toBeLessThan(4000);
    expect(sample.partialCleanup).toBe(true);
    expect(JSON.stringify(sample)).not.toContain("canariocomeco");
  });

  it("campo dentro de shadow DOM aberto também conta como valor", async () => {
    setup('<x-campo></x-campo><p id="segredo-shadow">a</p>');
    const root = document.querySelector("x-campo").attachShadow({ mode: "open" });
    root.innerHTML = "<input>";
    root.querySelector("input").value = "segredo shadow";
    entries["largest-contentful-paint"] = [{ startTime: 10, element: document.querySelector("p") }];
    expect((await read()).lcpElement.selector).toBe("p");
  });

  it("id com cara de dado não vira seletor mesmo sem campo com esse valor", async () => {
    setup('<p id="cliente-maria">a</p><p id="pedido-52998224725">b</p>');
    entries["largest-contentful-paint"] = [{ startTime: 10, element: document.querySelector("p") }];
    expect((await read()).lcpElement.selector).toBe("p:nth-of-type(1)");
  });

  it("elemento que já saiu da página fica sem seletor", async () => {
    setup("<p>a</p>");
    entries["largest-contentful-paint"] = [{ startTime: 10, element: null, url: "" }];
    expect((await read()).lcpElement).toBeNull();
  });
});

describe("ciclo de vida da coleta", () => {
  it("depois de ler, desliga tudo e apaga o que guardou", async () => {
    setup("<p>a</p>");
    await read();
    expect(observers.length).toBeGreaterThan(5);
    expect(observers.some((observer) => observer.active)).toBe(false);
    expect(globalThis[COLLECTOR_KEY]).toBeUndefined();
  });

  it("injetar duas vezes não duplica a coleta", async () => {
    setup("<p>a</p>");
    vi.resetModules();
    await import("../src/scripts/performance-collector.js");
    const count = observers.length;
    vi.resetModules();
    await import("../src/scripts/performance-collector.js");
    expect(observers).toHaveLength(count);
  });

  it("elemento da página com o id da coleta não impede a medição", async () => {
    setup('<p id="__fakedataPerformance">a</p>');
    // No Chrome o id vira propriedade herdada de window, inclusive no mundo isolado.
    Object.defineProperty(Object.prototype, COLLECTOR_KEY, { configurable: true, writable: true, value: document.querySelector("p") });
    try {
      expect((await read()).metrics.fcp).toBe(900);
    } finally {
      delete Object.prototype[COLLECTOR_KEY];
    }
  });

  it("segunda janela lê de novo o que o navegador guardou, sem desligar o INP da primeira", async () => {
    setup("<p>a</p>");
    entries["largest-contentful-paint"] = [{ startTime: 1800, element: document.querySelector("p") }];
    const connect = () => {
      const port = { name: PERFORMANCE_INP_PORT, posted: [], postMessage(message) { port.posted.push(message); }, onDisconnect: { addListener: (listener) => { port.close = listener; } } };
      [...connectListeners].forEach((listener) => listener(port));
      return port;
    };
    const first = await read({ watch: true });
    const a = connect();
    const second = await read({ watch: true });
    expect(second.metrics).toEqual(first.metrics);
    const b = connect();
    emit("event", [{ entryType: "event", interactionId: 7, duration: 264 }]);
    expect(a.posted.at(-1)).toEqual(b.posted.at(-1));
    expect(a.posted.at(-1).inp.value).toBe(264);
    b.close();
    emit("event", [{ entryType: "event", interactionId: 8, duration: 400 }]);
    expect(a.posted.at(-1).inp.value).toBe(400);
    expect(b.posted.at(-1).inp.value).toBe(264);
    a.close();
    expect(observers.some((observer) => observer.active)).toBe(false);
  });

  it("sozinha, sem ninguém ler, a coleta desliga depois de alguns minutos", async () => {
    vi.useFakeTimers();
    setup("<p>a</p>");
    vi.resetModules();
    await import("../src/scripts/performance-collector.js");
    vi.advanceTimersByTime(4 * 60 * 1000);
    expect(globalThis[COLLECTOR_KEY]).toBeUndefined();
  });

  it("acompanha o INP pela porta e desliga quando o painel fecha", async () => {
    setup("<p>a</p>");
    await read({ watch: true });
    const posted = [];
    let onDisconnect;
    const port = { name: PERFORMANCE_INP_PORT, postMessage: (message) => posted.push(message), onDisconnect: { addListener: (listener) => { onDisconnect = listener; } } };
    const listeners = [...connectListeners];
    listeners.forEach((listener) => listener({ ...port, name: "outra" }));
    expect(posted).toEqual([]);
    listeners.forEach((listener) => listener(port));
    emit("event", [{ entryType: "event", interactionId: 7, duration: 264, target: document.body }]);
    expect(posted.at(-1)).toEqual({ inp: { value: 264, interactions: 1 } });
    onDisconnect();
    expect(observers.some((observer) => observer.active)).toBe(false);
    expect(connectListeners).toHaveLength(0);
  });

  it("depois do resultado só os observadores de clique e tecla continuam, com as listas vazias", async () => {
    setup("<p>a</p>");
    entries.resource = [resource("https://loja.test/a.png")];
    entries["layout-shift"] = [{ value: 0.2, startTime: 5, sources: [{ node: document.body }] }];
    await read({ watch: true });
    expect(observers.filter((observer) => observer.active).map((observer) => observer.options.type).sort()).toEqual(["event", "first-input"]);
    const { data } = globalThis[COLLECTOR_KEY];
    expect([data.lcp, data.resources, data.shifts, data.longTasks, data.frames]).toEqual([null, [], [], [], []]);
  });

  it("se o painel não conectar, a coleta desliga sozinha", async () => {
    vi.useFakeTimers();
    setup("<p>a</p>");
    const pending = read({ watch: true });
    await vi.advanceTimersByTimeAsync(300);
    await pending;
    await vi.advanceTimersByTimeAsync(15000);
    expect(globalThis[COLLECTOR_KEY]).toBeUndefined();
    expect(connectListeners).toHaveLength(0);
  });

  it("parar enquanto espera a página sossegar devolve null", async () => {
    setup("<p>a</p>");
    navigation.loadEventEnd = 0;
    const pending = read({ settle: true });
    await new Promise((resolve) => { setTimeout(resolve, 120); });
    globalThis[COLLECTOR_KEY].stop();
    expect(await pending).toBeNull();
  });
});

describe("hasTypedContent", () => {
  it("diz só sim ou não, comparando com o valor original", async () => {
    setup('<input value=""><textarea></textarea><input type="checkbox"><select><option>1</option><option>2</option></select><div contenteditable="true"></div>');
    vi.resetModules();
    const { hasTypedContent } = await import("../src/scripts/performance-page-audit.js");
    expect(hasTypedContent()).toBe(false);
    document.querySelector("input").value = "digitado";
    expect(hasTypedContent()).toBe(true);
    document.querySelector("input").value = "";
    document.querySelector("[type=checkbox]").checked = true;
    expect(hasTypedContent()).toBe(true);
    document.querySelector("[type=checkbox]").checked = false;
    document.querySelector("select").selectedIndex = 1;
    expect(hasTypedContent()).toBe(true);
  });

  it.each([
    ["editor com texto (contenteditable)", '<div contenteditable="true">rascunho</div>'],
    ["campo que espelha o valor no atributo, como o React", '<input value="digitado">'],
    ["textarea com texto", "<textarea>a</textarea>"]
  ])("na dúvida responde sim: %s", async (_name, html) => {
    setup(html);
    vi.resetModules();
    const { hasTypedContent } = await import("../src/scripts/performance-page-audit.js");
    expect(hasTypedContent()).toBe(true);
  });

  it("controles sem texto e botões não contam", async () => {
    setup('<input type="range" value="30"><input type="color"><input type="submit" value="Enviar"><input type="hidden" value="x"><input type="checkbox" checked><div contenteditable="true"> </div>');
    vi.resetModules();
    const { hasTypedContent } = await import("../src/scripts/performance-page-audit.js");
    expect(hasTypedContent()).toBe(false);
  });
});

describe("página que troca membros do DOM (DOM clobbering)", () => {
  it("campo com nome de propriedade não derruba a leitura nem a conferência", async () => {
    const names = ["children", "images", "parentElement", "localName", "getAttribute", "isConnected", "getRootNode", "getBoundingClientRect", "shadowRoot", "nodeType", "textContent", "querySelectorAll", "contentDocument"];
    setup(`<form id="cadastro">${names.map((name) => `<input name="${name}">`).join("")}<p id="alvo">a</p></form>
      ${["images", "querySelectorAll", "body", "visibilityState", "documentElement"].map((name) => `<img name="${name}">`).join("")}`);
    // jsdom não troca as propriedades como o Chrome: imita aqui (o navegador real é conferido no e2e).
    const form = document.forms[0];
    names.forEach((name) => Object.defineProperty(form, name, { value: form.elements[name] }));
    ["images", "querySelectorAll", "body", "visibilityState", "documentElement"].forEach((name) => Object.defineProperty(document, name, { configurable: true, value: document.createElement("img") }));
    entries["largest-contentful-paint"] = [{ startTime: 10, element: form }];
    const sample = await read();
    expect(sample.lcpElement).toMatchObject({ tag: "form", selector: "#cadastro" });
    expect(sample.dom.count).toBeGreaterThan(20);
    expect(form.children).toBe(form.elements.children);
    vi.resetModules();
    const { hasTypedContent } = await import("../src/scripts/performance-page-audit.js");
    expect(hasTypedContent()).toBe(false);
  });
});
