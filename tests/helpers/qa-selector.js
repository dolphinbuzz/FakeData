import { QA_SELECTOR_PATTERN } from "../../src/scripts/domain/qa-selector.js";

// Elementos com que o usuário interage: todos precisam de `qa-selector` (ADR 017).
// `option` nativo fica de fora: o teste escolhe pelo valor do `select`.
export const INTERACTIVE_SELECTOR = [
  "input", "select", "textarea", "button", "a[href]", "summary",
  "[role='button']", "[role='tab']", "[role='menuitem']", "[role='switch']",
  "[role='checkbox']", "[role='radio']", "[role='option']", "[role='combobox']"
].join(", ");

// Contêineres úteis para asserção: abas, painéis, menus, modais, listas e mensagens.
export const CONTAINER_SELECTOR = [
  "[role='tablist']", "[role='tabpanel']", "[role='menu']", "[role='dialog']", "[role='listbox']",
  "[role='status']", "[role='alert']", "[aria-live]",
  "[data-modal-close]", "[data-vehicle-modal-close]", "[data-shortcuts-modal-close]",
  "#mapping-modal", "#vehicle-catalog-modal", "#shortcuts-modal",
  "#page-fields", "#page-fields-status", "#empty-state", "#fill-options-panel",
  "#result-title", "#result-fields", "#selector-editor-list", "#vehicle-catalog-list", "#shortcuts-list"
].join(", ");

export const QA_TARGET_SELECTOR = `${INTERACTIVE_SELECTOR}, ${CONTAINER_SELECTOR}`;

export function describeElement(element) {
  const id = element.id ? `#${element.id}` : "";
  const classes = element.classList.length ? `.${[...element.classList].join(".")}` : "";
  return `<${element.tagName.toLowerCase()}${id}${classes}>`;
}

// Elementos-alvo sem o atributo (devolve descrições legíveis para a mensagem do teste).
export function findMissingQaSelectors(root, selector = QA_TARGET_SELECTOR) {
  return [...root.querySelectorAll(selector)]
    .filter((element) => !element.hasAttribute("qa-selector"))
    .map(describeElement);
}

export function qaValues(root) {
  return [...root.querySelectorAll("[qa-selector]")].map((element) => element.getAttribute("qa-selector"));
}

export function findInvalidQaValues(root) {
  return qaValues(root).filter((value) => !QA_SELECTOR_PATTERN.test(value));
}

export function findDuplicates(values) {
  const seen = new Set();
  return [...new Set(values.filter((value) => (seen.has(value) ? true : (seen.add(value), false))))];
}

export function qa(value, root = document) {
  return root.querySelector(`[qa-selector="${value}"]`);
}

export function qaAll(value, root = document) {
  return [...root.querySelectorAll(`[qa-selector="${value}"]`)];
}
