import { afterEach, describe, expect, it } from "vitest";
import { findRealCeps, pickDistinctRealAddresses, pickRealAddress } from "../src/scripts/domain/real-address.js";
import { REAL_CEPS } from "../src/scripts/data/real-ceps.js";
import { resetRandomSource, withSeed } from "../src/scripts/domain/random-source.js";

const LIST = [
  { cep: "01001000", state: "SP", city: "São Paulo", neighborhood: "Sé", street: "Praça da Sé", latitude: "-23.5", longitude: "-46.6" },
  { cep: "13010010", state: "SP", city: "Campinas", neighborhood: "Centro", street: "Rua A", latitude: "-22.9", longitude: "-47.0" },
  { cep: "20010010", state: "RJ", city: "Rio de Janeiro", neighborhood: "Centro", street: "Praça XV", latitude: "-22.9", longitude: "-43.1" }
];

afterEach(() => resetRandomSource());

describe("sorteio de endereços reais", () => {
  it("filtra por cidade (sem acento e sem caixa) e prefere a UF informada", () => {
    expect(findRealCeps({ city: "sao paulo" }, LIST).map((entry) => entry.cep)).toEqual(["01001000"]);
    expect(findRealCeps({ uf: "RJ", city: "Campinas" }, LIST).map((entry) => entry.cep)).toEqual(["13010010"]);
  });

  it("não inventa CEP para cidade fora da lista", () => {
    expect(findRealCeps({ uf: "SP", city: "Sorocaba" }, LIST)).toEqual([]);
    expect(pickRealAddress({ uf: "SP", city: "Sorocaba" }, LIST)).toBeNull();
  });

  it("usa a UF, as cidades aceitas dela e todas as UFs com ALL", () => {
    expect(findRealCeps({ uf: "sp" }, LIST)).toHaveLength(2);
    expect(findRealCeps({ uf: "SP", cities: ["Campinas"] }, LIST).map((entry) => entry.cep)).toEqual(["13010010"]);
    // Nenhuma cidade aceita com CEP: vale a UF inteira.
    expect(findRealCeps({ uf: "SP", cities: ["Sorocaba"] }, LIST)).toHaveLength(2);
    expect(findRealCeps({ uf: "ALL" }, LIST)).toHaveLength(3);
    expect(findRealCeps({}, LIST)).toHaveLength(3);
    expect(findRealCeps({ uf: "SP" })).toEqual(REAL_CEPS.filter((entry) => entry.state === "SP"));
  });

  it("devolve cópia, sem deixar alterar a lista", () => {
    const address = pickRealAddress({ uf: "RJ" }, LIST);
    address.street = "alterada";
    expect(LIST[2].street).toBe("Praça XV");
  });

  it("sorteia CEPs distintos até o limite pedido", () => {
    const addresses = pickDistinctRealAddresses({ uf: "ALL" }, 5, LIST);
    expect(addresses).toHaveLength(3);
    expect(new Set(addresses.map((entry) => entry.cep)).size).toBe(3);
    expect(pickDistinctRealAddresses({ uf: "SP" }, 1, LIST)).toHaveLength(1);
  });

  it("é determinístico com seed", () => {
    const sortear = () => withSeed("qa", () => [pickRealAddress({ uf: "ALL" }), pickRealAddress({ uf: "ALL" })]);
    expect(sortear()).toEqual(sortear());
  });
});
