import { describe, expect, it } from "vitest";
import { REAL_CEPS, REAL_CEPS_CHECKED_AT } from "../src/scripts/data/real-ceps.js";
import { ESTADOS } from "../src/scripts/data/estados.js";

describe("lista local de CEPs reais", () => {
  it("todo CEP tem 8 dígitos, é único e tem UF válida", () => {
    const ufs = new Set(ESTADOS.map((estado) => estado.sigla));
    for (const entry of REAL_CEPS) {
      expect(entry.cep, entry.city).toMatch(/^\d{8}$/);
      expect(ufs.has(entry.state), `${entry.cep} ${entry.state}`).toBe(true);
    }
    expect(new Set(REAL_CEPS.map((entry) => entry.cep)).size).toBe(REAL_CEPS.length);
    expect(REAL_CEPS_CHECKED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("as cidades batem com data/estados.js, na mesma UF", () => {
    for (const entry of REAL_CEPS) {
      const estado = ESTADOS.find((item) => item.sigla === entry.state);
      expect(estado.cidades, `${entry.cep} ${entry.city}`).toContain(entry.city);
    }
  });

  it("cobre todas as cidades de data/estados.js", () => {
    const cobertas = new Set(REAL_CEPS.map((entry) => `${entry.state}|${entry.city}`));
    const faltando = ESTADOS.flatMap((estado) => estado.cidades.map((cidade) => `${estado.sigla}|${cidade}`))
      .filter((chave) => !cobertas.has(chave));
    expect(faltando).toEqual([]);
  });

  it("guarda coordenadas válidas dentro do Brasil para o fallback offline", () => {
    for (const entry of REAL_CEPS) {
      const latitude = Number(entry.latitude);
      const longitude = Number(entry.longitude);
      expect(latitude, entry.cep).toBeGreaterThan(-34);
      expect(latitude, entry.cep).toBeLessThan(5.3);
      expect(longitude, entry.cep).toBeGreaterThan(-74);
      expect(longitude, entry.cep).toBeLessThan(-34.7);
      expect(typeof entry.street).toBe("string");
      expect(typeof entry.neighborhood).toBe("string");
    }
  });

  it("mantém os valores de referência conferidos na BrasilAPI", () => {
    expect(REAL_CEPS).toContainEqual(expect.objectContaining({
      cep: "01001000", state: "SP", city: "São Paulo", neighborhood: "Sé", street: "Praça da Sé"
    }));
    expect(REAL_CEPS).toContainEqual(expect.objectContaining({
      cep: "89010025", state: "SC", city: "Blumenau", street: "Rua Doutor Luiz de Freitas Melro"
    }));
    // CEP geral de cidade pequena: a API devolve rua e bairro nulos.
    expect(REAL_CEPS).toContainEqual(expect.objectContaining({
      cep: "69980000", city: "Cruzeiro do Sul", street: "", neighborhood: ""
    }));
  });
});
