// Sorteio de endereços reais a partir da lista local de CEPs (data/real-ceps.js).
//
// Lógica pura e síncrona: usa `random()` de random-source.js, então com `withSeed` o
// sorteio é determinístico e nunca depende da rede. A consulta à BrasilAPI fica em
// real-address-service.js, que só atualiza os dados de um CEP já sorteado daqui.
import { REAL_CEPS } from "../data/real-ceps.js";
import { random } from "./random-source.js";

function normalizeText(value) {
  return String(value == null ? "" : value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

// Cópia defensiva: quem recebe o endereço pode alterá-lo sem mexer na lista.
export function copyAddress(entry) {
  return entry ? { ...entry } : null;
}

// CEPs candidatos para a UF e a cidade pedidas.
// - cidade informada e presente na lista: só os CEPs dela (a UF vem da própria cidade);
// - cidade informada e ausente da lista: nenhum (não há como inventar um CEP real);
// - sem cidade: os CEPs da UF (das `cities` dela, se informadas), ou todos quando a UF é
//   "ALL" ou vazia.
export function findRealCeps({ uf = "", city = "", cities = [] } = {}, list = REAL_CEPS) {
  const normalizedCity = normalizeText(city);
  const normalizedUf = String(uf || "").trim().toUpperCase();
  if (normalizedCity) {
    const byCity = list.filter((entry) => normalizeText(entry.city) === normalizedCity);
    const sameUf = byCity.filter((entry) => entry.state === normalizedUf);
    return sameUf.length ? sameUf : byCity;
  }
  if (!normalizedUf || normalizedUf === "ALL") return [...list];
  const byUf = list.filter((entry) => entry.state === normalizedUf);
  // `cities`: cidades aceitas da UF (as de data/estados.js); sem CEP delas, vale a UF toda.
  const allowed = new Set((Array.isArray(cities) ? cities : []).map(normalizeText));
  const byAllowedCity = byUf.filter((entry) => allowed.has(normalizeText(entry.city)));
  return byAllowedCity.length ? byAllowedCity : byUf;
}

export function pickRealAddress(filter = {}, list = REAL_CEPS) {
  const candidates = findRealCeps(filter, list);
  if (!candidates.length) return null;
  return copyAddress(candidates[Math.floor(random() * candidates.length)]);
}

// Até `count` CEPs distintos dos candidatos, sem repetir.
export function pickDistinctRealAddresses(filter = {}, count = 1, list = REAL_CEPS) {
  const available = findRealCeps(filter, list);
  const selected = [];
  while (selected.length < count && available.length) {
    const index = Math.floor(random() * available.length);
    selected.push(copyAddress(available.splice(index, 1)[0]));
  }
  return selected;
}
