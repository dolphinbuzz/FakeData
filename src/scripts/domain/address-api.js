export const ADDRESS_API_BASE_URL = "https://brasilapi.com.br/api";

const municipiosCache = new Map();
const cepCache = new Map();

export class AddressApiError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.name = "AddressApiError";
    this.code = code;
    this.status = status;
  }
}

export function normalizeCep(value) {
  const cep = String(value == null ? "" : value).replace(/\D/g, "");
  if (!/^\d{8}$/.test(cep)) {
    throw new AddressApiError("INVALID_CEP", "Informe um CEP válido com 8 dígitos.", 400);
  }
  return cep;
}

export function normalizeUf(value) {
  const uf = String(value == null ? "" : value).trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(uf)) {
    throw new AddressApiError("INVALID_UF", "Informe uma UF válida com duas letras.", 400);
  }
  return uf;
}

export function normalizeMunicipiosResponse(value) {
  if (!Array.isArray(value)) {
    throw new AddressApiError("INVALID_RESPONSE", "Resposta inválida da consulta de municípios.");
  }
  return value
    .filter((item) => item && typeof item.nome === "string" && item.nome.trim())
    .map((item) => ({
      nome: item.nome.trim(),
      codigo_ibge: typeof item.codigo_ibge === "string" ? item.codigo_ibge : ""
    }));
}

export function normalizeAddressResponse(value) {
  if (!value || typeof value !== "object") {
    throw new AddressApiError("INVALID_RESPONSE", "Resposta inválida da consulta de CEP.");
  }
  if (typeof value.cep !== "string" || typeof value.state !== "string" || typeof value.city !== "string") {
    throw new AddressApiError("INVALID_RESPONSE", "Resposta inválida da consulta de CEP.");
  }
  const normalizedCep = normalizeCep(value.cep);
  const normalizedUf = normalizeUf(value.state);
  const coordinates = value.location && value.location.coordinates;
  const ibge = value.ibge && typeof value.ibge === "object" ? value.ibge : {};
  return {
    cep: normalizedCep,
    state: normalizedUf,
    city: value.city.trim(),
    neighborhood: typeof value.neighborhood === "string" ? value.neighborhood.trim() : "",
    street: typeof value.street === "string" ? value.street.trim() : "",
    latitude: coordinates && typeof coordinates.latitude === "string" ? coordinates.latitude : "",
    longitude: coordinates && typeof coordinates.longitude === "string" ? coordinates.longitude : "",
    ibgeCity: typeof ibge.city === "string" ? ibge.city : "",
    ibgeState: typeof ibge.state === "string" ? ibge.state : ""
  };
}

async function fetchWithTimeout(fetchImpl, url, timeoutMs) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  let timer;
  const request = fetchImpl(url, {
    method: "GET",
    ...(controller ? { signal: controller.signal } : {})
  });
  if (!controller) return request;

  try {
    return await Promise.race([
      request,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new AddressApiError("TIMEOUT", "Tempo limite ao consultar a API."));
        }, timeoutMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonWithRetry(url, { fetchImpl, timeoutMs, retries }) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetchWithTimeout(fetchImpl, url, timeoutMs);
      if (response.ok) return await response.json();
      let body = null;
      try {
        body = await response.json();
      } catch (_error) {
        body = null;
      }
      if (response.status === 400) {
        throw new AddressApiError("INVALID_CEP", body?.message || "Dados de endereço inválidos.", 400);
      }
      if (response.status === 404) {
        throw new AddressApiError("CEP_NOT_FOUND", body?.message || "CEP não encontrado.", 404);
      }
      throw new AddressApiError("SERVICE_ERROR", body?.message || "Serviço de endereço indisponível.", response.status);
    } catch (error) {
      lastError = error;
      if (error instanceof AddressApiError && ["INVALID_CEP", "CEP_NOT_FOUND", "INVALID_RESPONSE"].includes(error.code)) {
        throw error;
      }
      // 429: a API pediu para diminuir o ritmo; repetir na hora só piora.
      if (error instanceof AddressApiError && error.status === 429) break;
    }
  }
  if (lastError instanceof AddressApiError) {
    if (lastError.code === "TIMEOUT") throw lastError;
    throw new AddressApiError("NETWORK_ERROR", "Não foi possível consultar a API de endereço.", lastError.status || 0);
  }
  throw new AddressApiError("NETWORK_ERROR", "Não foi possível consultar a API de endereço.");
}

export async function fetchMunicipiosByUf(uf, options = {}) {
  const normalizedUf = normalizeUf(uf);
  if (municipiosCache.has(normalizedUf)) return municipiosCache.get(normalizedUf).map((item) => ({ ...item }));

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new AddressApiError("NETWORK_ERROR", "API de endereço indisponível neste ambiente.");
  }
  const timeoutMs = options.timeoutMs || 5000;
  const retries = options.retries == null ? 1 : options.retries;
  const value = await fetchJsonWithRetry(
    `${ADDRESS_API_BASE_URL}/ibge/municipios/v1/${encodeURIComponent(normalizedUf)}`,
    { fetchImpl, timeoutMs, retries }
  );
  const municipios = normalizeMunicipiosResponse(value);
  municipiosCache.set(normalizedUf, municipios);
  return municipios.map((item) => ({ ...item }));
}

export async function fetchAddressByCep(cep, options = {}) {
  const normalizedCep = normalizeCep(cep);
  if (cepCache.has(normalizedCep)) return { ...cepCache.get(normalizedCep) };

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new AddressApiError("NETWORK_ERROR", "API de endereço indisponível neste ambiente.");
  }
  const timeoutMs = options.timeoutMs || 5000;
  const retries = options.retries == null ? 1 : options.retries;
  const value = await fetchJsonWithRetry(
    `${ADDRESS_API_BASE_URL}/cep/v2/${encodeURIComponent(normalizedCep)}`,
    { fetchImpl, timeoutMs, retries }
  );
  let address;
  try {
    address = normalizeAddressResponse(value);
  } catch (error) {
    if (error instanceof AddressApiError) throw error;
    throw new AddressApiError("INVALID_RESPONSE", "Resposta inválida da consulta de CEP.");
  }
  cepCache.set(normalizedCep, address);
  return { ...address };
}

// Endereço já consultado nesta sessão (cache só em memória), sem chamar a API.
export function getCachedAddress(cep) {
  let normalizedCep;
  try {
    normalizedCep = normalizeCep(cep);
  } catch (_error) {
    return null;
  }
  return cepCache.has(normalizedCep) ? { ...cepCache.get(normalizedCep) } : null;
}

export function clearAddressApiCache() {
  municipiosCache.clear();
  cepCache.clear();
}
