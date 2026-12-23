// Os três textos que dizem o que o relatório de acessibilidade guarda (política em Markdown,
// página de privacidade da extensão e aviso ao salvar) precisam dizer a mesma coisa, sem
// prometer garantia absoluta, e bater com o que a limpeza faz (tests/a11y-field-values.test.js).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SAVE_NOTICE } from "../src/scripts/ui/accessibility-saved.js";

const policy = readFileSync(resolve("PRIVACY_POLICY.md"), "utf8");
const page = readFileSync(resolve("src/privacy.html"), "utf8");
// Só a seção da análise: do título até o próximo título (Markdown) ou o fim da <section>.
const section = (text, start, end) => {
  const from = text.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  return text.slice(from, text.indexOf(end, from + start.length));
};
const TEXTS = {
  "PRIVACY_POLICY.md": section(policy, "### Análise de acessibilidade", "\n## ").toLowerCase(),
  "src/privacy.html": section(page, "<h2>Análise de acessibilidade", "</section>").toLowerCase(),
  "aviso ao salvar": SAVE_NOTICE.toLowerCase()
};

describe("textos de privacidade da análise de acessibilidade", () => {
  it.each(Object.keys(TEXTS))("%s: o que é mascarado, o que entra e o pedido de conferir", (name) => {
    const text = TEXTS[name];
    expect(text).toContain("***");
    expect(text).toContain("confira o relatório antes de compartilhar");
    // O que entra, mesmo depois da limpeza.
    expect(text).toMatch(/repet\w* o que foi digitado/);
    expect(text).toContain("texto livre");
    expect(text).toContain("componentes");
    expect(text).toContain("marcado");
    expect(text).toContain("selecionado");
  });

  it.each(Object.keys(TEXTS))("%s: sem promessa de garantia absoluta", (name) => {
    const text = TEXTS[name];
    expect(text).not.toMatch(/o que não entra\W*valores de campos/);
    expect(text).not.toContain("valores de campos ficam como ***");
    expect(text).not.toMatch(/garant/);
    // Botões, caixas de seleção e botões de opção ficam fora da leitura (o valor deles é do site): não é "todos".
    expect(text).not.toMatch(/todos os campos/);
  });

  it("aviso ao salvar diz que os valores viram *** onde são reconhecidos", () => {
    expect(TEXTS["aviso ao salvar"]).toContain("viram *** onde são reconhecidos");
  });

  it.each(["PRIVACY_POLICY.md", "src/privacy.html"])("%s: declara os limites da procura e o que é lido na memória", (name) => {
    const text = TEXTS[name];
    expect(text).toContain("até 3 caracteres");
    expect(text).toContain("shadow dom");
    expect(text).toMatch(/memória/);
    expect(text).toMatch(/limites/);
    expect(text).toContain("botões, caixas de seleção e botões de opção");
    expect(text).toContain("iframes");
    expect(text).toContain("shadow dom fechado");
    expect(text).toContain("se o leitor anunciar o valor");
    expect(text).toContain("uma palavra igual a um valor digitado também vira ***");
    expect(text).toContain("teto");
    expect(text).toContain("4 milhões de caracteres");
    expect(text).toContain("(abreviado, traduzido, com outra máscara, codificado mais de uma vez, escrito como código json, com caracteres invisíveis no meio ou só em parte)");
    expect(text).toContain("trabalho demais");
  });
});
