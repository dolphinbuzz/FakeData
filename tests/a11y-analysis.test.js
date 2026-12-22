import { describe, expect, it } from "vitest";
import { buildReport, readerPathsFromTree, treeElementCount } from "../src/scripts/domain/a11y-analysis.js";

const domRoot = {
  nodeType: 9, children: [{
    nodeType: 1, backendNodeId: 1, children: [
      { nodeType: 1, backendNodeId: 2, children: [] },
      { nodeType: 1, backendNodeId: 3, children: [{ nodeType: 1, backendNodeId: 4, children: [] }] }
    ]
  }]
};
const axNodes = [
  { nodeId: "r", role: { value: "RootWebArea" }, childIds: ["b"], backendDOMNodeId: 99 },
  { nodeId: "b", role: { value: "button" }, name: { value: "" }, childIds: [], backendDOMNodeId: 4 },
  { nodeId: "x", ignored: true, role: { value: "none" }, childIds: [] }
];
const raw = {
  page: { title: "Cadastro", url: "https://loja.test/cadastro?token=segredo#topo" },
  axeVersion: "4.14.1",
  durationMs: 50,
  rules: [{ id: "button-name", tags: ["wcag2a", "wcag412"], outcome: "violation" }],
  results: [{
    ruleId: "button-name", source: "axe-core", outcome: "violation", impact: "critical", tags: ["wcag2a", "wcag412"],
    help: "", description: "", nodes: [{ selector: "#olho", html: "<button id=\"olho\">", summary: "" }]
  }],
  selectorsByPath: { "1.0": "#olho" },
  tabOrder: [{ path: "1.0", selector: "#olho", label: "", tag: "button" }]
};

describe("buildReport", () => {
  it("monta o relatório com URL sem query nem hash, problemas e o leitor", () => {
    const report = buildReport({
      raw, tree: { axNodes, domRoot }, id: "a11y-1", analyzedAt: "2026-12-21T17:32:00.000Z", durationMs: 1300
    });
    expect(report).toMatchObject({
      version: 1, id: "a11y-1", page: { title: "Cadastro", url: "https://loja.test/cadastro" },
      analyzedAt: "2026-12-21T17:32:00.000Z", durationMs: 1300, withReader: true, axeVersion: "4.14.1"
    });
    expect(report.issues[0].title).toBe("Botão sem nome");
    expect(report.reader.reading[0]).toMatchObject({ roleLabel: "botão", selector: "#olho", problem: { title: "Botão sem nome", severity: "critical" } });
    expect(report.reader.tab[0]).toMatchObject({ selector: "#olho", problem: { title: "Botão sem nome", severity: "critical" } });
  });

  it("sem árvore, o relatório fica só com as regras", () => {
    const report = buildReport({ raw, tree: null, id: "a", analyzedAt: "x", durationMs: 1 });
    expect(report.withReader).toBe(false);
    expect(report.reader).toBe(null);
  });
});

describe("caminhos e contagem da árvore", () => {
  it("lista os caminhos dos elementos da ordem de leitura para o content script", () => {
    expect(readerPathsFromTree({ axNodes, domRoot })).toEqual(["1.0"]);
    expect(readerPathsFromTree(null)).toEqual([]);
  });

  it("conta os nós que o leitor enxerga", () => {
    expect(treeElementCount({ axNodes })).toBe(2);
    expect(treeElementCount(null)).toBe(0);
  });
});

describe("buildReport sem os controles do FakeData", () => {
  it("usa ownControlPaths da página para tirar os botões flutuantes da leitura", () => {
    const report = buildReport({ raw: { ...raw, ownControlPaths: ["1.0"] }, tree: { axNodes, domRoot }, id: "a", analyzedAt: "x", durationMs: 1 });
    expect(report.reader.reading).toEqual([]);
  });
});
