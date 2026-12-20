import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AddressApiError,
  clearAddressApiCache,
  fetchAddressByCep,
  fetchMunicipiosByUf,
  getCachedAddress,
  normalizeCep,
  normalizeUf,
  normalizeAddressResponse,
  normalizeMunicipiosResponse
} from "../src/scripts/domain/address-api.js";

afterEach(() => {
  clearAddressApiCache();
  vi.restoreAllMocks();
});

describe("address API contracts", () => {
  it("normaliza CEP e UF", () => {
    expect(normalizeCep("01310-930")).toBe("01310930");
    expect(normalizeUf(" sp ")).toBe("SP");
    expect(() => normalizeCep("123")).toThrow(AddressApiError);
    expect(() => normalizeUf("São Paulo")).toThrow(AddressApiError);
  });

  it("valida municípios e endereço externos", () => {
    expect(normalizeMunicipiosResponse([
      { nome: "Campinas", codigo_ibge: "3509502" },
      { nome: "", codigo_ibge: "0000000" },
      null
    ])).toEqual([{ nome: "Campinas", codigo_ibge: "3509502" }]);

    expect(normalizeAddressResponse({
      cep: "89010025",
      state: "SC",
      city: "Blumenau",
      neighborhood: "Centro",
      street: "Rua Doutor Luiz de Freitas Melro",
      location: { coordinates: { latitude: "-26.9244749", longitude: "-49.0629788" } },
      ibge: { city: "4202404", state: "42" }
    })).toEqual({
      cep: "89010025",
      state: "SC",
      city: "Blumenau",
      neighborhood: "Centro",
      street: "Rua Doutor Luiz de Freitas Melro",
      latitude: "-26.9244749",
      longitude: "-49.0629788",
      ibgeCity: "4202404",
      ibgeState: "42"
    });
  });

  it("consulta municípios por UF e usa cache", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [{ nome: "Campinas", codigo_ibge: "3509502" }]
    });

    await expect(fetchMunicipiosByUf("SP", { fetchImpl })).resolves.toEqual([
      { nome: "Campinas", codigo_ibge: "3509502" }
    ]);
    await expect(fetchMunicipiosByUf("SP", { fetchImpl })).resolves.toEqual([
      { nome: "Campinas", codigo_ibge: "3509502" }
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("repete uma vez uma falha de rede e depois usa erro da API", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("rede indisponível"));

    await expect(fetchAddressByCep("01310930", { fetchImpl, timeoutMs: 50 }))
      .rejects.toMatchObject({ code: "NETWORK_ERROR" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("consulta CEP e reporta CEP não encontrado", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ name: "NotFoundError", message: "CEP NAO ENCONTRADO", type: "service_error" })
    });

    await expect(fetchAddressByCep("99999999", { fetchImpl })).rejects.toMatchObject({
      code: "CEP_NOT_FOUND"
    });
  });

  it("aceita resposta 400 como CEP inválido", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ message: "CEP deve conter exatamente 8 dígitos" })
    });

    await expect(fetchAddressByCep("12345678", { fetchImpl })).rejects.toMatchObject({
      code: "INVALID_CEP"
    });
  });

  it("rejeita JSON externo inválido", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ unexpected: true })
    });

    await expect(fetchAddressByCep("01310930", { fetchImpl })).rejects.toMatchObject({
      code: "INVALID_RESPONSE"
    });
  });
});

describe("address API - controle de volume", () => {
  it("não repete na hora uma resposta 429", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 429, json: async () => ({}) });
    await expect(fetchAddressByCep("01001000", { fetchImpl })).rejects.toMatchObject({ status: 429 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("expõe o cache em memória sem chamar a API", async () => {
    expect(getCachedAddress("01001-000")).toBeNull();
    expect(getCachedAddress("123")).toBeNull();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ cep: "01001000", state: "SP", city: "São Paulo", street: "Praça da Sé", neighborhood: "Sé" })
    });
    await fetchAddressByCep("01001000", { fetchImpl });
    expect(getCachedAddress("01001-000")).toMatchObject({ cep: "01001000", street: "Praça da Sé" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
