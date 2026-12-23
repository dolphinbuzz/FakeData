// 4ª auditoria: valores de campos que escapavam da limpeza única. Cada teste monta a página
// no JSDOM com o axe-core real, roda a análise da página e o buildReport da extensão, e
// procura o valor em todas as saídas (relatório, Markdown, CSV, JSON, HTML e resumo).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

const AXE_SOURCE = readFileSync(resolve("node_modules/axe-core/axe.min.js"), "utf8");
const VIEW = { levelId: "wcag22aaa", severities: ["critical", "serious", "moderate", "minor", "review"], showBestPractices: true };
let dom;

function setupPage(html, { url = "https://loja.test/cadastro", withAxe = true } = {}) {
  dom = new JSDOM(html, { url, pretendToBeVisual: true, runScripts: "outside-only" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.Element = dom.window.Element;
  globalThis.Node = dom.window.Node;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Document = dom.window.Document;
  globalThis.DocumentFragment = dom.window.DocumentFragment;
  dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 10, height: 10 }];
  if (withAxe) dom.window.eval(AXE_SOURCE);
  return dom.window;
}

async function modules() {
  vi.resetModules();
  return {
    audit: await import("../src/scripts/accessibility-page-audit.js"),
    selectorEngine: await import("../src/scripts/selector-engine.js"),
    analysis: await import("../src/scripts/domain/a11y-analysis.js"),
    exports: await import("../src/scripts/domain/a11y-report.js")
  };
}

function outputsOf(report, exports) {
  return {
    report: JSON.stringify(report),
    markdown: exports.reportToMarkdown(report, VIEW),
    csv: exports.reportToCsv(report, VIEW),
    json: exports.reportToJson(report, VIEW),
    html: exports.reportToHtml(report, VIEW),
    summary: exports.reportSummaryMarkdown(report, VIEW)
  };
}

// Procura o valor depois de desfazer o que as saídas podem ter feito com ele: escape HTML,
// codificação de URL, espaços, maiúsculas e normalização Unicode.
function decoded(text) {
  let value = String(text).replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  value = value.replace(/(%[0-9A-Fa-f]{2})+/g, (run) => { try { return decodeURIComponent(run); } catch { return run; } });
  return value.normalize("NFC").toLowerCase().replace(/[\s\u00A0]+/g, " ").replace(/\\(.)/g, "$1");
}
function leaksIn(outputs, needles) {
  const found = [];
  Object.entries(outputs).forEach(([where, text]) => {
    const clean = decoded(text);
    needles.forEach((needle) => { if (clean.includes(decoded(needle))) found.push(`${where}: ${needle}`); });
  });
  return found;
}

async function analyze({ html, url, fill, readerTree, engine, axe, limits }) {
  const win = setupPage(html, { url });
  if (fill) fill(document);
  const { audit, selectorEngine, analysis, exports } = await modules();
  const tree = readerTree ? readerTree(audit) : null;
  const raw = await audit.runPageAudit({
    axe: axe ? axe(win) : win.axe,
    selectorEngine: engine ? engine(selectorEngine) : selectorEngine,
    readerPaths: tree ? analysis.readerPathsFromTree(tree) : [],
    ...(limits ? { limits } : {})
  });
  const report = analysis.buildReport({ raw, tree, id: "a11y-1", analyzedAt: "2026-12-23T10:00:00.000Z", durationMs: 1 });
  return { raw, report, outputs: outputsOf(report, exports), audit };
}

afterEach(() => dom && dom.window.close());

describe("B4: seletores dos problemas do axe-core sem o valor", () => {
  const PAGE = `<!doctype html><html lang="pt-BR"><head><title>Login</title></head><body><main><h1>Login</h1>
    <input type="password" aria-label="ver S3nh@Knr!x" autocomplete="nao-existe">
    <input id="RotuloKnr33" autocomplete="nao-existe" aria-label="Rótulo">
    <input id="joãoknr@x.com" autocomplete="nao-existe" aria-label="E-mail">
  </main></body></html>`;
  const fill = (doc) => {
    doc.querySelector("[type=password]").value = "S3nh@Knr!x";
    doc.getElementById("RotuloKnr33").value = "RotuloKnr33";
    doc.getElementById("joãoknr@x.com").value = "joãoknr@x.com";
  };

  it("aria-label com a senha, id igual ao valor e id com acento: nenhum seletor leva o valor e todos acham o campo", async () => {
    const { raw, outputs } = await analyze({ html: PAGE, fill });
    const nodes = raw.results.filter((result) => result.source === "axe-core").flatMap((result) => result.nodes);
    expect(raw.results.some((result) => result.ruleId === "autocomplete-valid")).toBe(true);
    expect(nodes.length).toBeGreaterThanOrEqual(3);
    nodes.forEach((node) => {
      expect(node.selector).not.toMatch(/Knr/i);
      expect(document.querySelectorAll(node.selector)).toHaveLength(1);
    });
    expect(leaksIn(outputs, ["S3nh@Knr!x", "RotuloKnr33", "joãoknr@x.com"])).toEqual([]);
  });

  it("rede de segurança: seletor que ainda leva um valor vira o caminho por tags, nunca máscara", async () => {
    // Motor de seletores com defeito: ignora o rejectSelector e devolve o aria-label (com a senha).
    const engine = (real) => ({
      ...real,
      selectorFor: (element, options) => (element.localName === "input"
        ? { selector: `input[aria-label="${element.getAttribute("aria-label")}"]` }
        : real.selectorFor(element, options))
    });
    const { raw } = await analyze({ html: PAGE, fill, engine });
    const nodes = raw.results.flatMap((result) => result.nodes);
    nodes.forEach((node) => {
      expect(node.selector).not.toMatch(/Knr|\*\*\*/);
      expect(document.querySelectorAll(node.selector)).toHaveLength(1);
    });
    expect(nodes.map((node) => node.selector)).toContain("body > main > input:nth-of-type(1)");
  });

  it("rede de segurança do relatório: seletor com valor que chegue à extensão sai como nulo", async () => {
    const { buildReport } = await import("../src/scripts/domain/a11y-analysis.js");
    const report = buildReport({
      raw: {
        page: { title: "x", url: "https://loja.test/" }, rules: [], selectorsByPath: { 1: "#segredoKnr" },
        results: [{ ruleId: "label", source: "axe-core", outcome: "violation", impact: "critical", tags: ["wcag2a"], nodes: [{ selector: "#segredoKnr", html: "", label: "" }] }],
        tabOrder: [{ path: "1", selector: "#segredoKnr", label: "", tag: "input" }], secrets: ["segredoKnr"]
      },
      tree: null, id: "a", analyzedAt: "2026-12-23T10:00:00.000Z", durationMs: 1
    });
    expect(JSON.stringify(report)).not.toMatch(/segredoKnr/);
    expect(report.issues[0].nodes[0].selector).toBe(null);
  });
});

describe("B5: transformações da própria extensão", () => {
  it("corte do trecho (400) e do rótulo (80) depois da limpeza: nem parte do valor sobra", async () => {
    const filler = "texto ".repeat(64);
    const { outputs } = await analyze({
      html: `<!doctype html><html lang="pt-BR"><head><title>Corte</title></head><body><main><h1>Corte</h1>
        <input id="cpf" aria-label="CPF">
        <div id="clica" onclick="void 0">${filler.slice(0, 380)}529.982.247-25 fim</div>
        <div id="clica2" onclick="void 0" aria-label="${"rótulo ".repeat(10)}529.982.247-25">x</div>
      </main></body></html>`,
      fill: (doc) => { doc.getElementById("cpf").value = "529.982.247-25"; }
    });
    expect(leaksIn(outputs, ["529.982", "529.982.247"])).toEqual([]);
  });

  it("D'Avila & Cia em atributo e em texto, como o outerHTML escreve", async () => {
    const { outputs } = await analyze({
      html: `<!doctype html><html lang="pt-BR"><head><title>Escape</title></head><body><main><h1>Escape</h1>
        <input id="empresa" aria-label="Empresa">
        <div id="clica" onclick="void 0" title="D'Avila &amp; Cia">D'Avila &amp; Cia <img alt="D'Avila &amp; Cia" src="/x.png"></div>
      </main></body></html>`,
      fill: (doc) => { doc.getElementById("empresa").value = "D'Avila & Cia"; }
    });
    expect(leaksIn(outputs, ["D'Avila & Cia", "D'Avila"])).toEqual([]);
  });

  it("espaços repetidos e quebra de linha no texto da página", async () => {
    const { outputs } = await analyze({
      html: `<!doctype html><html lang="pt-BR"><head><title>Espaços</title></head><body><main><h1>Espaços</h1>
        <input id="nome" aria-label="Nome">
        <div id="clica" onclick="void 0">Olá Ana    Maria
          EspacoKnr</div>
      </main></body></html>`,
      fill: (doc) => { doc.getElementById("nome").value = "Ana Maria EspacoKnr"; }
    });
    expect(leaksIn(outputs, ["Ana Maria EspacoKnr"])).toEqual([]);
  });

  it("valor codificado na URL da página e em links", async () => {
    const { outputs } = await analyze({
      url: "https://loja.test/busca/Maria%20UrlKnr",
      html: `<!doctype html><html lang="pt-BR"><head><title>Busca</title></head><body><main><h1>Busca</h1>
        <input id="q" aria-label="Busca">
        <div id="clica" onclick="void 0"><a href="/busca/Maria%20UrlKnr?x=1">Ir</a></div>
      </main></body></html>`,
      fill: (doc) => { doc.getElementById("q").value = "Maria UrlKnr"; }
    });
    expect(leaksIn(outputs, ["Maria UrlKnr", "UrlKnr"])).toEqual([]);
  });
});

describe("DOM clobbering: formulário com campos que escondem membros do próprio form", () => {
  // O JSDOM não faz os campos nomeados esconderem os membros do form, como o Chrome faz
  // ([LegacyOverrideBuiltIns]); aqui o efeito é reproduzido à mão em cada nome.
  async function clobbered(names) {
    return analyze({
      html: `<!doctype html><html lang="pt-BR"><head><title>Clobber</title></head><body><main><h1>Clobber</h1>
        <form id="f" onclick="void 0" aria-label="Formulário">${names.map((name) => `<input name="${name}" aria-label="Campo ${name}">`).join("")}</form>
        <button></button>
      </main></body></html>`,
      fill: (doc) => {
        const form = doc.getElementById("f");
        doc.querySelectorAll("input").forEach((input, index) => { input.value = `ClobberKnr${index}`; });
        const named = Object.fromEntries(names.map((name) => [name, doc.querySelector(`input[name="${name}"]`)]));
        names.forEach((name) => Object.defineProperty(form, name, { configurable: true, get: () => named[name] }));
      }
    });
  }

  // parentElement fica de fora aqui: o closest do próprio JSDOM sobe pelo parentElement público e
  // não termina. Esse nome é conferido no Chromium real (a11y-e2e.mjs).
  it("membros que só o FakeData lê (closest, matches, id, children…): análise completa, com o axe", async () => {
    const { raw, outputs } = await clobbered(["closest", "matches", "id", "name", "value", "tagName", "children",
      "textContent", "querySelectorAll", "querySelector", "labels", "getRootNode", "type", "elements", "tabIndex", "disabled", "style"]);
    expect(raw.axeFailed).toBe(false);
    expect(raw.results.some((result) => result.ruleId === "button-name")).toBe(true);
    expect(raw.secrets).toEqual(expect.arrayContaining(["ClobberKnr0"]));
    expect(leaksIn(outputs, ["ClobberKnr"])).toEqual([]);
  });

  it("membros que o axe-core lê (getAttribute, cloneNode…): a análise termina só com as checagens do FakeData e diz isso", async () => {
    const { raw, report, outputs } = await clobbered(["getAttribute", "hasAttribute", "attributes", "cloneNode"]);
    expect(raw.axeFailed).toBe(true);
    expect(report.axeFailed).toBe(true);
    expect(outputs.markdown).toContain("o axe-core não conseguiu analisar esta página");
    expect(leaksIn(outputs, ["ClobberKnr"])).toEqual([]);
  });
});

describe("janela de tempo: valor digitado durante a análise", () => {
  it("os valores são lidos de novo no fim e as duas listas se juntam", async () => {
    const { outputs, raw } = await analyze({
      html: `<!doctype html><html lang="pt-BR"><head><title>Tempo</title></head><body><main><h1>Tempo</h1>
        <input id="a" aria-label="Campo A"><div id="eco" onclick="void 0">-</div>
      </main></body></html>`,
      fill: (doc) => { doc.getElementById("a").value = "AntesKnr"; },
      axe: (win) => ({
        version: "x",
        run: async () => {
          // A pessoa digita enquanto o axe roda; a página repete o valor num texto.
          win.document.getElementById("a").value = "DepoisKnr";
          win.document.getElementById("eco").textContent = "Você digitou DepoisKnr e antes AntesKnr";
          return { violations: [], incomplete: [], passes: [], inapplicable: [] };
        }
      })
    });
    expect(raw.secrets).toEqual(expect.arrayContaining(["AntesKnr", "DepoisKnr"]));
    expect(leaksIn(outputs, ["AntesKnr", "DepoisKnr"])).toEqual([]);
  });
});

describe("teto da coleta", () => {
  it("passou do teto: o relatório diz que a limpeza ficou incompleta", async () => {
    const { raw, report, outputs } = await analyze({
      html: `<!doctype html><html lang="pt-BR"><head><title>Teto</title></head><body><main><h1>Teto</h1>
        ${Array.from({ length: 5 }, (_v, i) => `<input id="c${i}" aria-label="C${i}">`).join("")}</main></body></html>`,
      fill: (doc) => doc.querySelectorAll("input").forEach((input, i) => { input.value = `TetoKnr${i}`; }),
      limits: { maxEntries: 3, maxValueLength: 100, maxTotalChars: 100000 }
    });
    expect(raw.cleaningComplete).toBe(false);
    expect(report.cleaningIncomplete).toBe(true);
    expect(outputs.markdown).toContain("limpeza dos valores ficou incompleta");
    expect(outputs.html).toContain("limpeza dos valores ficou incompleta");
    expect(outputs.csv).toContain("limpeza dos valores ficou incompleta");
    expect(outputs.summary).toContain("limpeza dos valores ficou incompleta");
  });

  it("dentro do teto, nada de aviso", async () => {
    const { report, outputs } = await analyze({
      html: `<!doctype html><html lang="pt-BR"><head><title>Ok</title></head><body><main><h1>Ok</h1><input aria-label="A"></main></body></html>`
    });
    expect(report.cleaningIncomplete).toBe(false);
    expect(outputs.markdown).not.toContain("incompleta");
  });
});

describe("B8: nada é clonado no documento vivo", () => {
  const PAGE = `<!doctype html><html lang="pt-BR"><head><title>Clone</title></head><body><main><h1>Clone</h1>
    <div id="clica" onclick="void 0"><img src="/foto.png?v=1" srcset="/a.png?x=1 1x"><x-conta></x-conta><video src="/v.mp4?t=1"></video>Abrir</div>
    <button id="rot" aria-labelledby="ref"></button><div id="ref">Rótulo <x-conta></x-conta><input id="campo"></div>
  </main></body></html>`;

  async function prepare() {
    const win = setupPage(PAGE);
    // Componente da página: o construtor conta quantas vezes rodou (num clone no documento vivo,
    // o navegador roda o construtor de novo).
    win.eval("window.constructed = 0; customElements.define('x-conta', class extends HTMLElement { constructor() { super(); window.constructed += 1; } });");
    document.getElementById("campo").value = "CloneKnr";
    const before = win.constructed;
    // Qualquer clone de nó do documento vivo falha o teste.
    const nativeClone = win.Node.prototype.cloneNode;
    const liveClones = [];
    win.Node.prototype.cloneNode = function cloneNode(...args) {
      if (this.ownerDocument === win.document || this === win.document) liveClones.push(this.nodeName);
      return nativeClone.apply(this, args);
    };
    const { audit, selectorEngine, analysis } = await modules();
    return { win, audit, selectorEngine, analysis, before, liveClones };
  }

  it("trechos, rótulos e nomes refeitos: nenhum cloneNode no documento vivo e nenhum construtor da página rodou", async () => {
    const { win, audit, selectorEngine, before, liveClones } = await prepare();
    const raw = await audit.runPageAudit({ axe: win.axe, selectorEngine, readerPaths: [audit.elementPath(document.getElementById("rot"))] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(liveClones).toEqual([]);
    expect(win.constructed).toBe(before);
    expect(raw.namesByPath[audit.elementPath(document.getElementById("rot"))]).toBe("Rótulo");
    const html = raw.results.flatMap((result) => result.nodes).map((node) => node.html).join("\n");
    expect(html).toContain('src="/foto.png"');
  });

  it("trecho que chega só como texto também não usa o documento vivo", async () => {
    const { audit, liveClones } = await prepare();
    const created = [];
    const nativeCreate = window.Document.prototype.createElement;
    window.Document.prototype.createElement = function createElement(...args) {
      if (this === window.document) created.push(args[0]);
      return nativeCreate.apply(this, args);
    };
    expect(audit.sanitizeHtmlString('<img src="/x.png?t=1"><x-conta></x-conta>')).toBe('<img src="/x.png"><x-conta></x-conta>');
    expect(created).toEqual([]);
    expect(liveClones).toEqual([]);
  });
});

describe("6ª auditoria: seletores", () => {
  const PAGE = `<!doctype html><html lang="pt-BR"><head><title>Seletores</title></head><body><main><h1>Seletores</h1>
    <input id="cpf6" aria-label="CPF"><input id="cvv" aria-label="CVV">
    <input data-testid="%529.982.247-25%" autocomplete="nao-existe" aria-label="A">
    <input data-testid="cvv-739" autocomplete="nao-existe" aria-label="B">
    <input data-testid="item-1" autocomplete="nao-existe" aria-label="C"><input id="qtd" aria-label="Qtd">
  </main></body></html>`;
  const fill = (doc) => {
    doc.getElementById("cpf6").value = "529.982.247-25";
    doc.getElementById("cvv").value = "739";
    doc.getElementById("qtd").value = "1";
  };

  it("B9 e N6: seletor com %valor% e com o CVV recalculado; “item-1” com valor “1” continua", async () => {
    const { raw } = await analyze({ html: PAGE, fill });
    const selectors = raw.results.flatMap((result) => result.nodes.map((node) => node.selector));
    expect(selectors.join(" ")).not.toMatch(/529|739/);
    expect(selectors).toContain('[data-testid="item-1"]');
    selectors.forEach((selector) => expect(document.querySelectorAll(selector)).toHaveLength(1));
  });

  it("seletor do motor que acha mais de um elemento (ou outro elemento) vira o caminho por tags", async () => {
    // Cada campo num bloco próprio: "input:nth-of-type(1)" acha todos eles.
    const html = `<!doctype html><html lang="pt-BR"><head><title>Únicos</title></head><body><main><h1>Únicos</h1>
      ${Array.from({ length: 4 }, (_v, i) => `<div><input autocomplete="nao-existe" aria-label="C${i}"></div>`).join("")}</main></body></html>`;
    const engine = (real) => ({ ...real, selectorFor: (element, options) => (element.localName === "input" ? { selector: "input:nth-of-type(1)" } : real.selectorFor(element, options)) });
    const { raw, audit } = await analyze({ html, engine });
    raw.results.flatMap((result) => result.nodes).forEach((node) => expect(document.querySelectorAll(node.selector)).toHaveLength(1));
    raw.tabOrder.forEach((item) => expect(document.querySelector(item.selector)).toBe(audit.resolvePath(item.path)));
    expect(raw.tabOrder.map((item) => item.selector)).toContain("body > main > div:nth-of-type(2) > input");
  });
});
