// Revisão adversarial (4ª auditoria): cada lugar por onde texto da página entra no relatório,
// contra cada transformação que a própria extensão (ou a página) aplica no caminho. O valor é
// digitado num campo; a página o repete, transformado, em todas as entradas abaixo; o teste
// procura o valor (e um pedaço dele) em todas as saídas, com e sem o leitor.
//
// Entradas de texto da página no relatório:
//   page.title, page.url,
//   issues[].nodes[].html (trecho do elemento do axe e das checagens próprias),
//   issues[].nodes[].label (rótulo curto: aria-label, texto, alt, placeholder, name, title;
//     mensagem de erro solta; placeholder),
//   tabOrder[].label (nome de reserva na ordem do Tab),
//   reader.reading[].name (nome da árvore do Chrome ou refeito pela página; regiões; texto),
//   reader.tab[].name.
//   (Seletores: estruturais, conferidos à parte em accessibility-value-leaks.test.js.)
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

const AXE_SOURCE = readFileSync(resolve("node_modules/axe-core/axe.min.js"), "utf8");
const VIEW = { levelId: "wcag22aaa", severities: ["critical", "serious", "moderate", "minor", "review"], showBestPractices: true };
let dom;
afterEach(() => dom && dom.window.close());

const VALUE = "Ana Knr D'Ávila & Cia <7>";
const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Cada transformação: o valor digitado e como a página o mostra.
const TRANSFORMS = {
  "sem transformação": { typed: VALUE, shown: VALUE },
  "maiúsculas": { typed: VALUE, shown: VALUE.toUpperCase() },
  "espaços e quebras de linha": { typed: VALUE, shown: VALUE.replace(/ /g, "  \n\t ") },
  "NFD na página, NFC digitado": { typed: VALUE.normalize("NFC"), shown: VALUE.normalize("NFD") },
  "NFC na página, NFD digitado": { typed: VALUE.normalize("NFD"), shown: VALUE.normalize("NFC") },
  "espaço vira NBSP (outerHTML escreve &nbsp;)": { typed: VALUE, shown: VALUE.replace(/ /g, "\u00A0") },
  "espaço vira U+202F": { typed: VALUE, shown: VALUE.replace(/ /g, "\u202F") },
  "espaço vira U+2009": { typed: VALUE, shown: VALUE.replace(/ /g, "\u2009") },
  "U+200B (largura zero) junto do espaço": { typed: VALUE, shown: VALUE.replace(/ /g, " \u200B") },
  "digitado com NBSP, página com espaço comum": { typed: VALUE.replace(/ /g, "\u00A0"), shown: VALUE },
  "codificado em URL": { typed: VALUE, shown: VALUE, url: true },
  "corte em 400 e 80 (o valor cruza o limite)": { typed: VALUE, shown: VALUE, cut: true }
};

function pageFor({ shown, cut }) {
  const lead = cut ? "x ".repeat(186) : "";
  const labelLead = cut ? "r ".repeat(36) : "";
  return `<!doctype html><html lang="pt-BR"><head><title>${esc(shown)}</title></head><body><main aria-label="Região ${esc(shown)}">
    <h1>Página</h1>
    <input id="campo" aria-label="Campo">
    <input aria-label="${esc(labelLead + shown)}" autocomplete="nao-existe" placeholder="p">
    <div id="clica" onclick="void 0" title="${esc(shown)}">${esc(lead + shown)} <img alt="${esc(shown)}" src="/i.png"></div>
    <input id="ph" placeholder="${esc(labelLead + shown)}">
    <div><input id="comerro"><span class="error">${esc(labelLead + shown)}</span></div>
    <a id="lnk" href="/x/${encodeURIComponent(shown)}">${esc(labelLead + shown)}</a>
  </main></body></html>`;
}

function treeFor(shown) {
  const ids = new Map();
  let next = 1;
  const toNode = (element) => {
    const id = next++;
    ids.set(element, id);
    return { nodeType: 1, backendNodeId: id, children: [...element.children].map(toNode) };
  };
  const domRoot = { nodeType: 9, children: [toNode(document.documentElement)] };
  const named = [["main", "main", `Região ${shown}`], ["[autocomplete]", "textbox", shown], ["#lnk", "link", shown], ["#clica", "generic", ""]];
  const axNodes = [{ nodeId: "root", role: { value: "RootWebArea" }, childIds: [], backendDOMNodeId: 0 }];
  named.forEach(([selector, role, name], index) => {
    axNodes.push({ nodeId: `n${index}`, role: { value: role }, name: { value: name }, childIds: [], backendDOMNodeId: ids.get(document.querySelector(selector)) });
    axNodes[0].childIds.push(`n${index}`);
  });
  axNodes.push({ nodeId: "t", role: { value: "StaticText" }, name: { value: `Você digitou ${shown}` }, childIds: [] });
  axNodes[0].childIds.push("t");
  return { axNodes, domRoot };
}

function decoded(text) {
  let value = String(text).replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  value = value.replace(/&#160;|&#x0*a0;/gi, " ").replace(/(%[0-9A-Fa-f]{2})+/g, (run) => { try { return decodeURIComponent(run); } catch { return run; } });
  return value.normalize("NFC").toLowerCase().replace(/\u200B|\u200C|\u200D|\u2060|\u00AD/g, "").replace(/\s+/g, " ").replace(/\\(.)/g, "$1");
}

async function run(transform, withReader) {
  const url = transform.url ? `https://loja.test/busca/${encodeURIComponent(transform.shown)}` : "https://loja.test/pagina";
  dom = new JSDOM(pageFor(transform), { url, pretendToBeVisual: true, runScripts: "outside-only" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, Element: dom.window.Element, Node: dom.window.Node, HTMLElement: dom.window.HTMLElement });
  dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 10, height: 10 }];
  dom.window.eval(AXE_SOURCE);
  document.getElementById("campo").value = transform.typed;
  vi.resetModules();
  const audit = await import("../src/scripts/accessibility-page-audit.js");
  const selectorEngine = await import("../src/scripts/selector-engine.js");
  const { buildReport, readerPathsFromTree } = await import("../src/scripts/domain/a11y-analysis.js");
  const exports = await import("../src/scripts/domain/a11y-report.js");
  const tree = withReader ? treeFor(transform.shown) : null;
  const raw = await audit.runPageAudit({ axe: dom.window.axe, selectorEngine, readerPaths: tree ? readerPathsFromTree(tree) : [] });
  const report = buildReport({ raw, tree, id: "a", analyzedAt: "2026-12-23T10:00:00.000Z", durationMs: 1 });
  return {
    raw,
    report,
    outputs: {
      report: JSON.stringify(report),
      markdown: exports.reportToMarkdown(report, VIEW),
      csv: exports.reportToCsv(report, VIEW),
      json: exports.reportToJson(report, VIEW),
      html: exports.reportToHtml(report, VIEW),
      summary: exports.reportSummaryMarkdown(report, VIEW)
    }
  };
}

describe("revisão adversarial: o valor não sai por nenhuma entrada, com nenhuma transformação", () => {
  const needles = [VALUE, VALUE.slice(0, 10)];
  for (const withReader of [true, false]) {
    it.each(Object.keys(TRANSFORMS))(`${withReader ? "com" : "sem"} o leitor — %s`, async (name) => {
      const { raw, report, outputs } = await run(TRANSFORMS[name], withReader);
      // Confere que as entradas existiram de fato (senão o teste não provaria nada).
      const nodes = report.issues.flatMap((issue) => issue.nodes);
      expect(nodes.some((node) => node.label.includes("***"))).toBe(true);
      expect(nodes.some((node) => node.html.includes("***"))).toBe(true);
      expect(raw.tabOrder.some((item) => item.label.includes("***"))).toBe(true);
      expect(report.page.title).toContain("***");
      if (withReader) {
        expect(report.reader.reading.some((row) => row.kind === "landmark" && row.name.includes("***"))).toBe(true);
        expect(report.reader.reading.some((row) => row.kind === "text" && row.name.includes("***"))).toBe(true);
        expect(report.reader.tab.some((row) => row.name.includes("***"))).toBe(true);
      }
      if (TRANSFORMS[name].url) expect(report.page.url).toContain("***");
      const leaks = [];
      Object.entries(outputs).forEach(([where, text]) => {
        const clean = decoded(text);
        needles.forEach((needle) => { if (clean.includes(decoded(needle))) leaks.push(`${where}: ${needle}`); });
      });
      expect(leaks).toEqual([]);
    });
  }
});
