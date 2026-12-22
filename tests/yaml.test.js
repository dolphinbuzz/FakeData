import yaml from "js-yaml";
import { describe, expect, it } from "vitest";
import { toYaml } from "../src/scripts/domain/yaml.js";

// Textos hostis: tudo precisa voltar igual ao ler o YAML com um leitor de verdade.
const HOSTILE = [
  "", " ", "simples", "com espaço", "termina com espaço ", " começa", "yes", "No", "on", "null", "~", "true", "1", "1.0", "0x1F", "1e3", ".inf",
  "2024-05-01", "12:30:45", "- item", "a: b", "a #b", "#c", "{x}", "[x]", "&ancora", "*ref", "!!js/function 'x'", "| bloco", "> dobra", "%TAG", "@x", "`x`",
  "'aspas'", '"aspas"', "barra \\ invertida", "tab\taqui", "linha1\nlinha2", "linha\r\nwindows", "\nvazia no início", "fim\n", "  recuo\nresto",
  "a\n\n\nb", "a\n  recuada\nb", "---\nnovo: documento", "a\n---\nb", "a\n...\nb", "nulo\u0000", "\u0085\u2028\u2029\ufeff\u007f", "emoji 🎲 ção", "chave: valor\n- x: y", "? x", "=", "<<", "x".repeat(3000)
];

describe("toYaml", () => {
  it.each(HOSTILE)("ida e volta do valor %j", (text) => {
    expect(yaml.load(toYaml({ valor: text, lista: [text] }))).toEqual({ valor: text, lista: [text] });
  });

  it.each(HOSTILE.filter((text) => text !== "<<"))("ida e volta da chave %j", (text) => {
    expect(yaml.load(toYaml({ [text]: { [text]: 1 } }))).toEqual({ [text]: { [text]: 1 } });
  });

  it("mantém números, booleanos, null, vazios e aninhamento", () => {
    const value = { a: 1, b: -1.5, c: true, d: null, e: [], f: {}, g: [[1, [2]], { h: [{ i: 1, j: [] }] }], "200": { k: "200" } };
    expect(yaml.load(toYaml(value))).toEqual(value);
  });

  it("troca surrogate solto, que não existe em YAML, pelo caractere de substituição", () => {
    expect(yaml.load(toYaml({ a: "x\ud800y" }))).toEqual({ a: "x\ufffdy" });
  });

  it("sai legível: texto simples sem aspas, status entre aspas e texto de várias linhas em bloco", () => {
    expect(toYaml({ openapi: "3.0.3", titulo: "Lista de pedidos", nota: "linha 1\nlinha 2", respostas: { "200": { tags: ["pedidos"] } }, vazio: [] })).toBe([
      'openapi: "3.0.3"', "titulo: Lista de pedidos", "nota: |-", "  linha 1", "  linha 2", "respostas:", '  "200":', "    tags:", "      - pedidos", "vazio: []", ""
    ].join("\n"));
  });
});
