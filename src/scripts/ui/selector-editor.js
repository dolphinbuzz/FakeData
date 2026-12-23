// Subaba "Editar seletores": lista todos os mapeamentos salvos (de todos os sites) e,
// ao abrir um deles, permite editar o seletor CSS e o tipo de dado de cada campo.
// "Exportar como" baixa um ZIP com os mapeamentos do site monitorado (seletores em JSON ou
// Page Objects com fixture); "Copiar como", no cartão aberto, copia um mapeamento (ADR 020).
import { ACTIONS } from "../messages.js";
import { MAPPING_TYPES } from "../data/mapping-types.js";
import { escapeHtml } from "../domain/html-utils.js";
import { qaSelectorAttr } from "../domain/qa-selector.js";
import { getMappingAudit } from "../domain/mapping-audit.js";
import { buildSelectorExport } from "../domain/selector-export.js";
import { buildPageObjectExport, createExportSeed, renderPageObject } from "../domain/page-object-export.js";
import { normalizeSeed } from "../domain/random-source.js";
import { createZip } from "../domain/zip.js";
import { readAllProfiles, writeProfiles } from "../services/profiles-repository.js";
import { readExportFormat, writeExportFormat } from "../services/export-preferences.js";
import { initActionMenu } from "./action-menu.js";
import { copyFormatItemsMarkup, exportFormatItemsMarkup, formatItem, formatText } from "./export-format-menu.js";

// Valida só a sintaxe do seletor (o popup não enxerga a página monitorada).
export function isValidCssSelector(selector) {
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch {
    return false;
  }
}

// XPath começa com "/" ou "(" (ex.: //input[@name='cpf'] ou (//input)[2]); seletor CSS nunca começa assim.
export function isXPathSelector(selector) {
  return /^[/(]/.test(String(selector || "").trim());
}

// Seletor CSS ou XPath com sintaxe válida. O content script resolve os dois formatos.
export function isValidSelector(selector) {
  const trimmed = String(selector || "").trim();
  if (!trimmed) return false;
  if (!isXPathSelector(trimmed)) return isValidCssSelector(trimmed);
  try {
    document.evaluate(trimmed, document, null, XPathResult.ANY_TYPE, null);
    return true;
  } catch {
    return false;
  }
}

// Nome do locator do campo adicionado à mão, no mesmo formato do selector-engine
// (rota-rótulo-tipo), sem repetir um locator que já exista no mapeamento.
function manualLocatorName(pageUrl, label, dataType, fields) {
  let path = "";
  try {
    path = new URL(pageUrl).pathname;
  } catch {
    path = "";
  }
  const slug = (value) => value.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  const route = slug((path.split("/").filter(Boolean).pop() || "pagina").replace(/\.[^.]+$/, ""));
  const base = `${route}-${slug(label)}-${slug(dataType)}`.replace(/-+/g, "-").replace(/^-|-$/g, "");
  const taken = new Set(fields.map((field) => field.locatorName).filter(Boolean));
  let name = base;
  for (let suffix = 2; taken.has(name); suffix += 1) name = `${base}-${suffix}`;
  return name;
}

function typeOptionsMarkup(selectedType) {
  const known = MAPPING_TYPES.some(([value]) => value === selectedType);
  const options = known || !selectedType ? MAPPING_TYPES : [[selectedType, selectedType], ...MAPPING_TYPES];
  return options.map(([value, label]) =>
    `<option value="${escapeHtml(value)}"${value === selectedType ? " selected" : ""}>${escapeHtml(label)}</option>`
  ).join("");
}

// Versão da extensão para os metadados da exportação (vazia se o manifest não estiver disponível).
function extensionVersion() {
  try {
    return (chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().version) || "";
  } catch {
    return "";
  }
}

export function initSelectorEditor({ state, refs, sendToPage, copyMappingJson, copyText, downloadFile, getSeed = () => "", onProfilesSaved, onMarksChanged, confirmDialog = () => Promise.resolve(false) }) {
  const { list, status, exportButton, exportHint, exportMenu, exportFormats, revealToggle } = refs;
  let groups = [];
  // Último formato usado (Exportar como e Copiar como): recebe o foco quando o menu abre.
  let lastFormat = "";
  readExportFormat((format) => { lastFormat = format; });
  // Menu "Copiar como" do cartão aberto: recriado a cada renderização.
  let copyMenu = null;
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
    chevron: '<path d="m9 6 6 6-6 6"></path>',
    plus: '<path d="M12 5v14M5 12h14"></path>'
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
    return `<button class="selector-editor-mark${markedClass}" qa-selector="selector-editor-button-mark" type="button" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}"${enabled ? "" : " disabled"}>${icon("mark")}<span>${text}</span></button>`;
  }

  // Formulário de "Adicionar seletor": começa escondido e vazio, logo abaixo da linha de botões.
  function addFormMarkup() {
    return `
      <div class="selector-editor-add-form" qa-selector="selector-editor-form-add" hidden>
        <label class="selector-editor-add-field">
          <span class="selector-editor-field-label">Nome do campo</span>
          <input class="selector-editor-add-name" qa-selector="selector-editor-input-add-name" type="text" autocomplete="off" placeholder="Ex.: Telefone celular">
        </label>
        <label class="selector-editor-add-field">
          <span class="selector-editor-field-label">Seletor</span>
          <input class="selector-editor-add-selector" qa-selector="selector-editor-input-add-selector" type="text" spellcheck="false" autocomplete="off" placeholder="#id, [data-cy='campo'] ou //input[@name='campo']">
        </label>
        <label class="selector-editor-add-field">
          <span class="selector-editor-field-label">Tipo de dado</span>
          <select class="selector-editor-add-type" qa-selector="selector-editor-select-add-type"><option value="" selected>Selecione o tipo</option>${typeOptionsMarkup("")}</select>
        </label>
        <p class="selector-editor-add-error" qa-selector="selector-editor-text-add-error" role="alert"></p>
        <div class="selector-editor-add-buttons">
          <button class="generate-button compact-button selector-editor-add-insert" qa-selector="selector-editor-button-add-insert" type="button" disabled>Inserir</button>
          <button class="selector-editor-add-cancel" qa-selector="selector-editor-button-add-cancel" type="button">Cancelar</button>
        </div>
      </div>`;
  }

  function fieldsMarkup(profile, baseUrl) {
    const rows = (profile.fields || []).map((field, index) => {
      const label = field.label || field.selector || `Campo ${index + 1}`;
      return `
        <div class="selector-editor-field" data-index="${index}" qa-selector="selector-editor-item-field">
          <div class="selector-editor-field-head">
            <span class="selector-editor-field-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
            <button class="selector-editor-remove-field danger-link" qa-selector="selector-editor-button-remove-field" type="button" title="Excluir seletor" aria-label="Excluir o seletor do campo ${escapeHtml(label)}">${icon("trash")}<span>Excluir</span></button>
          </div>
          <div class="selector-editor-field-controls">
            <input class="selector-editor-selector" qa-selector="selector-editor-input-selector" type="text" value="${escapeHtml(field.selector || "")}" spellcheck="false" autocomplete="off" aria-label="Seletor CSS de ${escapeHtml(label)}">
            <select class="selector-editor-type" qa-selector="selector-editor-select-type" aria-label="Tipo de dado de ${escapeHtml(label)}">${typeOptionsMarkup(field.dataType || "auto")}</select>
            ${markButtonMarkup(baseUrl, (field.selector || "").trim(), label)}
          </div>
        </div>`;
    }).join("");
    // Salvar e Copiar JSON no topo do mapeamento aberto; Salvar começa desativado e só habilita
    // quando algo muda. Excluir fica no fim do cartão, longe do Salvar, para não ser clicado por engano.
    return `
      <div class="selector-editor-actions">
        <button class="generate-button compact-button selector-editor-save" qa-selector="selector-editor-button-save" type="button" disabled>${icon("save")}<span>Salvar alterações</span></button>
        <div class="menu-anchor">
          <button class="copy-all-button selector-editor-copy-as" qa-selector="selector-editor-button-copy-as" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="selector-editor-copy-menu">${icon("copy")}<span>Copiar como</span> <span class="menu-caret" aria-hidden="true">▾</span></button>
          <div id="selector-editor-copy-menu" class="action-menu format-menu" qa-selector="selector-editor-menu-copy" role="menu" aria-label="Copiar este mapeamento como" hidden>${copyFormatItemsMarkup()}</div>
        </div>
        <button class="copy-all-button selector-editor-add" qa-selector="selector-editor-button-add" type="button" aria-expanded="false">${icon("plus")}<span>Adicionar seletor</span></button>
      </div>${addFormMarkup()}
      <label class="selector-editor-name-field">
        <span class="selector-editor-field-label">Nome do mapeamento</span>
        <input class="selector-editor-name-input" qa-selector="selector-editor-input-name" type="text" value="${escapeHtml(profile.name || "")}" autocomplete="off">
      </label>
      ${rows ? `<div class="selector-editor-fields">${rows}</div>` : '<p class="selector-editor-empty" qa-selector="selector-editor-text-empty">Este mapeamento não tem campos. Use "Adicionar seletor" para incluir o primeiro.</p>'}
      <p class="selector-editor-error" qa-selector="selector-editor-text-error" role="alert"></p>
      <p class="selector-editor-feedback" qa-selector="selector-editor-text-feedback" aria-live="polite"></p>
      <div class="selector-editor-footer">
        <span class="selector-editor-hint">Salvar fica desativado até haver alteração.</span>
        <button class="selector-editor-discard danger-link" qa-selector="selector-editor-button-delete-profile" type="button" title="Excluir este mapeamento">${icon("trash")}<span>Excluir mapeamento</span></button>
      </div>`;
  }

  // Exportar todos os seletores vale para o site da página monitorada (mesmo agrupamento por
  // base URL do salvamento). Sem mapeamento salvo desse site, o botão fica desativado e a dica diz por quê.
  function updateExportButton() {
    if (!exportButton) return;
    const baseUrl = state.activeBaseUrl;
    const group = baseUrl ? groups.find((item) => item.baseUrl === baseUrl) : null;
    let message;
    if (!baseUrl) message = "Abra uma página do site para exportar os seletores dele.";
    else if (!group) message = `Nenhum mapeamento salvo para ${baseUrl}. Salve um mapeamento na subaba "Campos" para exportar.`;
    else message = `Baixa um ZIP com os ${group.profiles.length} mapeamento(s) de ${baseUrl}: seletores em JSON ou Page Objects com fixture.`;
    exportButton.disabled = !group;
    exportButton.title = message;
    if (exportHint) exportHint.textContent = message;
  }

  function render() {
    updateExportButton();
    if (!list) return;
    // O menu do cartão anterior sai do DOM: fecha antes, para soltar o listener do documento.
    if (copyMenu) copyMenu.close();
    copyMenu = null;
    if (!groups.length) {
      list.innerHTML = "";
      setStatus('Nenhum seletor salvo ainda. Mapeie uma página na subaba "Campos" e clique em "Salvar".');
      return;
    }
    const total = groups.reduce((sum, group) => sum + group.profiles.length, 0);
    setStatus(`${total} mapeamento(s) salvo(s). Clique em um para editar os seletores.`);
    list.innerHTML = groups.map((group) => `
      <section class="selector-editor-group" qa-selector="selector-editor-item-site">
        <h3 class="selector-editor-site">${escapeHtml(group.baseUrl)}</h3>
        ${group.profiles.map((profile) => {
          const isOpen = Boolean(openProfile && openProfile.baseUrl === group.baseUrl && openProfile.id === profile.id);
          const count = (profile.fields || []).length;
          return `
            <article class="selector-editor-profile${isOpen ? " is-open" : ""}" data-base-url="${escapeHtml(group.baseUrl)}" data-profile-id="${escapeHtml(profile.id)}" qa-selector="selector-editor-item-profile">
              <div class="selector-editor-head">
                <button class="selector-editor-toggle"${qaSelectorAttr("selector-editor-button-toggle", profile.id)} type="button" aria-expanded="${isOpen}">
                  <span class="selector-editor-name">${icon("chevron", "selector-editor-chevron")}<span class="selector-editor-name-text" title="${escapeHtml(profile.name || "Sem nome")}">${escapeHtml(profile.name || "Sem nome")}</span></span>
                  <span class="selector-editor-meta">${count} campo(s) · ${escapeHtml(profile.pageUrl || "")}</span>
                </button>
                <button class="selector-editor-trash"${qaSelectorAttr("selector-editor-button-trash", profile.id)} type="button" title="Excluir mapeamento" aria-label="Excluir mapeamento ${escapeHtml(profile.name || "Sem nome")}">${icon("trash")}</button>
              </div>
              ${isOpen ? fieldsMarkup(profile, group.baseUrl) : ""}
            </article>`;
        }).join("")}
      </section>`).join("");
    const openArticle = list.querySelector(".selector-editor-profile.is-open");
    if (openArticle) {
      const menu = openArticle.querySelector(".format-menu");
      copyMenu = initActionMenu(openArticle.querySelector(".selector-editor-copy-as"), menu, { initialFocus: () => formatItem(menu, lastFormat), keepInViewport: true });
    }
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

  function findArticle(baseUrl, id) {
    return [...list.querySelectorAll(".selector-editor-profile")]
      .find((item) => item.dataset.baseUrl === baseUrl && item.dataset.profileId === id) || null;
  }

  // Excluir mapeamento apaga o mapeamento inteiro, depois de confirmar no modal da extensão.
  // Usado pelo rodapé do cartão aberto e pela lixeira de cada linha da lista.
  async function remove(article) {
    const { baseUrl, profileId } = article.dataset;
    const profile = findProfile(baseUrl, profileId);
    if (!profile) return;
    const name = profile.name || "Sem nome";
    const confirmed = await confirmDialog({
      title: "Excluir mapeamento?",
      message: `Excluir o mapeamento "${name}"? Esta ação não pode ser desfeita.`,
      confirmLabel: "Excluir"
    });
    // Enquanto o modal estava aberto, o mapeamento pode ter saído por outro caminho.
    if (!confirmed || !findProfile(baseUrl, profileId)) return;
    const group = groups.find((item) => item.baseUrl === baseUrl);
    const profiles = group.profiles.filter((item) => item.id !== profileId);
    writeProfiles(baseUrl, profiles, () => {
      group.profiles = profiles;
      if (!profiles.length) groups = groups.filter((item) => item !== group);
      // Só fecha o cartão se for o excluído: outro cartão aberto continua com a edição em andamento.
      if (openProfile && openProfile.baseUrl === baseUrl && openProfile.id === profileId) openProfile = null;
      const current = findArticle(baseUrl, profileId);
      if (current && groups.length) {
        // Tira só a linha excluída (e o site, se ficou vazio), sem redesenhar os outros cartões.
        const articles = [...list.querySelectorAll(".selector-editor-profile")];
        const position = articles.indexOf(current);
        const neighbour = articles[position + 1] || articles[position - 1];
        const section = current.closest(".selector-editor-group");
        current.remove();
        if (section && !section.querySelector(".selector-editor-profile")) section.remove();
        // Sem redesenhar, o botão de exportar precisa refletir a nova contagem do site.
        updateExportButton();
        setStatus(`Mapeamento "${name}" excluído.`);
        if (neighbour) neighbour.querySelector(".selector-editor-toggle").focus();
        else list.focus();
      } else {
        render();
        if (groups.length) setStatus(`Mapeamento "${name}" excluído.`);
        list.focus();
      }
      if (onProfilesSaved) onProfilesSaved({ baseUrl, profiles, profileId, deleted: true });
    });
  }

  function rememberFormat(format) {
    lastFormat = format;
    writeExportFormat(format);
  }

  // "Copiar como": JSON é o mesmo "Copiar JSON" da subaba Campos; os outros formatos copiam o
  // Page Object do mapeamento salvo (edições não salvas não entram). A confirmação "✓" aparece
  // no botão Copiar como, que recebe o foco de volta, e o resultado (copiado ou não) é
  // anunciado no aviso do cartão quando a cópia termina.
  async function copyAs(article, format) {
    const profile = findProfile(article.dataset.baseUrl, article.dataset.profileId);
    const button = article.querySelector(".selector-editor-copy-as");
    const feedback = article.querySelector(".selector-editor-feedback");
    if (!profile) return;
    rememberFormat(format);
    if (button) button.focus();
    // Tira o resultado anterior: ele não vale para esta cópia, e um texto igual é anunciado de novo.
    if (feedback) feedback.textContent = "";
    let copying;
    try {
      copying = format === "json"
        ? copyMappingJson && copyMappingJson(profile.fields || [], button)
        : copyText && copyText(renderPageObject(format, profile, { extensionVersion: extensionVersion(), exportedAt: new Date() }), button);
    } catch (error) {
      console.error("Não foi possível gerar o código do mapeamento.", error);
      if (feedback) feedback.textContent = "Não foi possível gerar o código deste mapeamento.";
      return;
    }
    const copied = await copying;
    if (feedback) feedback.textContent = copied ? formatText(format).copied : "Não foi possível copiar. Tente novamente.";
  }

  function save(article) {
    if (!isDirty(article)) return;
    const { baseUrl, profileId } = article.dataset;
    const profile = findProfile(baseUrl, profileId);
    const error = article.querySelector(".selector-editor-error");
    if (!profile) return;

    const rows = [...article.querySelectorAll(".selector-editor-field")];
    let firstInvalid = null;
    const fields = (profile.fields || []).map((field, index) => {
      const row = rows.find((item) => Number(item.dataset.index) === index);
      if (!row) return field;
      const input = row.querySelector(".selector-editor-selector");
      const selector = input.value.trim();
      const valid = isValidSelector(selector);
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

  // Exporta o que está salvo no storage (relido agora, para incluir o que o mapeamento
  // automático gravou com a subaba aberta). Edições ainda não salvas do mapeamento aberto
  // não entram: o status avisa, e elas continuam na tela.
  function exportAll(format = "json") {
    const baseUrl = state.activeBaseUrl;
    if (!baseUrl || !downloadFile) return;
    rememberFormat(format);
    if (exportButton) exportButton.focus();
    const openArticle = list && list.querySelector(".selector-editor-profile.is-open");
    const openSaved = openArticle && openArticle.dataset.baseUrl === baseUrl && isDirty(openArticle)
      ? findProfile(openArticle.dataset.baseUrl, openArticle.dataset.profileId)
      : null;
    readAllProfiles((loaded) => {
      if (chrome.runtime && chrome.runtime.lastError) {
        setStatus("Não foi possível ler os mapeamentos salvos. Tente novamente.");
        return;
      }
      const group = loaded.find((item) => item.baseUrl === baseUrl);
      if (!group) {
        setStatus(`Nenhum mapeamento salvo para ${baseUrl}.`);
        return;
      }
      try {
        const exportedAt = new Date();
        const pending = openSaved
          ? ` O mapeamento "${openSaved.name || "Sem nome"}" tem alterações não salvas, que não entraram no ZIP: clique em Salvar alterações e exporte de novo.`
          : "";
        if (format === "json") {
          const exported = buildSelectorExport({ baseUrl, profiles: group.profiles, exportedAt, extensionVersion: extensionVersion() });
          downloadFile(createZip(exported.files, exportedAt), exported.fileName, "application/zip");
          setStatus(`${exported.pageCount} página(s) de ${baseUrl} exportada(s) em ${exported.fileName}.${pending}`);
          return;
        }
        // A seed de Gerar dados, se houver; sem ela, uma seed nova escrita no fixture para reproduzir.
        const typedSeed = normalizeSeed(getSeed());
        const seed = typedSeed || createExportSeed();
        const exported = buildPageObjectExport({
          format,
          baseUrl,
          profiles: group.profiles,
          exportedAt,
          extensionVersion: extensionVersion(),
          seed,
          seedSource: typedSeed ? "generator" : "random",
          revealSensitive: revealToggle ? revealToggle.getAttribute("aria-checked") === "true" : false
        });
        downloadFile(createZip(exported.files, exportedAt), exported.fileName, "application/zip");
        const seedText = typedSeed ? `a seed "${seed}" de Gerar dados` : `a seed "${seed}", gerada agora`;
        const masked = exported.maskedCount ? ` ${exported.maskedCount} valor(es) de senha ou cartão saíram mascarados.` : "";
        setStatus(`${exported.pageCount} Page Object(s) de ${baseUrl} exportado(s) em ${exported.fileName}, com fixture.json gerado com ${seedText}.${masked}${pending}`);
      } catch (error) {
        console.error("Não foi possível exportar os seletores.", error);
        setStatus("Não foi possível exportar os seletores. Tente novamente.");
      }
    });
  }

  if (exportFormats) exportFormats.innerHTML = exportFormatItemsMarkup();
  if (exportButton && exportMenu) {
    initActionMenu(exportButton, exportMenu, { initialFocus: () => formatItem(exportMenu, lastFormat), keepInViewport: true });
    exportMenu.addEventListener("click", (event) => {
      const item = event.target.closest("[data-format]");
      if (item) exportAll(item.dataset.format);
      // Opção do fixture: marca e desmarca sem fechar o menu.
      if (event.target.closest(".format-menu-check")) {
        revealToggle.setAttribute("aria-checked", String(revealToggle.getAttribute("aria-checked") !== "true"));
      }
    });
  }

  function addFormParts(article) {
    return {
      form: article.querySelector(".selector-editor-add-form"),
      toggleButton: article.querySelector(".selector-editor-add"),
      name: article.querySelector(".selector-editor-add-name"),
      selector: article.querySelector(".selector-editor-add-selector"),
      type: article.querySelector(".selector-editor-add-type"),
      insert: article.querySelector(".selector-editor-add-insert"),
      error: article.querySelector(".selector-editor-add-error")
    };
  }

  function addFormValues(parts) {
    return { name: parts.name.value.trim(), selector: parts.selector.value.trim(), dataType: parts.type.value };
  }

  // Inserir só habilita com Nome, Seletor e Tipo preenchidos; a sintaxe é conferida ao inserir.
  function updateInsertButton(article) {
    const parts = addFormParts(article);
    if (!parts.form) return;
    const { name, selector, dataType } = addFormValues(parts);
    parts.insert.disabled = !(name && selector && dataType);
  }

  function setAddFormOpen(article, open) {
    const parts = addFormParts(article);
    if (!parts.form) return;
    parts.form.hidden = !open;
    parts.toggleButton.setAttribute("aria-expanded", String(open));
    if (open) {
      parts.name.focus();
      return;
    }
    // Fechar sempre limpa, para o próximo "Adicionar seletor" começar vazio.
    parts.name.value = "";
    parts.selector.value = "";
    parts.type.value = "";
    parts.selector.setAttribute("aria-invalid", "false");
    parts.error.textContent = "";
    updateInsertButton(article);
  }

  // Edições ainda não salvas dos campos existentes, para sobreviverem à nova renderização.
  function capturePendingEdits(article) {
    const nameInput = article.querySelector(".selector-editor-name-input");
    return {
      name: nameInput ? nameInput.value : null,
      rows: [...article.querySelectorAll(".selector-editor-field")].map((row) => ({
        index: row.dataset.index,
        selector: row.querySelector(".selector-editor-selector").value,
        type: row.querySelector(".selector-editor-type").value
      }))
    };
  }

  function restorePendingEdits(article, pending) {
    if (!article) return;
    const nameInput = article.querySelector(".selector-editor-name-input");
    if (nameInput && pending.name !== null) nameInput.value = pending.name;
    pending.rows.forEach((item) => {
      const row = article.querySelector(`.selector-editor-field[data-index="${item.index}"]`);
      if (!row) return;
      row.querySelector(".selector-editor-selector").value = item.selector;
      row.querySelector(".selector-editor-type").value = item.type;
    });
    refreshMarkButtons();
    updateSaveButton(article);
  }

  // Grava o novo campo no fim do mesmo mapeamento (mesmo site e perfil do cartão aberto).
  function insertSelector(article) {
    const parts = addFormParts(article);
    if (!parts.form) return;
    const { name, selector, dataType } = addFormValues(parts);
    if (!(name && selector && dataType)) return;
    const { baseUrl, profileId } = article.dataset;
    const profile = findProfile(baseUrl, profileId);
    if (!profile) return;
    const fail = (message) => {
      parts.error.textContent = message;
      parts.selector.setAttribute("aria-invalid", "true");
      parts.selector.focus();
    };

    if (!isValidSelector(selector)) {
      fail('Seletor inválido. Use um seletor CSS (ex.: #telefone) ou um XPath que comece com "/" ou "(".');
      return;
    }
    const current = profile.fields || [];
    const duplicate = current.find((field) => (field.selector || "").trim() === selector);
    if (duplicate) {
      fail(`O seletor "${selector}" já está neste mapeamento, no campo "${duplicate.label || selector}".`);
      return;
    }

    const field = {
      key: `${selector}::manual-${Date.now()}`,
      selector,
      label: name,
      dataType,
      fixed: false,
      fixedValue: "",
      selectorRule: "manual",
      selectorStatus: "stable",
      selectorSuggestion: "",
      locatorName: manualLocatorName(profile.pageUrl, name, dataType, current)
    };
    const fields = current.concat(field);
    const group = groups.find((item) => item.baseUrl === baseUrl);
    const updatedProfile = { ...profile, fields, audit: getMappingAudit(fields) };
    const profiles = group.profiles.map((item) => item.id === profileId ? updatedProfile : item);
    const pending = capturePendingEdits(article);
    writeProfiles(baseUrl, profiles, () => {
      if (chrome.runtime && chrome.runtime.lastError) {
        parts.error.textContent = "Não foi possível salvar o seletor. Tente novamente.";
        return;
      }
      group.profiles = profiles;
      render();
      restorePendingEdits(list.querySelector(".selector-editor-profile.is-open"), pending);
      setStatus(`Seletor "${name}" adicionado ao mapeamento "${updatedProfile.name || "Sem nome"}".`);
      if (onProfilesSaved) onProfilesSaved({ baseUrl, profiles, profileId });
    });
  }

  // Desmarca na página os seletores do campo excluído (o salvo e o digitado, se diferentes),
  // menos os que outro campo do mesmo mapeamento ainda usa.
  function unmarkRemovedSelectors(baseUrl, selectors, remainingFields) {
    if (!canMarkOn(baseUrl)) return;
    const stillUsed = new Set(remainingFields.map((field) => (field.selector || "").trim()));
    [...new Set(selectors)]
      .filter((selector) => selector && state.markedSelectors.has(selector) && !stillUsed.has(selector))
      .forEach((selector) => {
        sendToPage({ action: ACTIONS.UNMARK_FIELD, selector }, (response, error) => {
          if (error || !response || !response.unmarked) return;
          state.markedSelectors.delete(selector);
          refreshMarkButtons();
          if (onMarksChanged) onMarksChanged();
        });
      });
  }

  // Exclui só um campo do mapeamento salvo (com confirmação no modal, como o Excluir mapeamento).
  // O mapeamento continua aberto, e as edições não salvas das outras linhas ficam na tela.
  async function removeSelector(row) {
    const article = row.closest(".selector-editor-profile");
    const { baseUrl, profileId } = article.dataset;
    const profile = findProfile(baseUrl, profileId);
    if (!profile) return;
    const index = Number(row.dataset.index);
    const current = profile.fields || [];
    const field = current[index];
    if (!field) return;
    // A confirmação cita o seletor salvo, que é o que sai do storage.
    const selector = (field.selector || "").trim();
    const label = field.label || selector || `Campo ${index + 1}`;
    const confirmed = await confirmDialog({
      title: "Excluir seletor?",
      message: `Excluir o seletor "${selector}" do campo "${label}"? Esta ação não pode ser desfeita.`,
      confirmLabel: "Excluir"
    });
    // O campo precisa continuar no mesmo lugar do mapeamento salvo de quando o modal abriu.
    if (!confirmed || !row.isConnected || findProfile(baseUrl, profileId) !== profile) return;

    const typedSelector = row.querySelector(".selector-editor-selector").value.trim();
    const fields = current.filter((_, position) => position !== index);
    const group = groups.find((item) => item.baseUrl === baseUrl);
    const updatedProfile = { ...profile, fields, audit: getMappingAudit(fields) };
    const profiles = group.profiles.map((item) => item.id === profileId ? updatedProfile : item);
    // As linhas abaixo da excluída sobem uma posição: o índice das edições pendentes acompanha.
    const pending = capturePendingEdits(article);
    pending.rows = pending.rows
      .filter((item) => Number(item.index) !== index)
      .map((item) => ({ ...item, index: String(Number(item.index) > index ? Number(item.index) - 1 : Number(item.index)) }));
    writeProfiles(baseUrl, profiles, () => {
      if (chrome.runtime && chrome.runtime.lastError) {
        const error = article.querySelector(".selector-editor-error");
        if (error) error.textContent = "Não foi possível excluir o seletor. Tente novamente.";
        return;
      }
      group.profiles = profiles;
      render();
      const reopened = list.querySelector(".selector-editor-profile.is-open");
      restorePendingEdits(reopened, pending);
      focusAfterSelectorRemoval(reopened, index);
      setStatus(`Seletor "${selector}" excluído do mapeamento "${updatedProfile.name || "Sem nome"}".`);
      unmarkRemovedSelectors(baseUrl, [selector, typedSelector], fields);
      if (onProfilesSaved) onProfilesSaved({ baseUrl, profiles, profileId });
    });
  }

  // A linha do botão Excluir sumiu: o foco vai ao Excluir da linha que ocupou o lugar,
  // ao da anterior ou, sem linhas, ao Adicionar seletor (o redesenho não perde o foco).
  function focusAfterSelectorRemoval(article, index) {
    if (!article) return;
    const buttons = [...article.querySelectorAll(".selector-editor-field .selector-editor-remove-field")];
    const target = buttons[index] || buttons[index - 1] || article.querySelector(".selector-editor-add");
    if (target) target.focus();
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

  // Mesmo comportamento do botão Marcar da subaba Campos, usando o seletor que está no campo
  // (inclusive uma edição ainda não salva, para conferir o seletor antes de gravar).
  function toggleMark(row) {
    const article = row.closest(".selector-editor-profile");
    const feedback = article.querySelector(".selector-editor-feedback");
    const say = (message) => { if (feedback) feedback.textContent = message; };
    const label = row.querySelector(".selector-editor-field-label").textContent;
    const selector = row.querySelector(".selector-editor-selector").value.trim();
    if (!isValidSelector(selector)) {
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
      if (event.target.matches(".selector-editor-add-name, .selector-editor-add-selector, .selector-editor-add-type")) {
        updateInsertButton(event.target.closest(".selector-editor-profile"));
      }
    });
    list.addEventListener("change", (event) => {
      if (event.target.matches(".selector-editor-type")) updateSaveButton(event.target.closest(".selector-editor-profile"));
      if (event.target.matches(".selector-editor-add-type")) updateInsertButton(event.target.closest(".selector-editor-profile"));
    });
    list.addEventListener("click", (event) => {
      const article = event.target.closest(".selector-editor-profile");
      if (!article) return;
      if (event.target.closest(".selector-editor-toggle")) toggle(article);
      else if (event.target.closest(".selector-editor-mark")) toggleMark(event.target.closest(".selector-editor-field"));
      else if (event.target.closest(".selector-editor-remove-field")) removeSelector(event.target.closest(".selector-editor-field"));
      else if (event.target.closest(".selector-editor-save")) save(article);
      else if (event.target.closest(".selector-editor-discard")) remove(article);
      else if (event.target.closest(".selector-editor-trash")) remove(article);
      else if (event.target.closest(".selector-editor-copy-format")) copyAs(article, event.target.closest(".selector-editor-copy-format").dataset.format);
      else if (event.target.closest(".selector-editor-add-insert")) insertSelector(article);
      else if (event.target.closest(".selector-editor-add-cancel")) setAddFormOpen(article, false);
      else if (event.target.closest(".selector-editor-add")) {
        setAddFormOpen(article, article.querySelector(".selector-editor-add-form").hidden);
      }
    });
    list.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target.matches(".selector-editor-selector, .selector-editor-name-input")) {
        event.preventDefault();
        save(event.target.closest(".selector-editor-profile"));
      }
      if (event.target.matches(".selector-editor-add-name, .selector-editor-add-selector, .selector-editor-add-type")) {
        const article = event.target.closest(".selector-editor-profile");
        if (event.key === "Enter") {
          event.preventDefault();
          insertSelector(article);
        } else if (event.key === "Escape") {
          setAddFormOpen(article, false);
          article.querySelector(".selector-editor-add").focus();
        }
      }
    });
  }

  return { refresh };
}
