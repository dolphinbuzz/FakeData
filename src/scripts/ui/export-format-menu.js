// Itens dos menus "Exportar como" (topo de Editar seletores) e "Copiar como" (cartão aberto).
// Um item por formato pronto em availableExportFormats(): quando um adaptador novo entra no
// domínio, ele aparece aqui sem mudar o HTML. Formatos ainda não implementados não aparecem.
import { escapeHtml } from "../domain/html-utils.js";
import { availableExportFormats } from "../domain/page-object-export.js";

// Texto de cada formato no menu: o nome e o que sai (arquivo e conteúdo).
const FORMAT_TEXT = {
  json: {
    exportName: "Seletores em JSON",
    exportDetail: "ZIP com um JSON por página e o index.json",
    copyName: "JSON de seletores",
    copied: "JSON de seletores copiado."
  },
  "playwright-ts": {
    exportName: "Page Objects Playwright (TS)",
    exportDetail: "ZIP com uma classe .ts por mapeamento e o fixture.json",
    copyName: "Page Object Playwright (TS)",
    copied: "Page Object Playwright (TS) copiado."
  },
  "cypress-ts": {
    exportName: "Page Objects Cypress (TS)",
    exportDetail: "ZIP com cypress/support/pages e cypress/fixtures/fixture.json",
    copyName: "Page Object Cypress (TS)",
    copied: "Page Object Cypress (TS) copiado."
  },
  "selenium-java": {
    exportName: "Page Objects Selenium (Java)",
    exportDetail: "ZIP com src/test/java/pages e src/test/resources/fixture.json",
    copyName: "Page Object Selenium (Java)",
    copied: "Page Object Selenium (Java) copiado."
  }
};

export function formatText(format) {
  const known = availableExportFormats().find((item) => item.id === format);
  const label = known ? known.label : format;
  return FORMAT_TEXT[format] || { exportName: label, exportDetail: "ZIP", copyName: label, copied: `${label} copiado.` };
}

export function exportFormatItemsMarkup() {
  return availableExportFormats().map(({ id, qaName }) => {
    const text = formatText(id);
    return `<button class="action-menu-item format-menu-item" qa-selector="selector-editor-menuitem-export-${escapeHtml(qaName)}" type="button" role="menuitem" data-format="${escapeHtml(id)}">` +
      `<span class="format-menu-name">${escapeHtml(text.exportName)}</span>` +
      `<span class="format-menu-detail">${escapeHtml(text.exportDetail)}</span></button>`;
  }).join("");
}

// O item JSON mantém a classe selector-editor-copy-json (mesma ação do antigo Copiar JSON).
export function copyFormatItemsMarkup() {
  return availableExportFormats().map(({ id, qaName }) => {
    const extraClass = id === "json" ? " selector-editor-copy-json" : "";
    return `<button class="action-menu-item format-menu-item selector-editor-copy-format${extraClass}" qa-selector="selector-editor-menuitem-copy-${escapeHtml(qaName)}" type="button" role="menuitem" data-format="${escapeHtml(id)}">` +
      `<span class="format-menu-name">${escapeHtml(formatText(id).copyName)}</span></button>`;
  }).join("");
}

// Item do formato no menu, para receber o foco ao abrir (último formato usado).
export function formatItem(menu, format) {
  if (!menu || !format) return null;
  return [...menu.querySelectorAll("[data-format]")].find((item) => item.dataset.format === format) || null;
}
