// Busca no resultado de Gerar dados: compara o texto digitado com o nome exibido de cada
// campo, ignorando maiúsculas, acentos e espaços repetidos. Lógica pura, sem DOM.

const COMBINING_MARKS = /[\u0300-\u036f]/g;

/** Deixa o texto comparável: sem acentos, em minúsculas e com espaços simples. */
export function normalizeSearchText(text) {
  if (text === undefined || text === null) return "";
  return String(text)
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** A busca só filtra quando tem algum caractere visível. */
export function isSearchActive(query) {
  return normalizeSearchText(query) !== "";
}

/**
 * Diz se o nome do campo contém o texto buscado em qualquer posição. Busca vazia aceita
 * tudo. A comparação é por trecho literal (`includes`), sem expressão regular.
 */
export function matchesResultSearch(label, query) {
  const needle = normalizeSearchText(query);
  if (!needle) return true;
  return normalizeSearchText(label).includes(needle);
}
