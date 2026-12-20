import { afterEach, describe, expect, it, vi } from "vitest";
import { createGeneratorData, generateMappedValue } from "../src/scripts/generators.js";
import { ESTADOS } from "../src/scripts/data/estados.js";
import { REAL_CEPS } from "../src/scripts/data/real-ceps.js";
import { resetRandomSource, withSeed } from "../src/scripts/domain/random-source.js";

const estado = (sigla) => ESTADOS.find((item) => item.sigla === sigla);
const digitsOnly = (value) => String(value).replace(/\D/g, "");
const entryFor = (cep) => REAL_CEPS.find((entry) => entry.cep === digitsOnly(cep));

afterEach(() => {
  resetRandomSource();
  vi.restoreAllMocks();
});

describe("geradores com endereço real", () => {
  it("pessoa: CEP, rua, bairro, cidade, UF e coordenadas do mesmo CEP da lista", () => {
    for (let index = 0; index < 20; index += 1) {
      const data = createGeneratorData({ getState: () => estado("SP") });
      const context = data.person.context();
      const entry = entryFor(context.cep);

      expect(context.cep).toMatch(/^\d{5}-\d{3}$/);
      expect(entry, context.cep).toBeDefined();
      expect(entry.state).toBe("SP");
      expect(context.estado.sigla).toBe("SP");
      expect(context.cidade).toBe(entry.city);
      expect(context.endereco).toBe(entry.street);
      expect(context.bairro).toBe(entry.neighborhood);
      expect(Number(context.coordenadas.latitude)).toBeCloseTo(Number(entry.latitude), 5);
      expect(Number(context.coordenadas.longitude)).toBeCloseTo(Number(entry.longitude), 5);
    }
  });

  it("pessoa: cidade digitada da lista usa um CEP dela, mesmo de outra UF", () => {
    const data = createGeneratorData({ getState: () => estado("SP"), getCity: () => "blumenau" });
    const context = data.person.context();
    expect(context.cep).toBe("89010-025");
    expect(context.cidade).toBe("Blumenau");
    expect(context.estado.sigla).toBe("SC");
  });

  it("pessoa: cidade digitada fora da lista mantém a cidade, com endereço genérico", () => {
    const data = createGeneratorData({ getState: () => estado("SP"), getCity: () => "Sorocaba" });
    const context = data.person.context();
    expect(context.cidade).toBe("Sorocaba");
    expect(context.estado.sigla).toBe("SP");
    expect(context.cep).toMatch(/^\d{5}-\d{3}$/);
    expect(entryFor(context.cep)).toBeUndefined();
  });

  it("CEP geral de cidade pequena: rua genérica e bairro Centro", () => {
    const data = createGeneratorData({ getState: () => estado("AC"), getCity: () => "Cruzeiro do Sul" });
    const context = data.person.context();
    expect(context.cep).toBe("69980-000");
    expect(context.endereco).toMatch(/^(Rua|Avenida) /);
    expect(context.bairro).toBe("Centro");
    expect(context.coordenadas).toEqual({ latitude: "-7.627590", longitude: "-72.677560" });
  });

  it("empresa: endereço real e coerente, com coordenadas", () => {
    const data = createGeneratorData({ getState: () => estado("RJ") });
    const context = data.company.context();
    const entry = entryFor(context.cep);
    expect(entry.state).toBe("RJ");
    expect(context.cidade).toBe(entry.city);
    expect(context.endereco).toBe(entry.street);
    expect(context.bairro).toBe(entry.neighborhood);
    expect(context.coordenadas.latitude).toBe(Number(entry.latitude).toFixed(6));
  });

  it("usa o provedor de endereço informado e a UF dele", () => {
    const getRealAddress = vi.fn(() => ({
      cep: "20010010", state: "RJ", city: "Rio de Janeiro", neighborhood: "Centro",
      street: "Praça Quinze de Novembro (API)", latitude: "", longitude: ""
    }));
    const data = createGeneratorData({ getState: () => estado("SP"), getRealAddress });
    const context = data.person.context();
    expect(getRealAddress).toHaveBeenCalledWith(estado("SP"), "");
    expect(context.estado.sigla).toBe("RJ");
    expect(context.endereco).toBe("Praça Quinze de Novembro (API)");
    // Sem coordenadas no endereço: gera aleatórias no formato de sempre.
    expect(context.coordenadas.latitude).toMatch(/^-?\d+\.\d{6}$/);

    const fields = createGeneratorData({ getState: () => estado("SP"), getRealAddress: () => null }).company.context();
    expect(estado("SP").cidades).toContain(fields.cidade);
  });

  it("CEP digitado continua com prioridade sobre a lista", () => {
    const getRealAddress = vi.fn();
    const data = createGeneratorData({
      getState: () => estado("SP"),
      getRealAddress,
      getAddressOverride: () => ({ cep: "01310930", state: "SP", city: "São Paulo", street: "Avenida Paulista", neighborhood: "Bela Vista" })
    });
    const context = data.person.context();
    expect(getRealAddress).not.toHaveBeenCalled();
    expect(context.cep).toBe("01310930");
    expect(context.endereco).toBe("Avenida Paulista");
  });

  it("com seed é determinístico e não chama a rede", () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy;
    try {
      const gerar = () => withSeed("qa-enderecos", () => {
        const data = createGeneratorData();
        return [data.person.context(), data.company.context()].map((ctx) => ({
          cep: ctx.cep, endereco: ctx.endereco, bairro: ctx.bairro, cidade: ctx.cidade,
          uf: ctx.estado.sigla, coordenadas: ctx.coordenadas
        }));
      });
      expect(gerar()).toEqual(gerar());
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = undefined;
    }
  });

  it("campos mapeados de endereço saem do mesmo endereço", () => {
    const options = { getState: () => estado("MG") };
    const context = createGeneratorData(options).person.context();
    const value = (type) => generateMappedValue(type, context, "", options);
    const entry = entryFor(value("cep"));

    expect(entry.state).toBe("MG");
    expect(value("address")).toBe(entry.street);
    expect(value("neighborhood")).toBe(entry.neighborhood);
    expect(value("city")).toBe(entry.city);
    expect(value("state")).toBe("MG - Minas Gerais");
    expect(value("latitude")).toBe(Number(entry.latitude).toFixed(6));
    expect(value("longitude")).toBe(Number(entry.longitude).toFixed(6));
  });

  it("empresa mapeada usa as coordenadas do endereço da empresa", () => {
    const options = { getState: () => estado("PR") };
    const companyContext = createGeneratorData(options).company.context();
    const entry = entryFor(companyContext.cep);
    expect(generateMappedValue("latitude", companyContext, "", options)).toBe(Number(entry.latitude).toFixed(6));
    expect(generateMappedValue("city", companyContext, "", options)).toBe(entry.city);
  });
});
