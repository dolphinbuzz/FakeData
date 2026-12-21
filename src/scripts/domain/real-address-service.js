// Endereços reais para Gerar dados e para o preenchimento dos campos mapeados.
//
// Fluxo (ADR-0xx em docs/11-registro-decisoes.md):
// 1. sorteia CEPs da lista local (data/real-ceps.js) para a UF/cidade escolhida;
// 2. consulta cada CEP sorteado em /cep/v2 da BrasilAPI para ter dados atualizados;
// 3. se a consulta falhar (404, 429, 5xx, timeout, sem rede), usa os dados da lista.
//
// Controle de volume, porque a BrasilAPI pede uso de "uma pessoa real consultando":
// - no máximo BATCH_DISTINCT_CEP_LIMIT CEPs distintos por geração, mesmo num lote de 100
//   registros (os demais registros reutilizam esses endereços com outro número);
// - intervalo mínimo de MIN_INTERVAL_MS entre duas chamadas;
// - 429 ou 5xx: para de chamar por SERVICE_BACKOFF_MS e usa só a lista local;
// - timeout ou sem rede: para de chamar por OFFLINE_BACKOFF_MS;
// - cache só em memória (o de address-api.js): CEP já consultado não gera nova chamada.
// Nada de chamadas em laço até acertar: só são consultados CEPs que já existem na lista.
import { AddressApiError, fetchAddressByCep, getCachedAddress } from "./address-api.js";
import { pickDistinctRealAddresses } from "./real-address.js";

export const BATCH_DISTINCT_CEP_LIMIT = 5;
export const MIN_INTERVAL_MS = 1000;
export const SERVICE_BACKOFF_MS = 5 * 60 * 1000;
export const OFFLINE_BACKOFF_MS = 30 * 1000;
export const REQUEST_TIMEOUT_MS = 5000;

// Junta o retorno da API com o registro local: o que a API não trouxer (rua, bairro ou
// coordenadas nulas) continua com o valor conferido ao montar a lista.
export function mergeAddress(local, remote) {
  if (!remote || remote.state !== local.state) return { ...local, source: "local" };
  return {
    cep: local.cep,
    state: local.state,
    city: remote.city || local.city,
    neighborhood: remote.neighborhood || local.neighborhood,
    street: remote.street || local.street,
    latitude: remote.latitude && remote.longitude ? remote.latitude : local.latitude,
    longitude: remote.latitude && remote.longitude ? remote.longitude : local.longitude,
    source: "api"
  };
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createRealAddressService({
  getFetch = () => globalThis.fetch,
  now = () => Date.now(),
  sleep = defaultSleep,
  minIntervalMs = MIN_INTERVAL_MS,
  serviceBackoffMs = SERVICE_BACKOFF_MS,
  offlineBackoffMs = OFFLINE_BACKOFF_MS,
  timeoutMs = REQUEST_TIMEOUT_MS
} = {}) {
  let lastCallAt = -Infinity;
  let blockedUntil = -Infinity;
  let calls = 0;

  function canUseNetwork() {
    return typeof getFetch() === "function" && now() >= blockedUntil;
  }

  function block(ms) {
    blockedUntil = Math.max(blockedUntil, now() + ms);
  }

  async function refresh(local) {
    const cached = getCachedAddress(local.cep);
    if (cached) return mergeAddress(local, cached);
    if (!canUseNetwork()) return { ...local, source: "local" };

    const wait = lastCallAt + minIntervalMs - now();
    if (wait > 0) await sleep(wait);
    // Outra geração pode ter recebido 429 enquanto esta esperava a vez.
    if (!canUseNetwork()) return { ...local, source: "local" };

    lastCallAt = now();
    calls += 1;
    try {
      const remote = await fetchAddressByCep(local.cep, { fetchImpl: getFetch(), timeoutMs, retries: 0 });
      return mergeAddress(local, remote);
    } catch (error) {
      if (error instanceof AddressApiError) {
        if (error.status === 429 || error.status >= 500) block(serviceBackoffMs);
        else if (error.code === "TIMEOUT" || error.code === "NETWORK_ERROR") block(offlineBackoffMs);
      } else {
        block(offlineBackoffMs);
      }
      return { ...local, source: "local" };
    }
  }

  // Resolve os endereços de uma geração de `count` registros. Devolve no máximo
  // BATCH_DISTINCT_CEP_LIMIT endereços distintos; quem gera distribui entre os registros.
  // Lista vazia: não há CEP real para o filtro (ex.: cidade fora da lista local).
  async function resolveAddresses({ uf = "", city = "", count = 1 } = {}) {
    const size = Math.max(1, Math.min(BATCH_DISTINCT_CEP_LIMIT, Number(count) || 1));
    const locals = pickDistinctRealAddresses({ uf, city }, size);
    const addresses = [];
    // Em sequência, para respeitar o intervalo mínimo entre chamadas.
    for (const local of locals) addresses.push(await refresh(local));
    return addresses;
  }

  return {
    resolveAddresses,
    canUseNetwork,
    getStats: () => ({ calls, blockedUntil, lastCallAt })
  };
}

export const realAddressService = createRealAddressService();
