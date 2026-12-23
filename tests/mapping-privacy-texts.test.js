// Política e página de privacidade precisam dizer o mesmo sobre o que fica salvo e o que sai
// nos arquivos exportados dos mapeamentos.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (file) => readFileSync(resolve(file), "utf8").replace(/<[^>]+>|[*`]/g, "").toLowerCase();
const FILES = ["PRIVACY_POLICY.md", "src/privacy.html"];

describe.each(FILES)("%s: textos de privacidade dos mapeamentos", (file) => {
  const text = read(file);

  it("o resumo diz o que fica salvo no navegador, sem negar o armazenamento", () => {
    expect(text).not.toMatch(/não coleta, armazena/);
    expect(text).toContain("o que o usuário escolhe salvar (mapeamentos, valores fixados, relatórios de acessibilidade e medições de performance) fica só neste navegador e pode conter dados pessoais");
  });

  it("valores fixados são salvos e saem em Exportar mapeamentos sem máscara", () => {
    expect(text).toMatch(/exportar mapeamentos baixa um json com .*valores fixados, inclusive senhas, sem máscara/);
  });

  it("Page Object: fixture.json, o que é mascarado, o limite e a opção de incluir", () => {
    expect(text).toContain("fixture.json");
    expect(text).toContain("senha, cartão, jwt ou chave de api saem mascarados, a menos que o usuário marque incluir senhas e cartões no fixture");
    expect(text).toContain("um segredo fixado num campo de outro tipo sai como foi digitado");
    expect(text).toContain("confira os arquivos antes de compartilhar");
  });
});
