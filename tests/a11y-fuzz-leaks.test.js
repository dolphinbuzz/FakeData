// Gerador aleatório no estilo do auditor (5ª auditoria): milhares de valores × (texto e
// atributo) × transformações da página, do navegador e da própria extensão. O texto final é
// decodificado (entidades, URL, Unicode, caixa, espaços) e comparado com o valor. Semente fixa:
// a mesma execução sempre gera os mesmos casos; uma falha mostra o caso para reproduzir.
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

// Milhares de casos: com a cobertura instrumentando o código, passam dos 5 s padrão.
vi.setConfig({ testTimeout: 120000 });
import { STRUCTURAL_KEYS, createSecretMatcher, secretVariants } from "../src/scripts/domain/a11y-field-values.js";

function prng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHABET = [..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ãçéíõúÁÉßẞ&'\"<>@.-_/|#%+:;!?,()•●"];
const SPACES = [" ", "  ", "\n", "\t", "\u00A0", "\u202F", "\u2009", " \u200B", "\u3000"];
const FILLER = "zqzq";

function randomValue(random) {
  const words = 1 + Math.floor(random() * 4);
  return Array.from({ length: words }, () => {
    const size = 1 + Math.floor(random() * 9);
    return Array.from({ length: size }, () => ALPHABET[Math.floor(random() * ALPHABET.length)]).join("");
  }).join(" ");
}

const pick = (random, list) => list[Math.floor(random() * list.length)];

// Transformações da página e do navegador (a extensão aplica as dela: escape no outerHTML,
// corte, colapso de espaço).
function transform(random, value) {
  let shown = value;
  const steps = [];
  const caseStep = pick(random, ["igual", "maiúsculas", "minúsculas"]);
  if (caseStep === "maiúsculas") shown = shown.toUpperCase();
  if (caseStep === "minúsculas") shown = shown.toLowerCase();
  steps.push(caseStep);
  const space = pick(random, SPACES);
  shown = shown.replace(/ /g, space);
  steps.push(`espaço=${JSON.stringify(space)}`);
  const normal = pick(random, ["NFC", "NFD"]);
  shown = shown.normalize(normal);
  steps.push(normal);
  return { shown, steps };
}

function decoded(text) {
  let value = String(text).replace(/&nbsp;|&#160;|&#x0*a0;/gi, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  value = value.replace(/(%[0-9A-Fa-f]{2})+/g, (run) => { try { return decodeURIComponent(run); } catch { return run; } });
  return value.normalize("NFC").toLowerCase().replace(/ß/g, "ss").replace(/\u200B|\u200C|\u200D|\u2060|\u00AD/g, "").replace(/\s+/g, " ").trim();
}

// Mesma regra do casador: até 3 caracteres, só como palavra inteira.
function stillThere(output, value) {
  const needle = decoded(value);
  if (!needle) return false;
  const haystack = decoded(output);
  if ([...needle].length > 3) return haystack.includes(needle);
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(haystack);
}

describe("gerador aleatório: casador sobre o HTML que o navegador serializa", () => {
  const dom = new JSDOM("<!doctype html><body></body>");
  const doc = dom.window.document;

  it("5.000 casos (texto, atributo e URL) sem nenhum valor sobrando", () => {
    const random = prng(20261223);
    const failures = [];
    for (let index = 0; index < 5000; index += 1) {
      const value = randomValue(random);
      const typed = random() < 0.2 ? value.replace(/ /g, "\u00A0") : value;
      const { shown, steps } = transform(random, value);
      const place = pick(random, ["texto", "atributo", "url"]);
      const span = doc.createElement("span");
      if (place === "texto") span.textContent = `${FILLER} ${shown} ${FILLER}`;
      if (place === "atributo") span.setAttribute("title", shown);
      if (place === "url") span.setAttribute("data-href", `/busca/${pick(random, [encodeURIComponent, encodeURI, (text) => text.replace(/[^\x21-\x7E]/gu, (char) => encodeURIComponent(char))])(shown)}`);
      const html = span.outerHTML;
      const output = createSecretMatcher(secretVariants([{ type: "text", value: typed }])).mask(html);
      if (stillThere(output, value)) failures.push({ index, value, typed, place, steps, html, output });
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });
});

// Textos do relatório que vêm da página: tudo menos as chaves estruturais e o catálogo fixo.
function pageStrings(report) {
  const out = [];
  const walk = (value, key) => {
    if (STRUCTURAL_KEYS.has(key) || ["title", "summary", "why", "fix", "example"].includes(key) && key !== "pageTitle") return;
    if (typeof value === "string") out.push(value);
    else if (Array.isArray(value)) value.forEach((item) => walk(item, ""));
    else if (value && typeof value === "object") Object.entries(value).forEach(([name, item]) => walk(item, name));
  };
  walk({ ...report, page: { pageTitle: report.page.title, url: report.page.url } }, "");
  return out;
}

describe("gerador aleatório: análise da página inteira (trechos, rótulos, seletores, título)", () => {
  let page;
  afterEach(() => page && page.window.close());

  it("150 páginas com o valor digitado e repetido, transformado, em texto e atributos", async () => {
    const random = prng(1223);
    const failures = [];
    for (let index = 0; index < 150; index += 1) {
      const value = randomValue(random);
      const { shown, steps } = transform(random, value);
      page = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title></title></head><body><main><h1>P</h1><input id="campo" aria-label="Campo"><div id="eco" onclick="void 0"></div><input id="alvo" autocomplete="nao-existe"></main></body></html>`, { url: "https://loja.test/", pretendToBeVisual: true });
      Object.assign(globalThis, { window: page.window, document: page.window.document, Element: page.window.Element, Node: page.window.Node, HTMLElement: page.window.HTMLElement });
      page.window.HTMLElement.prototype.getClientRects = () => [{ width: 10, height: 10 }];
      const d = page.window.document;
      d.title = shown;
      d.getElementById("campo").value = value;
      d.getElementById("eco").textContent = `${FILLER} ${shown} ${FILLER}`;
      d.getElementById("eco").setAttribute("title", shown);
      d.getElementById("alvo").setAttribute("aria-label", shown);
      d.getElementById("alvo").setAttribute("data-testid", shown);
      vi.resetModules();
      const audit = await import("../src/scripts/accessibility-page-audit.js");
      const selectorEngine = await import("../src/scripts/selector-engine.js");
      const { buildReport } = await import("../src/scripts/domain/a11y-analysis.js");
      const { reportToJson, reportToCsv, reportToMarkdown } = await import("../src/scripts/domain/a11y-report.js");
      const target = d.getElementById("alvo");
      const axe = { version: "x", run: async () => ({ violations: [{ id: "autocomplete-valid", impact: "serious", tags: ["wcag21aa"], nodes: [{ element: target, html: "", any: [], all: [], none: [] }] }], incomplete: [] }) };
      const raw = await audit.runPageAudit({ axe, selectorEngine });
      const report = buildReport({ raw, tree: null, id: "a", analyzedAt: "2026-12-23T10:00:00.000Z", durationMs: 1 });
      const view = { levelId: "wcag22aaa", severities: ["critical", "serious", "moderate", "minor", "review"], showBestPractices: true };
      // Valor de até 3 caracteres: procurado só nos textos que vêm da página (os arquivos têm
      // textos fixos como "WCAG 1.3.1" e vírgulas do CSV, que dariam falso positivo). Valor maior:
      // procurado também em todos os arquivos.
      const exportsText = [reportToJson(report, view), reportToCsv(report, view), reportToMarkdown(report, view)].join("\n");
      const fromPage = pageStrings(report).join("\n");
      if (stillThere(fromPage, value) || ([...decoded(value)].length > 3 && stillThere(exportsText, value))) failures.push({ index, value, steps, where: "texto" });
      const selectors = report.issues.flatMap((issue) => issue.nodes.map((node) => node.selector)).filter(Boolean);
      selectors.forEach((selector) => {
        if (d.querySelectorAll(selector).length !== 1) failures.push({ index, value, steps, selector, where: "seletor não acha" });
        if ([...decoded(value)].length > 3 && stillThere(selector.replace(/\\(.)/g, "$1"), value)) failures.push({ index, value, steps, selector, where: "seletor com valor" });
      });
      page.window.close();
      page = null;
    }
    expect(failures.slice(0, 5)).toEqual([]);
  }, 120000);
});

// Propriedade (6ª auditoria): um valor que aparece no texto EXATAMENTE como foi digitado é
// sempre mascarado, qualquer que seja o vizinho e o conteúdo do valor. Única exceção declarada:
// valor de até 3 caracteres colado a letra ou número (dentro de palavra).
const NEIGHBORS = ["", "%", "100%", "%2", "&", "&#", "&amp", ";", "\\", "\\u00", "7", "x", "<", ">", "\"", "'",
  "•", "😀", "\u0301", "\u200B", " ", "\u00A0", "%25", "&lt;", "+", "#"];
const VALUE_ALPHABET = [..."abcdeXYZ0123456789ãéß%&;#<>\"'•.-/@ "];

function propertyValue(random) {
  const size = 1 + Math.floor(random() * 14);
  const value = Array.from({ length: size }, () => VALUE_ALPHABET[Math.floor(random() * VALUE_ALPHABET.length)]).join("").trim();
  return value || "k";
}

const insideWord = (value, left, right) => [...value].length <= 3 &&
  (/[\p{L}\p{N}]$/u.test(left) || /^[\p{L}\p{N}]/u.test(right) || /^[\p{M}]/u.test(right));

describe("propriedade: valor idêntico ao digitado sempre sai, com qualquer vizinho", () => {
  const dom = new JSDOM("<!doctype html><body></body>");
  const doc = dom.window.document;

  it("12 valores × 26 × 26 vizinhos × (texto e atributo) = 16.224 casos", () => {
    const random = prng(6);
    const failures = [];
    let cases = 0;
    for (let n = 0; n < 12; n += 1) {
      const value = n === 0 ? "529.982.247-25" : n === 1 ? "senha100%" : n === 2 ? "amp;segredo9" : propertyValue(random);
      const matcher = createSecretMatcher(secretVariants([{ type: "text", value }]));
      for (const left of NEIGHBORS) {
        for (const right of NEIGHBORS) {
          for (const place of ["texto", "atributo"]) {
            cases += 1;
            if (insideWord(value, left, right)) continue;
            const span = doc.createElement("span");
            const shown = `${left}${value}${right}`;
            if (place === "texto") span.textContent = shown;
            else span.setAttribute("title", shown);
            const output = matcher.mask(span.outerHTML);
            const back = doc.createElement("div");
            back.innerHTML = output;
            const node = back.firstElementChild;
            const decodedText = node ? (place === "texto" ? node.textContent : node.getAttribute("title") || "") : back.textContent;
            if (decodedText.includes(value) || output.includes(value)) failures.push({ value, left, right, place, output });
          }
        }
      }
    }
    expect(cases).toBe(16224);
    expect(failures.slice(0, 5)).toEqual([]);
  });
});
