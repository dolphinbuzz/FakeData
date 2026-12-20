import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BATCH_DISTINCT_CEP_LIMIT,
  createRealAddressService,
  mergeAddress,
  OFFLINE_BACKOFF_MS,
  SERVICE_BACKOFF_MS
} from "../src/scripts/domain/real-address-service.js";
import { clearAddressApiCache } from "../src/scripts/domain/address-api.js";
import { REAL_CEPS } from "../src/scripts/data/real-ceps.js";

afterEach(() => {
  clearAddressApiCache();
});

function localEntry(cep) {
  return REAL_CEPS.find((entry) => entry.cep === cep);
}

// Resposta da API para o CEP pedido, com a rua "atualizada" para provar que veio da rede.
function apiResponse(url, overrides = {}) {
  const cep = String(url).split("/").pop();
  const entry = localEntry(cep);
  return {
    ok: true,
    status: 200,
    json: async () => ({
      cep,
      state: entry.state,
      city: entry.city,
      neighborhood: entry.neighborhood || null,
      street: `${entry.street || "Rua"} (API)`,
      location: { type: "Point", coordinates: { latitude: "-10.5", longitude: "-50.5" } },
      ...overrides
    })
  };
}

function errorResponse(status) {
  return { ok: false, status, json: async () => ({ message: `erro ${status}` }) };
}

// Relógio controlado: o `sleep` simulado só avança o tempo.
function createClock(start = 1_000_000) {
  let current = start;
  return {
    now: () => current,
    sleep: vi.fn(async (ms) => { current += ms; }),
    advance: (ms) => { current += ms; }
  };
}

function createService(fetchImpl, clock = createClock(), extra = {}) {
  return createRealAddressService({ getFetch: () => fetchImpl, now: clock.now, sleep: clock.sleep, ...extra });
}

describe("serviço de endereços reais", () => {
  it("consulta /cep/v2 do CEP sorteado e usa os dados atualizados", async () => {
    const fetchImpl = vi.fn((url) => Promise.resolve(apiResponse(url)));
    const service = createService(fetchImpl);

    const [address] = await service.resolveAddresses({ uf: "SP", city: "Santos", count: 1 });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe("https://brasilapi.com.br/api/cep/v2/11010010");
    expect(address).toEqual({
      cep: "11010010", state: "SP", city: "Santos", neighborhood: "Centro",
      street: "Rua Cidade de Toledo (API)", latitude: "-10.5", longitude: "-50.5", source: "api"
    });
  });

  it("mantém rua, bairro e coordenadas da lista quando a API os devolve nulos", async () => {
    const fetchImpl = vi.fn((url) => Promise.resolve(apiResponse(url, {
      street: null, neighborhood: null, location: { type: "Point", coordinates: {} }
    })));
    const service = createService(fetchImpl);

    const [address] = await service.resolveAddresses({ city: "Rio Branco", count: 1 });
    const local = localEntry("69900100");

    expect(address).toMatchObject({
      street: local.street, neighborhood: local.neighborhood,
      latitude: local.latitude, longitude: local.longitude, source: "api"
    });
  });

  it("CEP geral de cidade pequena: rua e bairro continuam vazios", () => {
    const local = localEntry("69980000");
    expect(mergeAddress(local, { ...local, street: "", neighborhood: "" })).toMatchObject({ street: "", neighborhood: "" });
    // Resposta de outra UF é descartada.
    expect(mergeAddress(local, { ...local, state: "SP" })).toEqual({ ...local, source: "local" });
  });

  it("404 usa os dados da lista sem bloquear as próximas consultas", async () => {
    const clock = createClock();
    const fetchImpl = vi.fn(() => Promise.resolve(errorResponse(404)));
    const service = createService(fetchImpl, clock);

    const [address] = await service.resolveAddresses({ city: "Santos", count: 1 });

    expect(address).toEqual({ ...localEntry("11010010"), source: "local" });
    expect(service.canUseNetwork()).toBe(true);
  });

  it.each([429, 500, 503])("%i: para de chamar por um tempo e usa a lista local", async (status) => {
    const clock = createClock();
    const fetchImpl = vi.fn(() => Promise.resolve(errorResponse(status)));
    const service = createService(fetchImpl, clock);

    const addresses = await service.resolveAddresses({ uf: "SP", count: 5 });

    // Uma chamada só (sem repetir na hora): as demais do lote já usam a lista.
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(addresses).toHaveLength(5);
    expect(addresses.every((address) => address.source === "local")).toBe(true);
    expect(service.canUseNetwork()).toBe(false);

    await service.resolveAddresses({ uf: "RJ", count: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    clock.advance(SERVICE_BACKOFF_MS);
    expect(service.canUseNetwork()).toBe(true);
  });

  it("timeout: usa a lista local e pausa as consultas", async () => {
    const clock = createClock();
    const fetchImpl = vi.fn(() => new Promise(() => {}));
    const service = createService(fetchImpl, clock, { timeoutMs: 10 });

    const [address] = await service.resolveAddresses({ city: "Santos", count: 1 });

    expect(address.source).toBe("local");
    expect(address.street).toBe("Rua Cidade de Toledo");
    expect(service.canUseNetwork()).toBe(false);
    clock.advance(OFFLINE_BACKOFF_MS);
    expect(service.canUseNetwork()).toBe(true);
  });

  it("sem rede: usa a lista local", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const service = createService(fetchImpl);

    const [address] = await service.resolveAddresses({ city: "Santos", count: 1 });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(address).toEqual({ ...localEntry("11010010"), source: "local" });
    expect(service.canUseNetwork()).toBe(false);
  });

  it("erro inesperado também cai na lista local", async () => {
    const fetchImpl = vi.fn(() => Promise.resolve({ ok: true, status: 200, json: async () => ({ cep: "x" }) }));
    const service = createService(fetchImpl);
    const [address] = await service.resolveAddresses({ city: "Santos", count: 1 });
    expect(address.source).toBe("local");
  });

  it("sem fetch no ambiente: nunca chama e usa a lista", async () => {
    const service = createRealAddressService({ getFetch: () => undefined });
    expect(service.canUseNetwork()).toBe(false);
    const [address] = await service.resolveAddresses({ city: "Santos", count: 1 });
    expect(address.source).toBe("local");
  });

  it("lote de 100 registros: no máximo 5 CEPs distintos e 5 chamadas, espaçadas", async () => {
    const clock = createClock();
    const fetchImpl = vi.fn((url) => Promise.resolve(apiResponse(url)));
    const service = createService(fetchImpl, clock);

    const addresses = await service.resolveAddresses({ uf: "ALL", count: 100 });

    expect(BATCH_DISTINCT_CEP_LIMIT).toBe(5);
    expect(addresses).toHaveLength(5);
    expect(new Set(addresses.map((address) => address.cep)).size).toBe(5);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
    // Intervalo mínimo de 1 s entre as chamadas (4 esperas entre 5 chamadas).
    expect(clock.sleep).toHaveBeenCalledTimes(4);
    clock.sleep.mock.calls.forEach(([ms]) => expect(ms).toBe(1000));
    expect(service.getStats().calls).toBe(5);
  });

  it("CEP já consultado vem do cache em memória, sem nova chamada", async () => {
    const fetchImpl = vi.fn((url) => Promise.resolve(apiResponse(url)));
    const service = createService(fetchImpl);

    await service.resolveAddresses({ city: "Santos", count: 1 });
    const [again] = await service.resolveAddresses({ city: "Santos", count: 1 });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(again.street).toBe("Rua Cidade de Toledo (API)");
  });

  it("cidade fora da lista: nenhuma chamada e nenhum endereço", async () => {
    const fetchImpl = vi.fn();
    const service = createService(fetchImpl);
    await expect(service.resolveAddresses({ uf: "SP", city: "Sorocaba", count: 3 })).resolves.toEqual([]);
    await expect(service.resolveAddresses()).resolves.toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("não chama se outra geração recebeu 429 enquanto esperava a vez", async () => {
    let now = 1_000_000;
    let releaseSleep;
    let answerFirst;
    const fetchImpl = vi.fn(() => new Promise((resolve) => { answerFirst = resolve; }));
    const service = createRealAddressService({
      getFetch: () => fetchImpl,
      now: () => now,
      sleep: () => new Promise((resolve) => { releaseSleep = resolve; })
    });

    const first = service.resolveAddresses({ city: "Santos", count: 1 });
    await Promise.resolve();
    const second = service.resolveAddresses({ city: "Ribeirão Preto", count: 1 });
    await Promise.resolve();
    answerFirst(errorResponse(429));
    await first;
    now += 1000;
    releaseSleep();

    await expect(second).resolves.toEqual([{ ...localEntry("14010010"), source: "local" }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
