// Busca no resultado de Gerar dados: compara o texto digitado com o nome exibido de cada
// campo, ignorando maiúsculas, acentos e espaços repetidos. Lógica pura, sem DOM.

const COMBINING_MARKS = /[\u0300-\u036f]/g;

// Outros nomes pelos quais um campo também é encontrado. "Rua" se chamava "Endereço" e
// quem procura o endereço espera achar o logradouro.
const SEARCH_SYNONYMS = {
  Rua: ["Endereço", "Logradouro"]
};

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
 * Diz se o nome do campo (ou um sinônimo dele) contém o texto buscado em qualquer posição.
 * Busca vazia aceita tudo. A comparação é por trecho literal (`includes`), sem expressão
 * regular.
 */
export function matchesResultSearch(label, query) {
  const needle = normalizeSearchText(query);
  if (!needle) return true;
  const synonyms = Object.prototype.hasOwnProperty.call(SEARCH_SYNONYMS, label) ? SEARCH_SYNONYMS[label] : [];
  return [label, ...synonyms].some((name) => normalizeSearchText(name).includes(needle));
}
