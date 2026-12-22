// Menu pesquisável de tipo de dado de cada campo mapeado (combobox acessível).
//
// Opera sobre o markup de `.page-field-type-control` renderizado pelo painel de
// campos: botão `.page-field-type`, menu `.page-field-type-menu` com busca
// `.page-field-type-search` e opções `.page-field-type-option`.
import { filterMappingTypes, MAPPING_TYPES } from "../data/mapping-types.js";
import { escapeHtml } from "../domain/html-utils.js";
import { qaSelectorAttr } from "../domain/qa-selector.js";

export function getTypeOptionsMarkup(field, query = "") {
  return filterMappingTypes(query).map(([value, label]) =>
    `<button type="button" class="page-field-type-option"${qaSelectorAttr("fields-item-option-type", value)} role="option" aria-selected="${field.dataType === value}" value="${escapeHtml(value)}">${escapeHtml(label)}</button>`
  ).join("");
}

/**
 * @param {{ container: Element | null }} options container que agrupa todos os menus
 */
// onSelect(field): chamado depois que o tipo do campo muda (clique ou teclado).
export function createTypeMenu({ container, onSelect = () => {} }) {
  function render(control, field, query = "") {
    const options = control.querySelector(".page-field-type-options");
    const noResults = control.querySelector(".page-field-type-no-results");
    const matches = filterMappingTypes(query);
    if (options) options.innerHTML = getTypeOptionsMarkup(field, query);
    if (noResults) noResults.hidden = matches.length > 0;
  }

  function close(control, returnFocus = false) {
    const trigger = control && control.querySelector(".page-field-type");
    const menu = control && control.querySelector(".page-field-type-menu");
    if (!trigger || !menu) return;
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (returnFocus) trigger.focus();
  }

  function closeOthers(exceptControl = null) {
    if (!container) return;
    container.querySelectorAll(".page-field-type-control").forEach((control) => {
      if (control !== exceptControl) close(control);
    });
  }

  function toggle(control, field) {
    const trigger = control.querySelector(".page-field-type");
    const menu = control.querySelector(".page-field-type-menu");
    const search = control.querySelector(".page-field-type-search");
    if (!trigger || !menu || !search) return;
    if (!menu.hidden) {
      close(control, true);
      return;
    }

    closeOthers(control);
    search.value = "";
    render(control, field);
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    search.focus();
  }

  function select(option, field) {
    const control = option.closest(".page-field-type-control");
    const trigger = control && control.querySelector(".page-field-type");
    const value = option.value;
    const selectedType = MAPPING_TYPES.find(([type]) => type === value);
    if (!trigger || !selectedType) return;

    field.dataType = value;
    trigger.value = value;
    trigger.querySelector(".page-field-type-value").textContent = selectedType[1];
    close(control, true);
    onSelect(field);
  }

  function moveFocus(control, currentOption, direction) {
    const options = [...control.querySelectorAll(".page-field-type-option")];
    if (!options.length) return;
    const currentIndex = options.indexOf(currentOption);
    const nextIndex = currentIndex < 0
      ? direction > 0 ? 0 : options.length - 1
      : (currentIndex + direction + options.length) % options.length;
    options[nextIndex].focus();
  }

  /**
   * Trata o teclado dentro do controle de tipo.
   * @returns {boolean} true quando o alvo pertence ao menu (evento consumido aqui)
   */
  function handleKeydown(event, control, field) {
    const { target, key } = event;
    if (target.matches(".page-field-type")) {
      if (key === "ArrowDown") {
        event.preventDefault();
        toggle(control, field);
      }
      return true;
    }
    if (target.matches(".page-field-type-search")) {
      if (key === "Escape") {
        event.preventDefault();
        close(control, true);
      } else if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        moveFocus(control, null, key === "ArrowDown" ? 1 : -1);
      } else if (key === "Enter") {
        const options = control.querySelectorAll(".page-field-type-option");
        if (options.length === 1) {
          event.preventDefault();
          select(options[0], field);
        } else if (options.length > 1) {
          event.preventDefault();
          options[0].focus();
        }
      }
      return true;
    }
    if (target.matches(".page-field-type-option")) {
      if (key === "Escape") {
        event.preventDefault();
        close(control, true);
      } else if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        moveFocus(control, target, key === "ArrowDown" ? 1 : -1);
      } else if (key === "Home" || key === "End") {
        event.preventDefault();
        const options = control.querySelectorAll(".page-field-type-option");
        options[key === "Home" ? 0 : options.length - 1]?.focus();
      }
      return true;
    }
    return false;
  }

  function handleOutsideClick(event) {
    if (!event.target.closest(".page-field-type-control")) closeOthers();
  }

  function handleFocusOut(event) {
    const control = event.target.closest(".page-field-type-control");
    if (control && !control.contains(event.relatedTarget)) close(control);
  }

  return { render, close, toggle, select, handleKeydown, handleOutsideClick, handleFocusOut };
}
