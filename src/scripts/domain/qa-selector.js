// Atributo `qa-selector` para a automação de testes da própria extensão (ADR 017).
// Só os testes leem esse atributo: nem o CSS nem a lógica da aplicação dependem dele.
import { escapeHtml } from "./html-utils.js";

// kebab-case em inglês, com ao menos três partes: <area>-<elemento>-<ação/nome>.
export const QA_SELECTOR_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+){2,}$/;

/**
 * Normaliza um identificador vindo de dados (chave do resultado, marca, tipo de mapeamento)
 * para um trecho seguro de `qa-selector`: ASCII minúsculo, dígitos e hífen. Tudo o que não
 * for letra ou dígito vira hífen, então o valor nunca quebra HTML nem seletor CSS.
 */
export function toQaSlug(value) {
  if (value == null) return "";
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Valor de `qa-selector` para um item repetido: a base do tipo de item mais as chaves estáveis
 * normalizadas. Sem chave aproveitável, devolve só a base.
 */
export function qaSelector(base, ...keys) {
  const suffix = keys.map(toQaSlug).filter(Boolean).join("-");
  return suffix ? `${base}-${suffix}` : base;
}

// Atributo pronto para HTML montado em string (com espaço na frente e valor escapado).
export function qaSelectorAttr(base, ...keys) {
  return ` qa-selector="${escapeHtml(qaSelector(base, ...keys))}"`;
}
