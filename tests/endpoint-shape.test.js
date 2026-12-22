import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createContentPageDOM } from "./fixtures/dom-factory.js";
import {
  SHAPE_BYTES_LIMIT,
  describeText,
  describeValue,
  isDataName,
  mergeShapes,
  sanitizeShape
} from "../src/scripts/domain/endpoint-shape.js";

const leaf = (...types) => ({ types });
const names = (shape) => (shape.props || []).map(([name]) => name);
const field = (shape, name) => (shape.props || []).find(([key]) => key === name)?.[1];

// Nomes que são dados de alguém: nunca podem virar nome de campo guardado.
const DATA_NAMES = [
  "529.982.247-25", "52998224725", "maria@exemplo.com", "123e4567-e89b-12d3-a456-426614174000",
  "42", "3.14", "-NxYz12abcDEF345", "5f2b8c9d1e7a4b3c", "usr_8fK2x9Lq", "2024-05-01", "Q1_2024",
  "+5511999998888", "Maria da Silva", "maria.silva", "ABC1D23", "ABC-1234", "cus_NffrFeUfNV2Hib",
  "kJhGfDsAqWeRtYuIoP", "a".repeat(41), "__proto__", "", "x\ny", "<b>"
];
const FIELD_NAMES = ["id", "dataNascimento", "data_nascimento", "x-total", "$ref", "@type", "@odata.context", "address1", "line2", "descrição", "_links", "iso3", "constructor", "enderecoDeEntregaDoCliente", "isPJ", "valorTotalComDesconto"];

describe("isDataName", () => {
  it.each(DATA_NAMES)("%j é dado, não nome de campo", (name) => expect(isDataName(name)).toBe(true));
  it.each(FIELD_NAMES)("%j é nome de campo", (name) => expect(isDataName(name)).toBe(false));
});

describe("describeValue", () => {
  it("guarda só nomes e tipos, com datas e UUID reconhecidos", () => {
    expect(describeValue({
      id: 7, preco: 10.5, ativo: true, nome: "Canário", obs: null, dia: "2024-05-01",
      em: "2024-05-01T10:00:00.123Z", ref: "123e4567-e89b-12d3-a456-426614174000", tags: ["a"]
    })).toEqual({
      types: ["object"],
      props: [
        ["id", leaf("integer")], ["preco", leaf("number")], ["ativo", leaf("boolean")], ["nome", leaf("string")],
        ["obs", leaf("null")], ["dia", leaf("date")], ["em", leaf("date-time")], ["ref", leaf("uuid")],
        ["tags", { types: ["array"], items: leaf("string") }]
      ]
    });
  });

  it("não chama de data o que só parece data", () => {
    expect(describeValue("2024-13-45")).toEqual(leaf("string"));
    expect(describeValue("2024-05-01T10:00:00")).toEqual(leaf("string"));
    expect(describeValue("2024-05-01T99:00:00Z")).toEqual(leaf("string"));
  });

  it("une os itens da lista e marca como opcional o campo que falta em algum", () => {
    const shape = describeValue([{ id: 1, a: "x" }, { id: 2 }, { id: 3.5, a: null, b: true }]);
    expect(shape.items.props).toEqual([
      ["id", { types: ["integer", "number"] }],
      ["a", { types: ["string", "null"], optional: true }],
      ["b", { types: ["boolean"], optional: true }]
    ]);
  });

  it("nome de campo que é dado vira additionalProperties (extra) e some da estrutura", () => {
    const shape = describeValue({ total: 2, "529.982.247-25": { saldo: 10 }, nome: "x" });
    expect(names(shape)).toEqual(["total", "nome"]);
    expect(shape.extra).toEqual({ types: ["object"], props: [["saldo", leaf("integer")]] });
    expect(JSON.stringify(shape)).not.toContain("529");
  });

  it("quando a maioria das chaves é dado, o objeto inteiro é um mapa", () => {
    const shape = describeValue({ "a@x.com": 1, "b@x.com": 2, maria: 3 });
    expect(shape.props).toEqual([]);
    expect(shape.extra).toEqual(leaf("integer"));
  });

  it("para no limite de profundidade e de campos, avisando com cut", () => {
    let deep = 1;
    for (let index = 0; index < 30; index += 1) deep = { a: deep };
    expect(JSON.stringify(describeValue(deep))).toContain('"cut":true');
    const wide = describeValue(Object.fromEntries(Array.from({ length: 500 }, (_, index) => [`c${String.fromCharCode(97 + (index % 26), 97 + Math.floor(index / 26))}`, "x"])));
    expect(wide.props.length).toBeLessThanOrEqual(60);
    expect(wide.cut).toBe(true);
  });
});

describe("describeText (query e formulários)", () => {
  it("deduz o tipo do texto sem confundir documento com número", () => {
    expect(["10", "-3", "1.5", "true", "2024-05-01", "abc", "", "52998224725", "007"].map((text) => describeText(text).types[0]))
      .toEqual(["integer", "integer", "number", "boolean", "date", "string", "string", "string", "string"]);
  });
});

describe("mergeShapes", () => {
  it("campo ausente em uma das chamadas fica opcional e os tipos se unem", () => {
    const merged = mergeShapes(describeValue({ id: 1, nome: "a" }), describeValue({ id: 2.5, extraX: true }));
    expect(merged.props).toEqual([
      ["id", leaf("number")],
      ["nome", { types: ["string"], optional: true }],
      ["extraX", { types: ["boolean"], optional: true }]
    ]);
  });

  it("data misturada com texto vira texto; null não torna os campos opcionais", () => {
    expect(mergeShapes(leaf("date"), leaf("string"))).toEqual(leaf("string"));
    expect(mergeShapes(leaf("date"), leaf("date-time"))).toEqual(leaf("string"));
    expect(mergeShapes(leaf("null"), describeValue({ a: 1 }))).toEqual({ types: ["null", "object"], props: [["a", leaf("integer")]] });
    expect(mergeShapes(null, leaf("integer"))).toEqual(leaf("integer"));
  });

  it("mapa com chaves comuns (nomes de pessoas) é recolhido, inclusive juntando chamadas", () => {
    const one = describeValue({ maria: { saldo: 1, uf: "SP" }, joao: { saldo: 2, uf: "RJ" } });
    const two = describeValue({ pedro: { saldo: 3, uf: "MG" } });
    const merged = mergeShapes(one, two);
    expect(merged.props).toEqual([]);
    expect(names(merged.extra)).toEqual(["saldo", "uf"]);
    expect(JSON.stringify(merged)).not.toMatch(/maria|joao|pedro/);
  });
});

describe("mapa de nomes ao lado de outras chaves", () => {
  const people = (prefix) => ({ [`${prefix}ana`]: { v: 1 }, [`${prefix}bia`]: { v: 2 }, [`${prefix}caio`]: { v: 3 } });

  it("é reconhecido antes de se misturar com os vizinhos: nenhum nome sobra", () => {
    const byDocument = { "529.982.247-25": { saldo: 1 }, "a@b.com": { saldo: 2 }, porNome: people("x") };
    const list = [{ saldo: 1, total: 2 }, people("y")];
    [byDocument, list].forEach((value) => {
      expect(JSON.stringify(describeValue(value))).not.toMatch(/ana|bia|caio/);
      expect(JSON.stringify(mergeShapes(describeValue(value), describeValue(value)))).not.toMatch(/ana|bia|caio/);
    });
  });
});

describe("mapas só com números", () => {
  const keys = Array.from({ length: 22 }, (_, index) => `campo${String.fromCharCode(97 + index)}`);
  it("vinte ou mais contadores viram mapa; um cadastro com muitos textos, não", () => {
    expect(sanitizeShape(describeValue(Object.fromEntries(keys.map((key, index) => [key, index])))).props).toEqual([]);
    expect(sanitizeShape(describeValue(Object.fromEntries(keys.map((key) => [key, "x"])))).props).toHaveLength(22);
  });
});

describe("sanitizeShape (entrada não confiável)", () => {
  it("aceita a estrutura do gravador e recolhe mapas de nomes", () => {
    const clean = sanitizeShape(describeValue({ clientes: { maria: { s: 1 }, joao: { s: 1 }, ana: { s: 2 } } }));
    expect(JSON.stringify(clean)).not.toMatch(/maria|joao|ana/);
    expect(field(clean, "clientes").extra).toEqual({ types: ["object"], props: [["s", leaf("integer")]] });
  });

  it("descarta tipos, chaves e valores estranhos em vez de guardar", () => {
    const clean = sanitizeShape({
      types: ["object", "CANARIO", 5], valor: "CANARIO", cut: "CANARIO",
      props: [["ok", { types: ["string"], example: "CANARIO", optional: "CANARIO" }], ["maria@x.com", { types: ["string"] }], "CANARIO", [5, {}], ["semTipo", null]]
    });
    expect(clean).toEqual({ types: ["object"], props: [["ok", { types: ["string"], optional: true }]], extra: leaf("string"), cut: true });
    expect(JSON.stringify(clean)).not.toContain("CANARIO");
  });

  it("recusa o que não é estrutura", () => {
    [null, undefined, "x", 1, [], {}, { types: "string" }, { types: [] }, { types: ["x"] }].forEach((raw) => expect(sanitizeShape(raw)).toBeNull());
  });

  it("aguenta estrutura cíclica e respeita o limite de tamanho", () => {
    const cyclic = { types: ["object"], props: [] };
    for (let index = 0; index < 20; index += 1) cyclic.props.push([`campoComNomeLongo${"abcdefghijklmnopqrst"[index]}`, cyclic]);
    const clean = sanitizeShape(cyclic);
    expect(new TextEncoder().encode(JSON.stringify(clean)).length).toBeLessThanOrEqual(SHAPE_BYTES_LIMIT);
    expect(JSON.stringify(clean)).toContain('"cut":true');
  });
});

describe("gravador e domínio extraem a mesma estrutura", () => {
  let posted;
  beforeEach(() => {
    createContentPageDOM({ url: "https://app.example.test/pagina" });
    posted = [];
    window.postMessage = (data) => posted.push(data);
  });
  afterEach(() => vi.restoreAllMocks());

  it("para nomes que são dados, listas, mapas, limites e tipos", async () => {
    const samples = [
      { id: 7, preco: 10.5, dia: "2024-05-01", em: "2024-05-01T10:00:00Z", ref: "123e4567-e89b-12d3-a456-426614174000", obs: null, ruim: "2024-13-45" },
      [{ id: 1, a: "x" }, { id: 2 }, { id: 3.5, a: null, b: [] }],
      Object.fromEntries([...DATA_NAMES, ...FIELD_NAMES].map((name, index) => [name, index])),
      { "a@x.com": 1, "b@x.com": 2, maria: 3 },
      Array.from({ length: 200 }, (_, index) => (index > 150 ? { tarde: 1 } : { cedo: 1 })),
      Object.fromEntries(Array.from({ length: 90 }, (_, index) => [`c${String.fromCharCode(97 + (index % 26), 97 + Math.floor(index / 26))}`, { a: { b: { c: 1, d: 2, e: 3 } } }])),
      Object.fromEntries(Array.from({ length: 90 }, (_, index) => [`t${String.fromCharCode(97 + (index % 26), 97 + Math.floor(index / 26))}`, "x"])),
      { ana: { v: 1 }, bia: { v: 2, w: 1 }, caio: { v: 3 } }, { a: [{ v: 1 }], b: [{ v: 2 }], c: [] },
      JSON.parse(`${'{"a":'.repeat(20)}1${"}".repeat(20)}`),
      "texto", 5, null, true
    ];
    let next = 0;
    window.fetch = vi.fn(async () => new Response(JSON.stringify(samples[next++]), { status: 200, headers: { "content-type": "application/json" } }));
    vi.resetModules();
    await import("../src/scripts/endpoint-recorder.js");
    for (const _sample of samples) await window.fetch("/x");
    await vi.waitFor(() => expect(posted).toHaveLength(samples.length));
    expect(posted.map((message) => message.request.responseShape)).toEqual(samples.map((sample) => describeValue(sample)));
  });
});
