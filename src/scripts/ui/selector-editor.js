// Aba "Selector Edition": lista todos os mapeamentos salvos (de todos os sites) e,
// ao abrir um deles, permite editar o seletor CSS e o tipo de dado de cada campo.
import { ACTIONS } from "../messages.js";
import { MAPPING_TYPES } from "../data/mapping-types.js";
import { escapeHtml } from "../domain/html-utils.js";
import { getMappingAudit } from "../domain/mapping-audit.js";
import { readAllProfiles, writeProfiles } from "../services/profiles-repository.js";

// Valida só a sintaxe do seletor (o popup não enxerga a página monitorada).
export function isValidCssSelector(selector) {
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch {
    return false;
  }
}

function typeOptionsMarkup(selectedType) {
  const known = MAPPING_TYPES.some(([value]) => value === selectedType);
  const options = known || !selectedType ? MAPPING_TYPES : [[selectedType, selectedType], ...MAPPING_TYPES];
  return options.map(([value, label]) =>
    `<option value="${escapeHtml(value)}"${value === selectedType ? " selected" : ""}>${escapeHtml(label)}</option>`
  ).join("");
}

export function initSelectorEditor({ state, refs, sendToPage, copyMappingJson, onProfilesSaved, onMarksChanged }) {
  const { list, status } = refs;
  let groups = [];
  // Mapeamento aberto: { baseUrl, id }. Só um por vez, para a edição não se espalhar.
  let openProfile = null;

  function setStatus(message) {
    if (status) status.textContent = message;
  }

  function findProfile(baseUrl, id) {
    const group = groups.find((item) => item.baseUrl === baseUrl);
    return group ? group.profiles.find((profile) => profile.id === id) : null;
  }

  // Marcar só faz sentido na página monitorada: mapeamentos de outro site ficam com o botão desativado.
  function canMarkOn(baseUrl) {
    return Boolean(state.activeBaseUrl) && baseUrl === state.activeBaseUrl;
  }

  // Ícones de traço do cartão (mesmos desenhos da proposta "Ficha").
  const ICONS = {
    mark: '<path d="m14 5 5 5-8 8H6v-5z"></path><path d="M4 21h9"></path>',
    save: '<path d="M5 4h11l3 3v13H5z"></path><path d="M8 4v5h7V4M8 20v-6h8v6"></path>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"></rect><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"></path>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"></path>',
    chevron: '<path d="m9 6 6 6-6 6"></path>'
  };

  function icon(name, className = "button-icon") {
    return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  }

  function markButtonText(selector) {
    return state.markedSelectors.has(selector) ? "Desmarcar" : "Marcar";
  }

  function markButtonMarkup(baseUrl, selector, label) {
    const enabled = canMarkOn(baseUrl);
    const title = enabled ? `Marcar ${label} na página` : "Abra uma página deste site para marcar o campo";
    const text = markButtonText(selector);
    // Marcado = marca-texto amarelo, a mesma cor do destaque na página.
    const markedClass = text === "Desmarcar" ? " is-marked" : "";
    return `<button class="selector-editor-mark${markedClass}" type="button" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}"${enabled ? "" : " disabled"}>${icon("mark")}<span>${text}</span></button>`;
  }

  function fieldsMarkup(profile, baseUrl) {
    if (!profile.fields || !profile.fields.length) {
      return '<p class="selector-editor-empty">Este mapeamento não tem campos.</p>';
    }
    const rows = profile.fields.map((field, index) => {
      const label = field.label || field.selector || `Campo ${index + 1}`;
      return `
        <div class="selector-editor-field" data-index="${index}">
          <span class="selector-editor-field-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
          <div class="selector-editor-field-controls">
            <input class="selector-editor-selector" type="text" value="${escapeHtml(field.selector || "")}" spellcheck="false" autocomplete="off" aria-label="Seletor CSS de ${escapeHtml(label)}">
            <select class="selector-editor-type" aria-label="Tipo de dado de ${escapeHtml(label)}">${typeOptionsMarkup(field.dataType || "auto")}</select>
            ${markButtonMarkup(baseUrl, (field.selector || "").trim(), label)}
          </div>
        </div>`;
    }).join("");
    // Salvar e Copiar JSON no topo do mapeamento aberto; Salvar começa desativado e só habilita
    // quando algo muda. Excluir fica no fim do cartão, longe do Salvar, para não ser clicado por engano.
    return `
      <div class="selector-editor-actions">
        <button class="generate-button compact-button selector-editor-save" type="button" disabled>${icon("save")}<span>Salvar alterações</span></button>
        <button class="copy-all-button selector-editor-copy-json" type="button">${icon("copy")}<span>Copiar JSON</span></button>
      </div>
      <label class="selector-editor-name-field">
        <span class="selector-editor-field-label">Nome do mapeamento</span>
        <input class="selector-editor-name-input" type="text" value="${escapeHtml(profile.name || "")}" autocomplete="off">
      </label>
      <div class="selector-editor-fields">${rows}</div>
      <p class="selector-editor-error" role="alert"></p>
      <p class="selector-editor-feedback" aria-live="polite"></p>
      <div class="selector-editor-footer">
        <span class="selector-editor-hint">Salvar fica desativado até haver alteração.</span>
        <button class="selector-editor-discard danger-link" type="button" title="Excluir este mapeamento">${icon("trash")}<span>Excluir mapeamento</span></button>
      </div>`;
  }

  function render() {
    if (!list) return;
    if (!groups.length) {
      list.innerHTML = "";
      setStatus('Nenhum seletor salvo ainda. Mapeie uma página na aba "Automático" e clique em "Salvar seletores".');
      return;
    }
    const total = groups.reduce((sum, group) => sum + group.profiles.length, 0);
    setStatus(`${total} mapeamento(s) salvo(s). Clique em um para editar os seletores.`);
    list.innerHTML = groups.map((group) => `
      <section class="selector-editor-group">
        <h3 class="selector-editor-site">${escapeHtml(group.baseUrl)}</h3>
        ${group.profiles.map((profile) => {
          const isOpen = openProfile && openProfile.baseUrl === group.baseUrl && openProfile.id === profile.id;
          const count = (profile.fields || []).length;
          return `
            <article class="selector-editor-profile${isOpen ? " is-open" : ""}" data-base-url="${escapeHtml(group.baseUrl)}" data-profile-id="${escapeHtml(profile.id)}">
              <button class="selector-editor-toggle" type="button" aria-expanded="${isOpen}">
                <span class="selector-editor-name">${icon("chevron", "selector-editor-chevron")}${escapeHtml(profile.name || "Sem nome")}</span>
                <span class="selector-editor-meta">${count} campo(s) · ${escapeHtml(profile.pageUrl || "")}</span>
              </button>
              ${isOpen ? fieldsMarkup(profile, group.baseUrl) : ""}
            </article>`;
        }).join("")}
      </section>`).join("");
  }

  function refresh() {
    readAllProfiles((loaded) => {
      groups = loaded;
      if (openProfile && !findProfile(openProfile.baseUrl, openProfile.id)) openProfile = null;
      render();
    });
  }

  function toggle(article) {
    const { baseUrl, profileId } = article.dataset;
    const alreadyOpen = openProfile && openProfile.baseUrl === baseUrl && openProfile.id === profileId;
    openProfile = alreadyOpen ? null : { baseUrl, id: profileId };
    render();
    if (!alreadyOpen) {
      const firstInput = list.querySelector(".selector-editor-profile.is-open .selector-editor-selector");
      if (firstInput) firstInput.focus();
    }
  }

  // Há alteração não salva em algum campo (seletor ou tipo) do mapeamento aberto?
  function isDirty(article) {
    const profile = findProfile(article.dataset.baseUrl, article.dataset.profileId);
    if (!profile) return false;
    const nameInput = article.querySelector(".selector-editor-name-input");
    if (nameInput && nameInput.value.trim() !== (profile.name || "").trim()) return true;
    return [...article.querySelectorAll(".selector-editor-field")].some((row) => {
      const field = profile.fields[Number(row.dataset.index)];
      if (!field) return false;
      return row.querySelector(".selector-editor-selector").value.trim() !== (field.selector || "").trim() ||
        row.querySelector(".selector-editor-type").value !== (field.dataType || "auto");
    });
  }

  function updateSaveButton(article) {
    const button = article && article.querySelector(".selector-editor-save");
    if (button) button.disabled = !isDirty(article);
  }

  // Excluir mapeamento apaga o mapeamento inteiro (com confirmação, como o botão Excluir).
  function remove(article) {
    const { baseUrl, profileId } = article.dataset;
    const profile = findProfile(baseUrl, profileId);
    if (!profile) return;
    const name = profile.name || "Sem nome";
    if (!window.confirm(`Excluir o mapeamento "${name}"? Esta ação não pode ser desfeita.`)) return;
    const group = groups.find((item) => item.baseUrl === baseUrl);
    const profiles = group.profiles.filter((item) => item.id !== profileId);
    writeProfiles(baseUrl, profiles, () => {
      group.profiles = profiles;
      if (!profiles.length) groups = groups.filter((item) => item !== group);
      openProfile = null;
      render();
      if (groups.length) setStatus(`Mapeamento "${name}" excluído.`);
      if (onProfilesSaved) onProfilesSaved({ baseUrl, profiles, profileId, deleted: true });
    });
  }

  // Mesmo "Copiar JSON" da subaba Automático, aplicado a todo o perfil salvo.
  function copyJson(article) {
    const profile = findProfile(article.dataset.baseUrl, article.dataset.profileId);
    if (profile && copyMappingJson) copyMappingJson(profile.fields || [], article.querySelector(".selector-editor-copy-json"));
  }

  function save(article) {
    if (!isDirty(article)) return;
    const { baseUrl, profileId } = article.dataset;
    const profile = findProfile(baseUrl, profileId);
    const error = article.querySelector(".selector-editor-error");
    if (!profile) return;

    const rows = [...article.querySelectorAll(".selector-editor-field")];
    let firstInvalid = null;
    const fields = profile.fields.map((field, index) => {
      const row = rows.find((item) => Number(item.dataset.index) === index);
      if (!row) return field;
      const input = row.querySelector(".selector-editor-selector");
      const selector = input.value.trim();
      const valid = Boolean(selector) && isValidCssSelector(selector);
      input.setAttribute("aria-invalid", String(!valid));
      if (!valid && !firstInvalid) firstInvalid = { input, label: field.label || `Campo ${index + 1}`, empty: !selector };
      const changed = selector !== field.selector;
      return {
        ...field,
        selector,
        dataType: row.querySelector(".selector-editor-type").value,
        // Seletor escrito à mão: a regra e a sugestão automáticas não valem mais.
        ...(changed ? { selectorRule: "manual", selectorSuggestion: "" } : {})
      };
    });

    if (firstInvalid) {
      if (error) {
        error.textContent = firstInvalid.empty
          ? `Informe o seletor CSS de "${firstInvalid.label}".`
          : `Seletor CSS inválido em "${firstInvalid.label}".`;
      }
      firstInvalid.input.focus();
      return;
    }

    const nameInput = article.querySelector(".selector-editor-name-input");
    const name = nameInput ? nameInput.value.trim() : profile.name;
    if (!name) {
      nameInput.setAttribute("aria-invalid", "true");
      if (error) error.textContent = "Informe um nome para o mapeamento.";
      nameInput.focus();
      return;
    }
    if (nameInput) nameInput.setAttribute("aria-invalid", "false");

    const group = groups.find((item) => item.baseUrl === baseUrl);
    const updatedProfile = { ...profile, name, fields, audit: getMappingAudit(fields) };
    const profiles = group.profiles.map((item) => item.id === profileId ? updatedProfile : item);
    writeProfiles(baseUrl, profiles, () => {
      group.profiles = profiles;
      openProfile = null;
      render();
      setStatus(`Mapeamento "${updatedProfile.name}" salvo.`);
      if (onProfilesSaved) onProfilesSaved({ baseUrl, profiles, profileId });
    });
  }

  // Atualiza o texto de todos os botões de marcar abertos (o mesmo seletor pode aparecer em mais de um campo).
  function refreshMarkButtons() {
    if (!list) return;
    list.querySelectorAll(".selector-editor-field").forEach((row) => {
      const button = row.querySelector(".selector-editor-mark");
      const input = row.querySelector(".selector-editor-selector");
      if (button && input) {
        const text = markButtonText(input.value.trim());
        const label = button.querySelector("span") || button;
        label.textContent = text;
        button.classList.toggle("is-marked", text === "Desmarcar");
      }
    });
  }

  // Mesmo comportamento do botão Marcar da aba Automático, usando o seletor que está no campo
  // (inclusive uma edição ainda não salva, para conferir o seletor antes de gravar).
  function toggleMark(row) {
    const article = row.closest(".selector-editor-profile");
    const feedback = article.querySelector(".selector-editor-feedback");
    const say = (message) => { if (feedback) feedback.textContent = message; };
    const label = row.querySelector(".selector-editor-field-label").textContent;
    const selector = row.querySelector(".selector-editor-selector").value.trim();
    if (!selector || !isValidCssSelector(selector)) {
      say(`Seletor CSS inválido em "${label}". Corrija antes de marcar.`);
      return;
    }
    const marked = state.markedSelectors.has(selector);
    sendToPage({ action: marked ? ACTIONS.UNMARK_FIELD : ACTIONS.MARK_FIELD, selector }, (response, error) => {
      if (error || !response) {
        say("Não foi possível marcar o campo. Recarregue a página e tente novamente.");
      } else if (!(marked ? response.unmarked : response.marked)) {
        say("Seletor não encontrado na página. Ajuste o seletor e tente novamente.");
      } else {
        if (marked) state.markedSelectors.delete(selector);
        else state.markedSelectors.add(selector);
        refreshMarkButtons();
        say(marked ? `${label} desmarcado.` : `${label} marcado.`);
        if (onMarksChanged) onMarksChanged();
      }
    });
  }

  if (list) {
    list.addEventListener("input", (event) => {
      if (event.target.matches(".selector-editor-selector")) refreshMarkButtons();
      if (event.target.matches(".selector-editor-selector, .selector-editor-type, .selector-editor-name-input")) {
        updateSaveButton(event.target.closest(".selector-editor-profile"));
      }
    });
    list.addEventListener("change", (event) => {
      if (event.target.matches(".selector-editor-type")) updateSaveButton(event.target.closest(".selector-editor-profile"));
    });
    list.addEventListener("click", (event) => {
      const article = event.target.closest(".selector-editor-profile");
      if (!article) return;
      if (event.target.closest(".selector-editor-toggle")) toggle(article);
      else if (event.target.closest(".selector-editor-mark")) toggleMark(event.target.closest(".selector-editor-field"));
      else if (event.target.closest(".selector-editor-save")) save(article);
      else if (event.target.closest(".selector-editor-discard")) remove(article);
      else if (event.target.closest(".selector-editor-copy-json")) copyJson(article);
    });
    list.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target.matches(".selector-editor-selector, .selector-editor-name-input")) {
        event.preventDefault();
        save(event.target.closest(".selector-editor-profile"));
      }
    });
  }

  return { refresh };
}
