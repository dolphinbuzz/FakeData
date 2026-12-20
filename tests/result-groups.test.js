import { describe, expect, it } from "vitest";
import { displayResultLabel, groupResultLabels } from "../src/scripts/domain/result-groups.js";
import { createGeneratorData } from "../src/scripts/generators/dataset.js";

describe("groupResultLabels", () => {
  it("separa os campos de Pessoa por assunto, na ordem dos grupos", () => {
    const groups = groupResultLabels("person", ["CVV", "Nome", "E-mail", "CPF"]);
    expect(groups).toEqual([
      { title: "Identificação", labels: ["Nome", "CPF"] },
      { title: "Contato", labels: ["E-mail"] },
      { title: "Financeiro", labels: ["CVV"] }
    ]);
  });

  it("manda rótulos desconhecidos para Outros, no fim", () => {
    expect(groupResultLabels("person", ["Nome", "Campo novo"]).at(-1)).toEqual({ title: "Outros", labels: ["Campo novo"] });
  });

  it("mantém Veículo e Empresa numa lista única, sem título", () => {
    expect(groupResultLabels("vehicle", ["Placa", "Marca"])).toEqual([{ title: "", labels: ["Placa", "Marca"] }]);
  });

  it("cobre todos os campos que o gerador de Pessoa produz, sem sobrar em Outros", () => {
    const labels = createGeneratorData().person.fields.map(([label]) => label);
    const groups = groupResultLabels("person", labels);
    expect(groups.map((group) => group.title)).not.toContain("Outros");
    expect(groups.flatMap((group) => group.labels).sort()).toEqual([...labels].sort());
  });
});

describe("displayResultLabel", () => {
  it("mostra a chave Endereço (só o logradouro) como Rua", () => {
    expect(displayResultLabel("Endereço")).toBe("Rua");
  });

  it("mantém os nomes que não têm troca", () => {
    expect(displayResultLabel("Bairro")).toBe("Bairro");
    expect(displayResultLabel("API key")).toBe("Chave de API");
  });
});
