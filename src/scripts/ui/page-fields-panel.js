// Painel de campos da página: escaneamento, renderização, ações por campo,
// marcação, preenchimento e limpeza. Extraído do `app.js` na Fase 2.
import { MAPPING_TYPES } from "../data/mapping-types.js";
import { createTypeMenu, getTypeOptionsMarkup } from "./type-menu.js";
import { createProfilesTransfer } from "./profiles-transfer.js";
import { ACTIONS } from "../messages.js";
import { escapeHtml } from "../domain/html-utils.js";
import { mergeScannedFields } from "../domain/field-merge.js";
import { normalizePageUrl, getBaseUrl } from "../domain/url-utils.js";
import { profileMatchesPage } from "../domain/auto-map.js";
import { isSelectorOnlyField } from "../domain/field-value.js";
import { findConfirmationSource } from "../domain/confirmation-fields.js";

// Ícones das etiquetas: o estado nunca é dito só pela cor (marca-texto e triângulo de alerta).
const MARK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5-8 8H6v-5z"></path><path d="M4 21h9"></path></svg>';
const REPEAT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3l3 3-3 3"></path><path d="M4 11V9a3 3 0 0 1 3-3h13"></path><path d="M7 21l-3-3 3-3"></path><path d="M20 13v2a3 3 0 0 1-3 3H4"></path></svg>';
const WARNING_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 2.5 20h19z"></path><path d="M12 10v4M12 17v.5"></path></svg>';

/**
 * Cria o painel de campos e registra seus listeners.
 *
 * O módulo não conhece o bootstrap da extensão: recebe o store, as referências
 * de DOM já resolvidas e callbacks de orquestração (mensageria, perfis e
 * geração de valores). Retorna apenas a API usada pelo `app.js`.
 */
export function initPageFieldsPanel({
  state,
  refs,
  sendToPage,
  getSelectedTab,
  readProfiles,
  updateSavedProfiles,
  writeProfiles,
  getCurrentProfile,
  openMappingModal,
  persistPageMapping,
  persistSameValueByType = (_enabled, callback) => callback(null),
  persistFloatingControls,
  copyMappingJson,
  generateFieldFill,
  generateAllFieldFills
}) {
  const {
    pageFieldsElement,
    pageFieldsStatus,
    pageFieldsCount,
    emptyStateElement,
    emptyStateTitle,
    emptyStateSubtitle,
    scanFieldsButton,
    emptyStateScanButton,
    addSelectorButton,
    markAllButton,
    saveMappingsButton,
    fillAllButton,
    clearAllButton,
    floatingControlsToggle,
    sameValueToggle,
    remapAllButton,
    monitoredTabSelect,
    copyAuditButton,
    fillDelay,
    undoFillButton,
    exportProfilesButton,
    importProfilesButton,
    importProfilesInput
  } = refs;

  // Trocar o tipo muda quais campos são confirmação de quais (etiqueta "Repete").
  const typeMenu = createTypeMenu({ container: pageFieldsElement, onSelect: () => refreshRepeatChips() });
  // Número do último "Preencher todos"; "Limpar" também avança para invalidar respostas atrasadas.
  let fillAllRequest = 0;
  const { exportProfilesFile, importProfilesFile } = createProfilesTransfer({
    state,
    readProfiles,
    updateSavedProfiles,
    writeProfiles,
    setStatus
  });

  function setStatus(message) {
    if (pageFieldsStatus) pageFieldsStatus.textContent = message;
  }

  function renderEmptyState() {
    if (!emptyStateElement || !emptyStateTitle || !emptyStateSubtitle) return;

    const hasFields = state.pageFields.length > 0;
    const hasPageUrl = Boolean(state.activePageUrl);

    // O bloco só existe para orientar quando não há campos mapeados.
    emptyStateElement.hidden = hasFields;

    if (hasPageUrl) {
      emptyStateTitle.textContent = "Nenhum campo encontrado nesta página";
      emptyStateSubtitle.textContent = "A página carregada não possui campos de formulário detectáveis. Tente recarregar a página ou verificar se o formulário está visível.";
      return;
    }

    emptyStateTitle.textContent = "Nenhuma página acessível";
    emptyStateSubtitle.textContent = "Abra uma página HTTP(S) com um formulário para começar. Páginas internas do navegador (chrome://, edge://) não são suportadas.";
  }

  function clearAllPageFields() {
    if (!state.pageFields.length) {
      setStatus("Nenhum preenchimento para limpar.");
      return;
    }

    // Botões guardam só o seletor: não há o que limpar neles.
    const selectors = state.pageFields.filter((field) => !isSelectorOnlyField(field)).map((field) => field.selector);
    // Um "Preencher todos" ainda em andamento não pode marcar campos depois da limpeza.
    fillAllRequest += 1;
    sendToPage({ action: ACTIONS.CLEAR_PAGE_FIELDS, selectors }, (response, error) => {
      if (error || !response || response.error) {
        setStatus("Não foi possível limpar os campos desta página.");
        return;
      }
      const failed = Array.isArray(response.failed) ? response.failed : [];
      // Inclui seletor vazio: um campo sem seletor falhou e não deve ser zerado em memória.
      const failedSelectors = new Set(
        failed
          .map((item) => (item && typeof item.selector === "string" ? item.selector : null))
          .filter((selector) => selector !== null)
      );
      state.pageFields.forEach((field) => {
        if (failedSelectors.has(field.selector)) return;
        field.value = "";
        field.fixedValue = "";
        setFieldFilled(field, false, null);
        state.markedSelectors.delete(field.selector);
      });
      updateMarkAllButton();
      renderPageFields();
      if (!pageFieldsStatus) return;
      const cleared = typeof response.cleared === "number" ? response.cleared : state.pageFields.length - failed.length;
      if (failed.length) {
        const names = failed.slice(0, 3).map((item) => {
          const selector = item && typeof item.selector === "string" ? item.selector : "";
          const field = state.pageFields.find((candidate) => candidate.selector === selector);
          return (field && field.label) || selector || "campo sem seletor";
        }).join(", ");
        const others = failed.length > 3 ? ` e mais ${failed.length - 3}` : "";
        pageFieldsStatus.textContent = `${cleared} campo(s) limpado(s); ${failed.length} não foi(ram) limpo(s): ${names}${others}.`;
        return;
      }
      pageFieldsStatus.textContent = `${cleared} campo(s) limpado(s).`;
    });
  }

  function remapAllFields() {
    if (!state.pageFields.length) return;
    scanPageFields(true);
  }

  function scanPageFields(remapping = false, preserveCurrent = false) {
    if (!pageFieldsStatus) return;
    pageFieldsStatus.textContent = remapping ? "Remapeando campos automaticamente..." : "Lendo campos da página...";
    getSelectedTab((tab) => {
      state.activeTab = tab;
      state.activePageUrl = normalizePageUrl(tab && tab.url ? tab.url : "");
      state.activeBaseUrl = getBaseUrl(state.activePageUrl);
      if (!state.activeTab || !state.activeTab.id || !/^https?:/i.test(state.activePageUrl)) {
        state.pageFields = [];
        renderPageFields();
        pageFieldsStatus.textContent = "A página ativa não permite acesso a formulários.";
        return;
      }
      sendToPage({ action: ACTIONS.SCAN_FIELDS }, (response, error) => {
        if (error || !response || response.error) {
          state.pageFields = [];
          renderPageFields();
          pageFieldsStatus.textContent = response && response.error
            ? response.error
            : "Não foi possível ler esta página. Recarregue-a e tente novamente.";
          return;
        }
        readProfiles(state.activeBaseUrl, (profiles) => {
          const matchingProfiles = profiles.filter((profile) => profileMatchesPage(profile, tab.url));
          if (!state.selectedProfileId || !matchingProfiles.some((profile) => profile.id === state.selectedProfileId)) {
            state.selectedProfileId = matchingProfiles.length === 1 ? matchingProfiles[0].id : "";
          }
          updateSavedProfiles(profiles);
          const selected = getCurrentProfile(profiles);
          const saved = selected && selected.fields ? selected.fields : [];
          // Sem perfil selecionado a opção fica como o usuário deixou.
          if (selected) state.sameValueByType = selected.sameValueByType !== false;
          state.pageFields = mergeScannedFields({
            scanned: response.fields || [],
            saved,
            previous: preserveCurrent ? state.pageFields : [],
            remapping,
            preserveCurrent
          });
          state.markedSelectors = new Set();
          restoreFilledFields();
          updateMarkAllButton();
          renderPageFields();
          pageFieldsStatus.textContent = state.pageFields.length
            ? `${state.pageFields.length} campo(s) encontrado(s). Selecione o tipo e ajuste o seletor se necessário.`
            : "Nenhum campo editável encontrado nesta página.";
        });
      });
    });
  }

  // A releitura cria os campos de novo: recupera etiqueta e valor dos que já foram preenchidos.
  function restoreFilledFields() {
    const filledOnPage = state.filledFields.get(filledKey());
    state.pageFields.forEach((field) => {
      field.filled = Boolean(filledOnPage && filledOnPage.has(field.selector));
      if (field.filled && !field.fixed) field.value = filledOnPage.get(field.selector);
    });
  }

  function renderPageFields() {
    if (!pageFieldsElement) return;
    pageFieldsElement.innerHTML = state.pageFields.map((field, index) => {
      const options = getTypeOptionsMarkup(field);
      const selectedType = MAPPING_TYPES.find(([value]) => value === field.dataType);
      const typeLabel = selectedType ? selectedType[1] : field.dataType;
      const marked = state.markedSelectors.has(field.selector);
      const hasWarning = field.selector && (field.selectorStatus !== "stable" || field.selectorSuggestion);
      const warningText = field.selectorSuggestion || "Este campo possui um problema no mapeamento.";
      // Mapeamentos antigos podem ter selectorStatus "template" (funcionalidade removida): caem em "Seletor frágil".
      const warningLabel = "Seletor frágil";
      const repeatSource = repeatSourceFor(field);
      return `
        <div class="page-field${marked ? " is-marked" : ""}${field.filled ? " is-filled" : ""}${hasWarning ? " is-fragile" : ""}" data-index="${index}" qa-selector="fields-item-row">
          <div class="page-field-heading">
            <span class="page-field-label" title="${escapeHtml(field.label)}">${escapeHtml(field.label)}</span>
            <input class="page-field-label-editor" qa-selector="fields-item-input-label" type="text" aria-label="Nome do campo mapeado" value="${escapeHtml(field.label)}" hidden>
            <button type="button" class="page-field-edit-label" qa-selector="fields-item-button-edit-label" title="Editar nome do campo" aria-label="Editar nome do campo">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"></path></svg>
            </button>
            <span class="muted page-field-kind">${escapeHtml(field.inputType || field.tagName)}</span>
          </div>
          <div class="page-field-chips">
            <span class="field-chip chip-filled" qa-selector="fields-item-chip-filled" ${field.filled ? "" : "hidden"}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>Preenchido</span>
            <span class="field-chip chip-marked" qa-selector="fields-item-chip-marked" ${marked ? "" : "hidden"}>${MARK_ICON}Marcado na página</span>
            ${hasWarning ? `<span class="field-chip chip-warning field-warning" qa-selector="fields-item-chip-warning" title="${escapeHtml(warningText)}" aria-label="${escapeHtml(`${warningLabel}: ${warningText}`)}">${WARNING_ICON}${warningLabel}</span>` : ""}
            <span class="field-chip chip-repeats" qa-selector="fields-item-chip-repeats" ${repeatSource ? "" : "hidden"}>${REPEAT_ICON}<span class="chip-repeats-text">${repeatSource ? `Repete: ${escapeHtml(repeatSource.label)}` : ""}</span></span>
            ${field.required ? `<span class="field-chip chip-required field-required" qa-selector="fields-item-chip-required" title="Campo obrigatório">obrigatório</span>` : ""}
          </div>
          <div class="page-field-type-control">
            <button type="button" class="page-field-type" qa-selector="fields-item-button-type" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="page-field-type-options-${index}" aria-label="Tipo para ${escapeHtml(field.label)}" value="${escapeHtml(field.dataType)}">
              <span class="page-field-type-value">${escapeHtml(typeLabel)}</span>
              <span class="page-field-type-arrow" aria-hidden="true">▾</span>
            </button>
            <div class="page-field-type-menu" hidden>
              <input class="page-field-type-search" qa-selector="fields-item-input-type-search" type="search" aria-label="Buscar tipo para ${escapeHtml(field.label)}" placeholder="Buscar tipo..." autocomplete="off">
              <div id="page-field-type-options-${index}" class="page-field-type-options" qa-selector="fields-item-list-types" role="listbox" aria-label="Tipos para ${escapeHtml(field.label)}">${options}</div>
              <p class="page-field-type-no-results" qa-selector="fields-item-text-no-types" role="status" hidden>Nenhum tipo corresponde à busca</p>
            </div>
          </div>
          <input class="page-field-selector" qa-selector="fields-item-input-selector" type="text" aria-label="Seletor para ${escapeHtml(field.label)}" value="${escapeHtml(field.selector)}" spellcheck="false">
          <div class="page-field-value-row">
            <input class="page-field-fixed-value" qa-selector="fields-item-input-value" type="text" aria-label="Valor para ${escapeHtml(field.label)}" placeholder="Gerado ao preencher" value="${escapeHtml((field.fixed ? field.fixedValue : field.value) || "")}" ${field.fixed ? "" : "disabled"}>
            <div class="page-field-value-controls">
              <label class="page-field-fixed" title="Usar sempre este valor em vez de gerar um novo"><input class="page-field-fixed-toggle" qa-selector="fields-item-checkbox-fixed" type="checkbox" ${field.fixed ? "checked" : ""}> Fixar</label>
              <label class="page-field-fixed page-field-own-value" title="Gerar um valor só deste campo no Preencher todos, sem repetir o de outro campo do mesmo tipo (ex.: CPF do cônjuge)"><input class="page-field-own-value-toggle" qa-selector="fields-item-checkbox-own-value" type="checkbox" ${field.ownValue ? "checked" : ""}> Valor próprio</label>
              <button type="button" data-action="fill" class="page-field-fill" qa-selector="fields-item-button-fill" title="Preencher este campo na página com o dado gerado ou o valor fixado" aria-label="Preencher ${escapeHtml(field.label)}">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"></path></svg>
                <span>Preencher</span>
              </button>
            </div>
          </div>
          <div class="page-field-actions">
            <button type="button" data-action="highlight" qa-selector="fields-item-button-mark" title="Destacar o campo na página">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19l4-1 10-10-3-3L6 15zM14 7l3 3"></path></svg>
              <span>${marked ? "Desmarcar" : "Marcar"}</span>
            </button>
            <button type="button" data-action="locate" qa-selector="fields-item-button-locate" title="Rolar a página até o campo" aria-label="Localizar ${escapeHtml(field.label)}">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"></circle><path d="M12 2v4M12 18v4M2 12h4M18 12h4"></path></svg>
              <span>Localizar</span>
            </button>
            <button type="button" data-action="target" qa-selector="fields-item-button-capture" title="Clicar num elemento da página para usar o seletor dele" aria-label="Capturar seletor do próximo clique">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l14 8-6 2-2 6z"></path></svg>
              <span>Capturar</span>
            </button>
          </div>
        </div>
      `;
    }).join("");

    if (sameValueToggle) sameValueToggle.checked = state.sameValueByType !== false;
    syncPageFieldControls();
    renderEmptyState();
    renderFieldCount();
  }

  // Origem que a confirmação repete; null se o campo não é confirmação, está fixado ou tem
  // "Valor próprio" (nesses casos ele não copia ninguém).
  function repeatSourceFor(field) {
    if (field.fixed || field.ownValue) return null;
    return findConfirmationSource(state.pageFields, field);
  }

  // Atualiza a etiqueta "Repete: <campo>" de todos os cartões sem redesenhar a lista (o foco
  // continua no controle que o usuário acabou de mudar).
  function refreshRepeatChips() {
    if (!pageFieldsElement) return;
    pageFieldsElement.querySelectorAll(".page-field").forEach((row) => {
      const field = state.pageFields[Number(row.dataset.index)];
      const chip = row.querySelector(".chip-repeats");
      if (!field || !chip) return;
      const source = repeatSourceFor(field);
      chip.hidden = !source;
      const text = chip.querySelector(".chip-repeats-text");
      if (text) text.textContent = source ? `Repete: ${source.label}` : "";
    });
  }

  // Contagem na barra de ferramentas da lista ("5 campos").
  function renderFieldCount() {
    if (!pageFieldsCount) return;
    const total = state.pageFields.length;
    pageFieldsCount.innerHTML = total
      ? `<b>${total} ${total === 1 ? "campo" : "campos"}</b>`
      : "Nenhum campo";
  }

  // A7: os eventos da lista são tratados por delegação no container `#page-fields`,
  // registrada uma única vez no início do módulo, não por linha renderizada.
  function getPageFieldContext(target) {
    if (!pageFieldsElement || !target || typeof target.closest !== "function") return null;
    const row = target.closest(".page-field");
    if (!row || !pageFieldsElement.contains(row)) return null;
    const field = state.pageFields[Number(row.dataset.index)];
    if (!field) return null;
    return { row, field };
  }

  function getPageFieldRow(field) {
    const index = state.pageFields.indexOf(field);
    if (index < 0 || !pageFieldsElement) return null;
    return pageFieldsElement.querySelector(`.page-field[data-index="${index}"]`);
  }

  function filledKey() {
    return state.activeTab && state.activeTab.id ? `${state.activeTab.id}|${state.activePageUrl}` : "";
  }

  // Etiqueta "Preenchido": só em memória (não vai para o perfil salvo).
  function setFieldFilled(field, filled, row = getPageFieldRow(field)) {
    field.filled = filled;
    const key = filledKey();
    if (key) {
      if (!state.filledFields.has(key)) state.filledFields.set(key, new Map());
      const filledOnPage = state.filledFields.get(key);
      if (filled) filledOnPage.set(field.selector, field.value);
      else filledOnPage.delete(field.selector);
    }
    if (!row) return;
    row.classList.toggle("is-filled", filled);
    const chip = row.querySelector(".chip-filled");
    if (chip) chip.hidden = !filled;
  }

  function updatePageFieldValueInput(field, row = getPageFieldRow(field)) {
    if (!row) return;
    const input = row.querySelector(".page-field-fixed-value");
    if (input) input.value = String((field.fixed ? field.fixedValue : field.value) || "");
  }

  function updatePageFieldRowLabel(row, field) {
    const label = row.querySelector(".page-field-label");
    if (label) {
      label.textContent = field.label;
      label.title = field.label;
      label.hidden = false;
    }
    const editor = row.querySelector(".page-field-label-editor");
    if (editor) {
      editor.value = field.label;
      editor.hidden = true;
    }
    const editLabelButton = row.querySelector(".page-field-edit-label");
    if (editLabelButton) editLabelButton.hidden = false;
    const typeSelect = row.querySelector(".page-field-type");
    if (typeSelect) typeSelect.setAttribute("aria-label", `Tipo para ${field.label}`);
    const selectorInput = row.querySelector(".page-field-selector");
    if (selectorInput) selectorInput.setAttribute("aria-label", `Seletor para ${field.label}`);
    const valueInput = row.querySelector(".page-field-fixed-value");
    if (valueInput) valueInput.setAttribute("aria-label", `Valor para ${field.label}`);
    const typeSearchInput = row.querySelector(".page-field-type-search");
    if (typeSearchInput) typeSearchInput.setAttribute("aria-label", `Buscar tipo para ${field.label}`);
    const locateButton = row.querySelector('[data-action="locate"]');
    if (locateButton) locateButton.setAttribute("aria-label", `Localizar ${field.label}`);
    const fillButton = row.querySelector('[data-action="fill"]');
    if (fillButton) fillButton.setAttribute("aria-label", `Preencher ${field.label}`);
  }

  function refreshPageFieldHighlightButtons() {
    if (!pageFieldsElement) return;
    pageFieldsElement.querySelectorAll(".page-field").forEach((row) => {
      const field = state.pageFields[Number(row.dataset.index)];
      const button = row.querySelector('[data-action="highlight"]');
      if (!field || !button) return;
      const marked = state.markedSelectors.has(field.selector);
      const label = button.querySelector("span") || button;
      label.textContent = marked ? "Desmarcar" : "Marcar";
      row.classList.toggle("is-marked", marked);
      const chip = row.querySelector(".chip-marked");
      if (chip) chip.hidden = !marked;
    });
  }

  function startPageFieldLabelEdition(row) {
    const label = row.querySelector(".page-field-label");
    const editor = row.querySelector(".page-field-label-editor");
    const editLabelButton = row.querySelector(".page-field-edit-label");
    if (!editor) return;
    if (label) label.hidden = true;
    if (editLabelButton) editLabelButton.hidden = true;
    editor.hidden = false;
    editor.focus();
    editor.select();
  }

  function commitPageFieldLabelEdition(editor) {
    const context = getPageFieldContext(editor);
    if (!context) return;
    const value = editor.value.trim();
    if (value) context.field.label = value;
    updatePageFieldRowLabel(context.row, context.field);
    // O nome da origem aparece na etiqueta "Repete" das confirmações.
    refreshRepeatChips();
    syncPageFieldControls();
  }

  function toggleFieldHighlight(field) {
    if (!field) return;
    const selector = field.selector;
    const marked = state.markedSelectors.has(selector);
    sendToPage({ action: marked ? ACTIONS.UNMARK_FIELD : ACTIONS.MARK_FIELD, selector }, (response, error) => {
      if (!pageFieldsStatus) return;
      if (error || !response) {
        pageFieldsStatus.textContent = "Não foi possível marcar o campo. Recarregue a página e tente novamente.";
      } else if (!(marked ? response.unmarked : response.marked)) {
        pageFieldsStatus.textContent = "Seletor não encontrado na página. Ajuste o seletor e tente novamente.";
      } else {
        if (marked) state.markedSelectors.delete(selector);
        else state.markedSelectors.add(selector);
        updateMarkAllButton();
        refreshPageFieldHighlightButtons();
        pageFieldsStatus.textContent = marked ? `${field.label} desmarcado.` : `${field.label} marcado.`;
      }
    });
  }

  function locatePageField(field) {
    if (!field) return;
    sendToPage({ action: ACTIONS.HIGHLIGHT_FIELD, selector: field.selector }, (response, error) => {
      if (!pageFieldsStatus) return;
      pageFieldsStatus.textContent = error || !response || !response.highlighted
        ? "Não foi possível localizar o campo na página."
        : `${field.label} localizado na página.`;
    });
  }

  function handlePageFieldClick(event) {
    const context = getPageFieldContext(event.target);
    if (!context) return;
    const typeOption = event.target.closest(".page-field-type-option");
    if (typeOption) {
      typeMenu.select(typeOption, context.field);
      return;
    }
    if (event.target.closest(".page-field-type")) {
      typeMenu.toggle(context.row.querySelector(".page-field-type-control"), context.field);
      return;
    }
    if (event.target.closest(".page-field-edit-label")) {
      startPageFieldLabelEdition(context.row);
      return;
    }
    const actionButton = event.target.closest("[data-action]");
    if (!actionButton) return;
    const action = actionButton.dataset.action;
    if (action === "highlight") {
      toggleFieldHighlight(context.field);
      return;
    }
    if (action === "locate") {
      locatePageField(context.field);
      return;
    }
    const index = state.pageFields.indexOf(context.field);
    if (index < 0) return;
    if (action === "target") captureFieldSelector(index);
    else if (action === "fill") fillPageField(index);
  }

  function handlePageFieldChange(event) {
    const context = getPageFieldContext(event.target);
    if (!context) return;
    if (event.target.matches(".page-field-fixed-toggle")) {
      context.field.fixed = event.target.checked;
      if (event.target.checked && !context.field.fixedValue) {
        context.field.fixedValue = context.field.value || "";
      }
      const valueInput = context.row.querySelector(".page-field-fixed-value");
      if (valueInput) {
        valueInput.disabled = !event.target.checked;
        valueInput.value = String((context.field.fixed ? context.field.fixedValue : context.field.value) || "");
      }
      refreshRepeatChips();
    } else if (event.target.matches(".page-field-own-value-toggle")) {
      context.field.ownValue = event.target.checked;
      refreshRepeatChips();
    }
  }

  function handlePageFieldInput(event) {
    const context = getPageFieldContext(event.target);
    if (!context) return;
    if (event.target.matches(".page-field-type-search")) {
      typeMenu.render(
        context.row.querySelector(".page-field-type-control"),
        context.field,
        event.target.value
      );
    } else if (event.target.matches(".page-field-selector")) {
      context.field.selector = event.target.value;
    } else if (event.target.matches(".page-field-fixed-value") && context.field.fixed) {
      context.field.fixedValue = event.target.value;
    }
  }

  function handlePageFieldKeydown(event) {
    if (!event.target || !event.target.matches) return;
    const context = getPageFieldContext(event.target);
    if (!context) return;
    const typeControl = context.row.querySelector(".page-field-type-control");
    if (typeControl && typeMenu.handleKeydown(event, typeControl, context.field)) return;
    if (!event.target.matches(".page-field-label-editor")) return;
    if (event.key === "Enter") {
      event.preventDefault();
      event.target.blur();
      return;
    }
    if (event.key === "Escape") {
      event.target.value = context.field.label;
      event.target.blur();
    }
  }

  // `blur` não borbulha; a fase de captura garante que a delegação funcione.
  function handlePageFieldBlur(event) {
    if (!event.target || !event.target.matches || !event.target.matches(".page-field-label-editor")) return;
    commitPageFieldLabelEdition(event.target);
  }

  function syncPageFieldControls() {
    if (!state.activeTab) return;
    sendToPage({
      action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS,
      fields: state.pageFields.filter((field) => !isSelectorOnlyField(field)).map((field) => ({
        key: field.key,
        selector: field.selector,
        label: field.label
      })),
      visible: state.floatingControlsVisible
    }, () => {});
  }

  function addNewSelector() {
    if (!state.activePageUrl) {
      scanPageFields();
      return;
    }
    setStatus("Clique no elemento desejado da página para adicionar o seletor...");
    sendToPage({ action: ACTIONS.CAPTURE_NEXT_CLICK }, (response, error) => {
      if (error || !response || !response.captured || !response.field || !response.field.selector) {
        setStatus("Não foi possível adicionar o seletor.");
        return;
      }
      const captured = response.field;
      if (state.pageFields.some((field) => field.selector === captured.selector)) {
        setStatus("Esse seletor já está mapeado.");
        return;
      }
      state.pageFields.push({
        ...captured,
        key: `${captured.selector}::manual-${Date.now()}`,
        label: captured.label || "Novo campo",
        dataType: captured.inferredType || "text",
        fixed: false,
        fixedValue: ""
      });
      renderPageFields();
      updateMarkAllButton();
      setStatus("Seletor adicionado. Salve os seletores para mantê-lo no perfil.");
    });
  }

  function copyMappingAudit() {
    copyMappingJson(state.pageFields, copyAuditButton);
  }

  function updateMarkAllButton() {
    if (!markAllButton) return;
    const allMarked = state.pageFields.length > 0 && state.pageFields.every((field) => state.markedSelectors.has(field.selector));
    // No menu Mais o botão tem o rótulo num <span> e o atalho num <kbd>: troca só o rótulo.
    const label = markAllButton.querySelector("span") || markAllButton;
    label.textContent = allMarked ? "Desmarcar todos" : "Marcar todos";
  }

  function toggleMarkAllFields() {
    if (!state.pageFields.length) {
      setStatus("Nenhum campo encontrado para marcar.");
      return;
    }
    const markableFields = state.pageFields.filter((field) => field.selector);
    if (!markableFields.length) {
      setStatus("Nenhum campo possui seletor utilizável para marcar.");
      return;
    }
    const allMarked = markableFields.every((field) => state.markedSelectors.has(field.selector));
    const action = allMarked ? ACTIONS.UNMARK_ALL_FIELDS : ACTIONS.MARK_ALL_FIELDS;
    sendToPage({ action, selectors: markableFields.map((field) => field.selector) }, (response, error) => {
      if (error || !response) {
        setStatus("Não foi possível atualizar as marcações.");
        return;
      }
      state.markedSelectors = new Set(allMarked ? [] : (response.selectors || []));
      updateMarkAllButton();
      refreshPageFieldHighlightButtons();
      if (pageFieldsStatus) {
        if (allMarked) {
          pageFieldsStatus.textContent = "Todos os campos foram desmarcados.";
        } else if (response.failed && response.failed.length) {
          pageFieldsStatus.textContent = `${response.marked} de ${response.total} campo(s) marcado(s); ${response.failed.length} não foi(ram) localizado(s).`;
        } else {
          pageFieldsStatus.textContent = "Todos os campos foram marcados.";
        }
      }
    });
  }

  function captureFieldSelector(index) {
    setStatus("Clique no elemento desejado da página...");
    sendToPage({ action: ACTIONS.CAPTURE_NEXT_CLICK }, (response, error) => {
      if (error || !response || !response.captured || !response.field) {
        setStatus("Não foi possível capturar um campo.");
        return;
      }
      state.pageFields[index] = {
        ...state.pageFields[index],
        selector: response.field.selector,
        label: response.field.label || state.pageFields[index].label,
        inferredType: response.field.inferredType || state.pageFields[index].inferredType,
        dataType: state.pageFields[index].dataType === "text" ? response.field.inferredType : state.pageFields[index].dataType
      };
      renderPageFields();
      setStatus("Seletor capturado. Salve o mapeamento para mantê-lo.");
    });
  }

  function savePageMappings() {
    if (!state.activePageUrl || !state.pageFields.length) {
      setStatus("Nenhum mapeamento para salvar.");
      return;
    }
    const selectedProfile = getCurrentProfile(state.savedProfiles);
    if (selectedProfile) {
      persistPageMapping(selectedProfile.name, selectedProfile.id);
      return;
    }
    openMappingModal("", "Salvar novo mapeamento").then((name) => {
      if (name) persistPageMapping(name, null);
    });
  }

  function fillPageField(index) {
    const field = state.pageFields[index];
    if (!field) return;
    if (isSelectorOnlyField(field)) {
      setStatus("Botões guardam só o seletor e não são preenchidos.");
      return;
    }
    const { value, optionPick } = generateFieldFill(field);
    sendToPage({ action: ACTIONS.FILL_FIELD, selector: field.selector, value, optionPick }, (response, error) => {
      if (!error && response && response.filled) {
        field.value = String(value);
        if (field.fixed) field.fixedValue = String(value);
        updatePageFieldValueInput(field);
        setFieldFilled(field, true);
      }
      if (pageFieldsStatus) {
        pageFieldsStatus.textContent = error || !response || !response.filled
          ? "Não foi possível preencher esse campo. Verifique o seletor."
          : `${field.label} preenchido.`;
      }
    });
  }

  function parseFillDelay() {
    const valor = Number(fillDelay ? fillDelay.value : 0);
    if (!Number.isFinite(valor)) return 0;
    return Math.min(2000, Math.max(0, Math.round(valor)));
  }

  function fillAllPageFields() {
    if (!state.pageFields.length) {
      setStatus("Nenhum campo mapeado.");
      return;
    }
    // Botões (mapeamento automático) guardam só o seletor e ficam fora do preenchimento.
    const fillable = state.pageFields.filter((field) => !isSelectorOnlyField(field));
    if (!fillable.length) {
      setStatus("Nenhum campo preenchível: botões guardam só o seletor.");
      return;
    }
    // P1: só campos fixados participam da escolha do veículo; os demais entram
    // com `value` vazio para não influenciar a coerência marca/modelo.
    const generated = generateAllFieldFills(fillable);
    // Com campos de endereço, os valores dependem da BrasilAPI e chegam por Promise.
    if (generated && typeof generated.then === "function") {
      if (pageFieldsStatus) pageFieldsStatus.textContent = "Buscando endereço real na BrasilAPI...";
      generated.then((values) => sendFillAll(values, fillable));
      return;
    }
    sendFillAll(generated, fillable);
  }

  function sendFillAll(fills, fillable) {
    const fields = fillable.map((field, index) => ({
      selector: field.selector,
      value: fills[index].value,
      optionPick: fills[index].optionPick
    }));
    const request = ++fillAllRequest;
    sendToPage({ action: ACTIONS.FILL_ALL, fields, delay: parseFillDelay() }, (response, error) => {
      // "Limpar" (ou outro "Preencher todos") veio depois deste pedido: a resposta
      // atrasada não pode trazer de volta a etiqueta "Preenchido" nem o status.
      if (request !== fillAllRequest || (response && response.cancelled)) return;
      if (!error && response) {
        const failedSelectors = new Set((Array.isArray(response.failed) ? response.failed : [])
          .map((item) => item && item.selector));
        fillable.forEach((field, index) => {
          field.value = String(fields[index].value);
          if (field.fixed) field.fixedValue = String(fields[index].value);
          updatePageFieldValueInput(field);
          setFieldFilled(field, !failedSelectors.has(field.selector));
        });
      }
      if (!pageFieldsStatus) return;
      if (error || !response) {
        pageFieldsStatus.textContent = "Não foi possível preencher os campos desta página.";
        return;
      }
      const failed = Array.isArray(response.failed) ? response.failed : [];
      const resumo = `${response.filled} de ${response.total} campo(s) preenchido(s).`;
      if (!failed.length) {
        pageFieldsStatus.textContent = resumo;
        return;
      }
      const detalhes = failed.slice(0, 3).map((item) =>
        `${item.selector || "campo sem seletor"} (${item.error})`
      ).join("; ");
      const restantes = failed.length > 3 ? ` e mais ${failed.length - 3}` : "";
      pageFieldsStatus.textContent = `${resumo} Falhas: ${detalhes}${restantes}.`;
    });
  }

  function undoLastFill() {
    sendToPage({ action: ACTIONS.UNDO_FILL }, (response, error) => {
      if (!pageFieldsStatus) return;
      if (error || !response || response.error) {
        pageFieldsStatus.textContent = response && response.error
          ? response.error
          : "Não foi possível desfazer o preenchimento.";
        return;
      }
      const failed = Array.isArray(response.failed) ? response.failed : [];
      // Campo que não voltou continua preenchido na página: mantém o valor e a etiqueta.
      const kept = new Set(failed.map((item) => item.selector));
      state.pageFields.filter((field) => !kept.has(field.selector)).forEach((field) => {
        if (!field.fixed) field.value = "";
        updatePageFieldValueInput(field);
        setFieldFilled(field, false);
      });
      const resumo = `${response.restored} de ${response.total} campo(s) restaurado(s).`;
      pageFieldsStatus.textContent = failed.length ? `${resumo} ${failed.length} não foi(ram) restaurado(s).` : resumo;
    });
  }

  if (scanFieldsButton) scanFieldsButton.addEventListener("click", () => scanPageFields());
  if (monitoredTabSelect) monitoredTabSelect.addEventListener("change", () => {
    const selectedTabId = Number(monitoredTabSelect.value);
    state.selectedTabId = Number.isInteger(selectedTabId) ? selectedTabId : null;
    scanPageFields();
  });
  if (emptyStateScanButton) emptyStateScanButton.addEventListener("click", () => scanPageFields());
  if (addSelectorButton) addSelectorButton.addEventListener("click", addNewSelector);
  if (markAllButton) markAllButton.addEventListener("click", toggleMarkAllFields);
  if (saveMappingsButton) saveMappingsButton.addEventListener("click", savePageMappings);
  if (fillAllButton) fillAllButton.addEventListener("click", fillAllPageFields);
  if (clearAllButton) clearAllButton.addEventListener("click", clearAllPageFields);
  if (pageFieldsElement) {
    pageFieldsElement.addEventListener("click", handlePageFieldClick);
    pageFieldsElement.addEventListener("change", handlePageFieldChange);
    pageFieldsElement.addEventListener("input", handlePageFieldInput);
    pageFieldsElement.addEventListener("keydown", handlePageFieldKeydown);
    pageFieldsElement.addEventListener("focusout", typeMenu.handleFocusOut);
    pageFieldsElement.addEventListener("blur", handlePageFieldBlur, true);
  }
  document.addEventListener("click", typeMenu.handleOutsideClick);
  if (floatingControlsToggle) floatingControlsToggle.addEventListener("change", () => {
    state.floatingControlsVisible = floatingControlsToggle.checked;
    persistFloatingControls(state.floatingControlsVisible);
    syncPageFieldControls();
  });
  // A opção vale para o mapeamento: com perfil selecionado, grava na hora nele.
  if (sameValueToggle) sameValueToggle.addEventListener("change", () => {
    state.sameValueByType = sameValueToggle.checked;
    persistSameValueByType(state.sameValueByType, (error) => {
      if (error) setStatus("Não foi possível salvar a opção no mapeamento.");
    });
  });
  if (remapAllButton) remapAllButton.addEventListener("click", remapAllFields);
  if (copyAuditButton) copyAuditButton.addEventListener("click", copyMappingAudit);
  if (undoFillButton) undoFillButton.addEventListener("click", undoLastFill);
  if (exportProfilesButton) exportProfilesButton.addEventListener("click", exportProfilesFile);
  if (importProfilesButton && importProfilesInput) {
    importProfilesButton.addEventListener("click", () => importProfilesInput.click());
    importProfilesInput.addEventListener("change", () => {
      const file = importProfilesInput.files && importProfilesInput.files[0];
      importProfilesFile(file);
      importProfilesInput.value = "";
    });
  }

  return {
    scanPageFields,
    renderPageFields,
    updateMarkAllButton,
    updatePageFieldValueInput,
    setFieldFilled
  };
}
