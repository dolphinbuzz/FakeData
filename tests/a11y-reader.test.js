import { describe, expect, it } from "vitest";
import {
  attachProblems,
  attachSelectors,
  buildPathIndex,
  buildReadingRows,
  buildTabRows,
  pathsOf,
  spokenText
} from "../src/scripts/domain/a11y-reader.js";

// DOM.getDocument (Chrome DevTools Protocol), reduzido: #document > html > (head, body > ...).
const domRoot = {
  nodeType: 9, backendNodeId: 1, children: [
    { nodeType: 10, backendNodeId: 2 },
    {
      nodeType: 1, backendNodeId: 3, localName: "html", children: [
        { nodeType: 1, backendNodeId: 4, localName: "head", children: [] },
        {
          nodeType: 1, backendNodeId: 5, localName: "body", children: [
            { nodeType: 3, backendNodeId: 6 },
            {
              nodeType: 1, backendNodeId: 7, localName: "header", children: [
                { nodeType: 1, backendNodeId: 8, localName: "a", children: [] }
              ]
            },
            {
              nodeType: 1, backendNodeId: 9, localName: "main", children: [
                { nodeType: 1, backendNodeId: 10, localName: "h1", children: [{ nodeType: 3, backendNodeId: 11 }] },
                { nodeType: 1, backendNodeId: 12, localName: "input", children: [] },
                { nodeType: 1, backendNodeId: 13, localName: "button", children: [] },
                { nodeType: 1, backendNodeId: 14, localName: "p", children: [] },
                { nodeType: 1, backendNodeId: 15, localName: "button", children: [] }
              ]
            }
          ]
        }
      ]
    }
  ]
};

const prop = (name, value) => ({ name, value: { type: "x", value } });
// Accessibility.getFullAXTree, reduzido.
const axNodes = [
  { nodeId: "1", role: { value: "RootWebArea" }, name: { value: "Cadastro" }, childIds: ["2", "4"], backendDOMNodeId: 1 },
  { nodeId: "2", role: { value: "banner" }, name: { value: "" }, childIds: ["3"], backendDOMNodeId: 7 },
  { nodeId: "3", role: { value: "link" }, name: { value: "" }, childIds: ["30"], backendDOMNodeId: 8 },
  { nodeId: "30", role: { value: "StaticText" }, name: { value: "texto dentro do link" }, childIds: [] },
  { nodeId: "4", role: { value: "main" }, name: { value: "" }, childIds: ["5", "6", "7", "8", "10"], backendDOMNodeId: 9 },
  { nodeId: "5", role: { value: "heading" }, name: { value: "Crie sua conta" }, properties: [prop("level", 1)], childIds: [], backendDOMNodeId: 10 },
  {
    nodeId: "6", role: { value: "textbox" }, name: { value: "E-mail" },
    properties: [prop("required", true), prop("invalid", "true"), prop("focusable", true)], childIds: [], backendDOMNodeId: 12
  },
  { nodeId: "7", role: { value: "button" }, name: { value: "Enviar" }, properties: [prop("disabled", true)], childIds: [], backendDOMNodeId: 13 },
  { nodeId: "8", role: { value: "paragraph" }, name: { value: "" }, childIds: ["9", "11"], backendDOMNodeId: 14 },
  { nodeId: "9", role: { value: "StaticText" }, name: { value: "Usamos cookies." }, childIds: [] },
  { nodeId: "11", role: { value: "StaticText" }, name: { value: "   " }, childIds: [] },
  { nodeId: "10", ignored: true, role: { value: "none" }, name: { value: "" }, childIds: [], backendDOMNodeId: 15 }
];

describe("buildPathIndex", () => {
  it("dá a cada elemento o caminho de índices de filhos-elemento a partir do html", () => {
    const index = buildPathIndex(domRoot);
    expect(index.get(3)).toBe("");
    expect(index.get(5)).toBe("1");
    expect(index.get(8)).toBe("1.0.0");
    expect(index.get(13)).toBe("1.1.2");
    // Nó de texto não ganha caminho e não desloca os irmãos elemento.
    expect(index.has(6)).toBe(false);
  });

  it("tolera documento sem html", () => {
    expect(buildPathIndex({ nodeType: 9, children: [] }).size).toBe(0);
    expect(buildPathIndex(null).size).toBe(0);
  });
});

describe("buildReadingRows", () => {
  const rows = buildReadingRows(axNodes, buildPathIndex(domRoot));

  it("percorre a árvore em ordem e mostra regiões como contexto", () => {
    expect(rows.map((row) => [row.kind, row.depth, row.name, row.roleLabel])).toEqual([
      ["landmark", 0, "Banner", "região"],
      ["element", 1, "", "link"],
      ["landmark", 0, "Principal", "região"],
      ["element", 1, "Crie sua conta", "título"],
      ["element", 1, "E-mail", "caixa de edição"],
      ["element", 1, "Enviar", "botão"],
      ["text", 1, "Usamos cookies.", "texto"]
    ]);
  });

  it("não desce nos controles: o texto do link faz parte do nome dele", () => {
    expect(rows.some((row) => row.name === "texto dentro do link")).toBe(false);
  });

  it("traduz os estados que o leitor anuncia", () => {
    expect(rows[3].states).toEqual(["nível 1"]);
    expect(rows[4].states).toEqual(["obrigatório", "inválido"]);
    expect(rows[5].states).toEqual(["indisponível"]);
  });

  it("guarda o caminho do elemento para achar o seletor depois", () => {
    expect(rows[1].path).toBe("1.0.0");
    expect(rows[6].path).toBe(null);
  });

  it("monta a fala como o leitor diz: nome, papel, estados", () => {
    expect(spokenText(rows[4])).toBe("E-mail, caixa de edição, obrigatório, inválido");
    expect(spokenText(rows[1])).toBe("link");
  });

  it("limita a quantidade de linhas", () => {
    expect(buildReadingRows(axNodes, buildPathIndex(domRoot), { limit: 2 })).toHaveLength(2);
  });

  it("tolera árvore vazia ou sem raiz", () => {
    expect(buildReadingRows([], new Map())).toEqual([]);
    expect(buildReadingRows(undefined, new Map())).toEqual([]);
  });

  it("lista os caminhos de todos os elementos e regiões das linhas", () => {
    // Regiões (banner, principal) também: o nome delas pode vir de um campo referenciado.
    expect(pathsOf(rows)).toEqual(["1.0", "1.0.0", "1.1", "1.1.0", "1.1.1", "1.1.2"]);
  });
});

describe("buildTabRows", () => {
  const index = buildPathIndex(domRoot);

  it("segue a ordem do Tab vinda da página e usa a fala da árvore de acessibilidade", () => {
    const rows = buildTabRows([
      { path: "1.1.1", selector: "#email", label: "", tag: "input" },
      { path: "1.0.0", selector: "#whats", label: "", tag: "a" }
    ], axNodes, index);
    expect(rows.map((row) => [row.name, row.roleLabel, row.selector])).toEqual([
      ["E-mail", "caixa de edição", "#email"],
      ["", "link", "#whats"]
    ]);
  });

  it("elemento escondido do leitor que recebe foco fica sem fala e com problema", () => {
    const [row] = buildTabRows([{ path: "1.1.4", selector: "#x", label: "Fechar", tag: "button" }], axNodes, index);
    expect(row.hidden).toBe(true);
    expect(row.name).toBe("(sem fala)");
    expect(row.problem).toEqual({ title: "Recebe foco, mas o leitor não diz nada", severity: "serious" });
  });

  it("sem nó na árvore, usa o texto e a tag vindos da página", () => {
    const [row] = buildTabRows([{ path: "9.9", selector: "#y", label: "Ajuda", tag: "a" }], axNodes, index);
    expect(row.name).toBe("Ajuda");
    expect(row.roleLabel).toBe("link");
  });
});

describe("attachSelectors e attachProblems", () => {
  it("põe o seletor de cada caminho e o problema de maior gravidade do elemento", () => {
    const rows = attachSelectors(buildReadingRows(axNodes, buildPathIndex(domRoot)), {
      "1.0.0": "[data-cy=\"whats\"]",
      "1.1.1": "#email"
    });
    const issues = [
      { title: "Contraste baixo", severity: "serious", nodes: [{ selector: "#email" }] },
      { title: "Mensagem de erro solta do campo", severity: "moderate", nodes: [{ selector: "#email" }] }
    ];
    const withProblems = attachProblems(rows, issues);
    expect(withProblems[1].selector).toBe("[data-cy=\"whats\"]");
    expect(withProblems[4].problem).toEqual({ title: "Contraste baixo", severity: "serious" });
  });

  it("controle sem nome ganha o problema “Sem nome” mesmo sem regra correspondente", () => {
    const rows = attachProblems(buildReadingRows(axNodes, buildPathIndex(domRoot)), []);
    expect(rows[1].problem).toEqual({ title: "Sem nome", severity: "serious" });
    expect(rows[3].problem).toBe(null);
  });
});

describe("nome refeito pela página substitui o da árvore", () => {
  // Árvore como o Chrome devolve: o nome de quem aponta para um campo inclui o valor dele. A
  // página manda o nome refeito sem o campo (namesByPath); a limpeza dos valores em si é feita
  // no relatório inteiro (a11y-field-values.js), não aqui.
  const tree = [
    { nodeId: "r", role: { value: "RootWebArea" }, childIds: ["reg", "btn"] },
    { nodeId: "reg", role: { value: "region" }, name: { value: "Busca CANARIO-REGIAO" }, childIds: [], backendDOMNodeId: 1 },
    { nodeId: "btn", role: { value: "button" }, name: { value: "Rótulo CANARIO-LABELLEDBY" }, childIds: [], backendDOMNodeId: 2 }
  ];
  const index = new Map([[1, "0"], [2, "1"]]);
  const names = { 0: "Busca", 1: "Rótulo" };

  it("na ordem de leitura, inclusive em regiões", () => {
    const rows = buildReadingRows(tree, index, { names });
    expect(rows.map((row) => row.name)).toEqual(["Busca", "Rótulo"]);
    expect(JSON.stringify(rows)).not.toMatch(/CANARIO/);
  });

  it("na ordem do Tab, com ou sem nó na árvore", () => {
    const tab = buildTabRows([
      { path: "1", selector: "#b", label: "", tag: "button" },
      { path: "9", selector: "#x", label: "Rótulo da página", tag: "input" }
    ], tree, index, { names: { ...names, 9: "Refeito" } });
    expect(tab.map((row) => row.name)).toEqual(["Rótulo", "Refeito"]);
  });

  it("sem nome refeito, fica o nome da árvore", () => {
    expect(buildReadingRows(tree, index).map((row) => row.name)).toEqual(["Busca CANARIO-REGIAO", "Rótulo CANARIO-LABELLEDBY"]);
  });

  it("regiões também entram nos caminhos pedidos à página", () => {
    expect(pathsOf(buildReadingRows(tree, index))).toEqual(["0", "1"]);
  });
});

describe("controles do próprio FakeData fora da leitura", () => {
  it("pula o nó (e os filhos) cujo caminho está nos controles da extensão", () => {
    const index = buildPathIndex(domRoot);
    // "1.1.2" é o botão Enviar; tratado como controle do FakeData.
    const rows = buildReadingRows(axNodes, index, { excludePaths: ["1.1.2"] });
    expect(rows.some((row) => row.name === "Enviar")).toBe(false);
    expect(rows.some((row) => row.name === "E-mail")).toBe(true);
  });
});

describe("campos de data e hora", () => {
  it("são um item só, com o papel em português (o Chrome usa Date, DateTime e InputTime)", () => {
    const tree = [
      { nodeId: "r", role: { value: "RootWebArea" }, childIds: ["d", "t", "m"] },
      { nodeId: "d", role: { value: "Date" }, name: { value: "Nascimento" }, childIds: ["dia"] },
      { nodeId: "dia", role: { value: "spinbutton" }, name: { value: "Dia" }, childIds: [] },
      { nodeId: "t", role: { value: "InputTime" }, name: { value: "Hora" }, childIds: [] },
      { nodeId: "m", role: { value: "DateTime" }, name: { value: "Quando" }, childIds: [] }
    ];
    expect(buildReadingRows(tree, new Map()).map(spokenText)).toEqual([
      "Nascimento, campo de data", "Hora, campo de hora", "Quando, campo de data e hora"
    ]);
  });
});
