import { describe, expect, it } from "vitest";
import { ESTADOS } from "../src/scripts/data/estados.js";
import { buildMappedRecord, gerarChavePix, pickMappedValue, validarCPF } from "../src/scripts/generators.js";
import { withSeed } from "../src/scripts/domain/random-source.js";
import { resolveFieldFills } from "../src/scripts/domain/field-value.js";

const SP = ESTADOS.find((estado) => estado.sigla === "SP");
const context = () => ({
  nome: "Ana", sobrenome: "Souza", sexo: "Feminino", estado: SP, cidade: "São Paulo",
  cep: "01001-000", endereco: "Praça da Sé", numero: "10", bairro: "Sé", mae: "Maria", pai: "José"
});

describe("buildMappedRecord: um registro por execução", () => {
  it("dá o mesmo registro para a mesma seed", () => {
    const first = withSeed("coerente", () => buildMappedRecord(context(), { getPixType: () => "cpf" }));
    const second = withSeed("coerente", () => buildMappedRecord(context(), { getPixType: () => "cpf" }));
    expect(second).toEqual(first);
    expect(first.cpf).toMatch(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
  });

  it("mantém os valores por tipo com a mesma seed mesmo reordenando os campos", () => {
    const fields = [
      { selector: "#cpf", dataType: "cpf", inputType: "text" },
      { selector: "#email", dataType: "email", inputType: "email" },
      { selector: "#pix", dataType: "pixKey", inputType: "text" },
      { selector: "#senha", dataType: "password", inputType: "password" }
    ];
    const fill = (list) => withSeed("ordem-fixa", () => {
      const record = buildMappedRecord(context(), { getPixType: () => "cpf" });
      const values = resolveFieldFills(list, {
        pickShared: (type, inputType) => pickMappedValue(record, type, inputType),
        generateOwn: () => "nunca"
      });
      return Object.fromEntries(list.map((field, index) => [field.selector, values[index]]));
    });
    const reversed = fields.slice().reverse();
    expect(fill(reversed)).toEqual(fill(fields));
  });

  it("deriva a chave Pix do CPF do registro, com CPF válido", () => {
    const record = buildMappedRecord(context(), { getPixType: () => "cpf" });
    expect(record.pixKey).toBe(record.cpf.replace(/\D/g, ""));
    expect(validarCPF(record.pixKey)).toBe(true);
  });

  it("deriva a chave Pix do e-mail e do telefone do registro", () => {
    const byEmail = buildMappedRecord(context(), { getPixType: () => "email" });
    expect(byEmail.pixKey).toBe(byEmail.email);
    const byPhone = buildMappedRecord(context(), { getPixType: () => "telefone" });
    expect(byPhone.pixKey).toBe(`+55${byPhone.phone.replace(/\D/g, "")}`);
    expect(byPhone.pixKey).toMatch(/^\+55\d{2}9\d{8}$/);
  });

  it("deriva a chave Pix CNPJ do CNPJ do registro, inclusive alfanumérico", () => {
    const record = buildMappedRecord(context(), {
      getPixType: () => "cnpj", getCnpjAlphanumeric: () => true
    });
    expect(record.pixKey).toBe(record.cnpj.replace(/[^0-9A-Z]/gi, ""));
  });

  it("mantém e-mail secundário e WhatsApp distintos do e-mail e do telefone", () => {
    const record = buildMappedRecord(context(), {});
    expect(record.secondaryEmail).not.toBe(record.email);
    expect(record.whatsapp).toMatch(/^\(\d{2}\) 9\d{4}-\d{4}$/);
    expect(Object.keys(record)).toEqual(expect.arrayContaining(["phone", "whatsapp"]));
  });
});

describe("pickMappedValue: consulta o registro", () => {
  const record = { cpf: "123.456.789-09", color: "Prata", colorHex: "#C0C0C0", address: "" };

  it("devolve o valor do tipo pedido", () => {
    expect(pickMappedValue(record, "cpf", "text")).toBe("123.456.789-09");
  });

  it("usa o hexadecimal da cor em input color e o nome nos demais", () => {
    expect(pickMappedValue(record, "color", "color")).toBe("#C0C0C0");
    expect(pickMappedValue(record, "color", "text")).toBe("Prata");
  });

  it("trata checkbox, radio e tipo desconhecido como antes", () => {
    expect(typeof pickMappedValue(record, "text", "checkbox")).toBe("boolean");
    expect(pickMappedValue(record, "text", "radio")).toBe(true);
    expect(pickMappedValue(record, "desconhecido", "text")).toMatch(/^(acme|qa-lab|teste|sandbox|exemplo)\d{2}$/);
    expect(pickMappedValue(record, "address", "text")).toMatch(/^(acme|qa-lab|teste|sandbox|exemplo)\d{2}$/);
  });
});

describe("gerarChavePix com dados do contexto", () => {
  it("usa o CPF, o e-mail e o telefone informados no contexto", () => {
    expect(gerarChavePix("cpf", { cpf: "529.982.247-25" })).toBe("52998224725");
    expect(gerarChavePix("email", { email: "ana@exemplo.com" })).toBe("ana@exemplo.com");
    expect(gerarChavePix("telefone", { telefone: "(11) 91234-5678" })).toBe("+5511912345678");
    expect(gerarChavePix("cnpj", { cnpj: "12.ABC.345/01DE-35" })).toBe("12ABC34501DE35");
  });
});
