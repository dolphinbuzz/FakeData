import { describe, expect, it } from "vitest";
import { isSearchActive, matchesResultSearch, normalizeSearchText } from "../src/scripts/domain/result-search.js";

describe("normalizeSearchText", () => {
  it("tira acentos e cedilha e passa para minúsculas", () => {
    expect(normalizeSearchText("Agência")).toBe("agencia");
    expect(normalizeSearchText("NACIONALIDADE")).toBe("nacionalidade");
    expect(normalizeSearchText("Mãe")).toBe("mae");
    expect(normalizeSearchText("Endereço")).toBe("endereco");
    expect(normalizeSearchText("Título de eleitor")).toBe("titulo de eleitor");
  });

  it("junta espaços repetidos e apara as pontas", () => {
    expect(normalizeSearchText("  nome   fantasia ")).toBe("nome fantasia");
  });

  it("trata valores vazios e não textuais sem quebrar", () => {
    expect(normalizeSearchText(undefined)).toBe("");
    expect(normalizeSearchText(null)).toBe("");
    expect(normalizeSearchText(42)).toBe("42");
  });
});

describe("matchesResultSearch", () => {
  it("encontra o texto em qualquer posição do nome", () => {
    expect(matchesResultSearch("Nome", "ome")).toBe(true);
    expect(matchesResultSearch("Nome fantasia", "ome")).toBe(true);
    expect(matchesResultSearch("Sobrenome", "ome")).toBe(true);
    expect(matchesResultSearch("CPF", "ome")).toBe(false);
  });

  it("ignora maiúsculas e acentos dos dois lados", () => {
    expect(matchesResultSearch("Agência", "agencia")).toBe(true);
    expect(matchesResultSearch("Agencia", "AGÊNCIA")).toBe(true);
    expect(matchesResultSearch("Validade CNH", "cnh")).toBe(true);
  });

  it("não ignora a ordem das palavras: procura o trecho inteiro", () => {
    expect(matchesResultSearch("Telefone fixo", "fone fi")).toBe(true);
    expect(matchesResultSearch("Telefone fixo", "fixo telefone")).toBe(false);
  });

  it("aceita tudo quando a busca está vazia ou só tem espaços", () => {
    expect(matchesResultSearch("CVV", "")).toBe(true);
    expect(matchesResultSearch("CVV", "   ")).toBe(true);
    expect(matchesResultSearch("CVV", undefined)).toBe(true);
  });

  it("trata caracteres especiais como texto comum, não como expressão regular", () => {
    expect(matchesResultSearch("PIS/PASEP", "s/p")).toBe(true);
    expect(matchesResultSearch("Cartão (teste)", "(teste)")).toBe(true);
    expect(matchesResultSearch("Peso / Altura", ".*")).toBe(false);
  });
});

describe("matchesResultSearch - sinônimos", () => {
  it("encontra a Rua também por endereço e logradouro, sem acentos nem caixa", () => {
    expect(matchesResultSearch("Rua", "Endereço")).toBe(true);
    expect(matchesResultSearch("Rua", "ender")).toBe(true);
    expect(matchesResultSearch("Rua", "LOGRADOURO")).toBe(true);
    expect(matchesResultSearch("Rua", "bairro")).toBe(false);
  });

  it("não espalha os sinônimos da Rua para outros campos", () => {
    expect(matchesResultSearch("Bairro", "endereço")).toBe(false);
    expect(matchesResultSearch("Número", "logradouro")).toBe(false);
  });
});

describe("isSearchActive", () => {
  it("só considera ativa a busca com algum caractere visível", () => {
    expect(isSearchActive("a")).toBe(true);
    expect(isSearchActive("  ")).toBe(false);
    expect(isSearchActive("")).toBe(false);
    expect(isSearchActive(undefined)).toBe(false);
  });
});
