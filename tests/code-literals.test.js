import { describe, expect, it } from "vitest";
import {
  createIdentifierRegistry,
  sanitizeComment,
  stringLiteral,
  toCamelIdentifier,
  toPascalIdentifier
} from "../src/scripts/domain/code-literals.js";

describe("stringLiteral", () => {
  it("gera literal com aspas duplas que volta ao valor original", () => {
    const hostile = "a`b${process.exit(1)}\"c'd*/\\e\nf";
    const literal = stringLiteral(hostile);
    expect(literal.startsWith('"')).toBe(true);
    expect(JSON.parse(literal)).toBe(hostile);
    expect(literal).not.toContain("\n");
  });

  it("escapa os separadores de linha e de parágrafo Unicode", () => {
    const literal = stringLiteral("a\u2028b\u2029c");
    expect(literal).toBe('"a\\u2028b\\u2029c"');
    expect(JSON.parse(literal)).toBe("a\u2028b\u2029c");
  });

  it("converte valores que não são texto", () => {
    expect(stringLiteral(undefined)).toBe('""');
    expect(stringLiteral(42)).toBe('"42"');
  });
});

describe("sanitizeComment", () => {
  it("tira quebras de linha (inclusive Unicode) e o fim de comentário de bloco", () => {
    const text = sanitizeComment("linha 1\r\nlinha 2\u2028x\u2029y */ fim");
    expect(text).toBe("linha 1 linha 2 x y * / fim");
    expect(text).not.toMatch(/[\r\n\u2028\u2029]/);
    expect(text).not.toContain("*/");
  });

  it("não deixa */ reaparecer depois de juntar pedaços", () => {
    expect(sanitizeComment("**//")).not.toContain("*/");
    expect(sanitizeComment("*\n/")).not.toContain("*/");
  });

  it("limita o tamanho", () => {
    expect(sanitizeComment("x".repeat(500)).length).toBeLessThanOrEqual(200);
  });
});

describe("identificadores", () => {
  it("camelCase ASCII a partir de rótulos com acento e símbolos", () => {
    expect(toCamelIdentifier("Nome completo*")).toBe("nomeCompleto");
    expect(toCamelIdentifier("Endereço de e-mail")).toBe("enderecoDeEMail");
    expect(toCamelIdentifier("CPF")).toBe("cpf");
  });

  it("PascalCase para nomes de classe", () => {
    expect(toPascalIdentifier("Cadastro de cliente")).toBe("CadastroDeCliente");
    expect(toPascalIdentifier("Automático /WebTable.html · estado 1")).toBe("AutomaticoWebTableHtmlEstado1");
  });

  it("só sai identificador da allowlist [A-Za-z_][A-Za-z0-9_]*", () => {
    const registry = createIdentifierRegistry();
    ["`${x}`", "'; drop", "123", "", "日本語", "__proto__", "a*/b"].forEach((text) => {
      expect(registry.take(text, "campo")).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/);
    });
  });

  it("começa com letra quando o rótulo começa com dígito e usa o fallback sem letras", () => {
    const registry = createIdentifierRegistry();
    expect(registry.take("2ª via", "campo")).toBe("campo2aVia");
    expect(registry.take("***", "campo")).toBe("campo");
  });

  it("deduplica de forma estável na ordem de chegada", () => {
    const registry = createIdentifierRegistry();
    // "Nome 2" vira nome2, que já foi usado pelo segundo "Nome": ganha o próprio sufixo.
    expect(["Nome", "Nome", "nome", "Nome 2", "Nome"].map((label) => registry.take(label, "campo")))
      .toEqual(["nome", "nome2", "nome3", "nome22", "nome4"]);
    const again = createIdentifierRegistry();
    expect(["Nome", "Nome", "nome", "Nome 2", "Nome"].map((label) => again.take(label, "campo")))
      .toEqual(["nome", "nome2", "nome3", "nome22", "nome4"]);
  });

  it("foge de palavras reservadas e dos nomes pedidos como reservados", () => {
    const registry = createIdentifierRegistry({ reserved: ["page", "preencher"] });
    expect(registry.take("class", "campo")).toBe("class_");
    expect(registry.take("Page", "campo")).toBe("page_");
    expect(registry.take("preencher", "campo")).toBe("preencher_");
    expect(registry.take("constructor", "campo")).toBe("constructor_");
    expect(registry.take("__proto__", "campo")).toBe("proto");
  });
});
