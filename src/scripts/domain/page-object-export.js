// "Exportar como" e "Copiar como" (Editar seletores): transforma os mapeamentos salvos em
// código de automação, uma classe Page Object por mapeamento (cada estado do mapeamento
// automático é um mapeamento e vira uma classe), com um método preencher(dados), mais um
// fixture.json com os valores fixados e um registro gerado com seed.
//
// Lógica pura: não acessa chrome.* nem o DOM. Cada framework é um adaptador que só recebe o
// modelo já seguro (identificadores da allowlist, seletor separado de XPath) e escreve o texto.
// Empacotamento em domain/zip.js. Decisões no ADR 020.
import { automationFields } from "./mapping-audit.js";
import { stripUrlCredentials } from "./profile-credentials.js";
import { createIdentifierRegistry, toPascalIdentifier } from "./code-literals.js";
import { isSelectorOnlyField, resolveFieldType, resolveFieldValue } from "./field-value.js";
import { withSeed } from "./random-source.js";
import { formatLocalDate, pagePath, siteSlug } from "./selector-export.js";
import { createGeneratorData, generateMappedValue } from "../generators.js";
import { playwrightTsAdapter } from "./page-object-playwright.js";
import { cypressTsAdapter } from "./page-object-cypress.js";
import { seleniumJavaAdapter } from "./page-object-selenium.js";

export const PAGE_OBJECT_FORMAT = "fakedata-page-object";
export const FIXTURE_FORMAT = "fakedata-fixture";
export const PAGE_OBJECT_FORMAT_VERSION = 1;
export const MASKED_VALUE = "********";

// Ordem dos frameworks decidida pelo usuário: Playwright, depois Cypress, Selenium e
// Robot Framework. Só os que têm adaptador aparecem no menu.
export const FRAMEWORK_ORDER = Object.freeze(["playwright-ts", "cypress-ts", "selenium-java", "robot-framework"]);

const ADAPTERS = {
  [playwrightTsAdapter.id]: playwrightTsAdapter,
  [cypressTsAdapter.id]: cypressTsAdapter,
  [seleniumJavaAdapter.id]: seleniumJavaAdapter
};

// JSON é a exportação de seletores que já existia (domain/selector-export.js).
// `qaName` compõe o qa-selector dos itens de menu (ex.: selector-editor-menuitem-export-json).
const JSON_FORMAT = Object.freeze({ id: "json", label: "JSON (seletores)", qaName: "json" });

export function availableExportFormats() {
  return [
    JSON_FORMAT,
    ...FRAMEWORK_ORDER.filter((id) => ADAPTERS[id]).map((id) => ({ id, label: ADAPTERS[id].label, qaName: ADAPTERS[id].qaName }))
  ];
}

function getAdapter(format) {
  const adapter = ADAPTERS[format];
  if (!adapter) throw new Error(`Formato de exportação não disponível: ${format}`);
  return adapter;
}

// Senhas e cartões (e segredos como JWT e chave de API) saem mascarados no fixture por padrão.
const SENSITIVE_TYPES = new Set(["password", "creditCard", "cardExpiry", "cardCvv", "jwt", "apiKey"]);

// Perfis salvos pelo "Salvar" da subaba Campos não guardavam tagName/inputType; o locator
// termina com o type (ou a tag) do elemento (rota-rótulo-tipo, selector-engine.js).
const LOCATOR_KINDS = new Set(["select", "checkbox", "radio", "file", "password", "date", "textarea", "button", "submit", "reset", "image"]);

function elementKind(field) {
  if (field.inputType) return String(field.inputType).toLowerCase();
  const last = String(field.locatorName || "").split("-").pop().toLowerCase();
  return LOCATOR_KINDS.has(last) ? last : "";
}

function isSensitive(field) {
  return elementKind(field) === "password" || SENSITIVE_TYPES.has(resolveFieldType(field));
}

// O que o Page Object faz com o campo, pelo elemento salvo no mapeamento.
function fieldAction(field) {
  const inputType = elementKind(field);
  if (isSelectorOnlyField(field) || ["button", "submit", "reset", "image"].includes(inputType)) return "click";
  const type = resolveFieldType(field);
  if (inputType === "file" || type === "file") return "upload";
  if (String(field.tagName || "").toLowerCase() === "select" || inputType.startsWith("select")) return "select";
  if (inputType === "checkbox" || type === "checkbox") return "check";
  if (inputType === "radio" || type === "radio") return "choose";
  return "fill";
}

const VALUE_TYPES = { fill: "string", select: "string", check: "boolean", choose: "boolean" };

// XPath começa com "/" ou "(" (mesma regra do Editar seletores); o resto é CSS.
function isXPath(selector) {
  return /^[/(]/.test(String(selector || "").trim());
}

/**
 * Modelo de cada mapeamento, independente de framework. Identificadores únicos e estáveis:
 * a classe sai do nome do mapeamento (+ "Page") e cada campo do rótulo (ou do locator).
 */
export function buildPageModels(profiles, { reserved = [], classReserved = [] } = {}) {
  const classes = createIdentifierRegistry({ style: "pascal", reserved: ["Page", "Locator", "Promise", "String", "Boolean", "Object", ...classReserved] });
  return (profiles || []).map((profile) => {
    const className = classes.take(`${toPascalIdentifier(profile.name) || "Mapeamento"} Page`, "Mapeamento");
    const names = createIdentifierRegistry({ reserved });
    const fields = automationFields(profile.fields).map((field) => {
      const action = fieldAction(field);
      return {
        identifier: names.take(field.label || field.locatorName, "campo"),
        label: field.label || "",
        selector: String(field.selector).trim(),
        isXPath: isXPath(field.selector),
        action,
        valueType: VALUE_TYPES[action] || "",
        fragile: field.selectorStatus !== "stable",
        rule: field.selectorRule || "",
        suggestion: field.selectorSuggestion || "",
        sensitive: isSensitive(field),
        source: field
      };
    });
    return {
      className,
      dataTypeName: `${className}Dados`,
      mapping: profile.name || "Sem nome",
      pageUrl: stripUrlCredentials(profile.pageUrl || ""),
      path: pagePath(profile) || "/",
      fields
    };
  });
}

function toBoolean(value) {
  return value === true || ["true", "on", "1", "sim"].includes(String(value).trim().toLowerCase());
}

// <input type="date"> só aceita AAAA-MM-DD; os geradores devolvem DD/MM/AAAA.
function normalizeValue(field, value) {
  if (field.valueType === "boolean") return toBoolean(value);
  const text = String(value ?? "");
  const brDate = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (brDate && elementKind(field.source) === "date") return `${brDate[3]}-${brDate[2]}-${brDate[1]}`;
  return text;
}

/**
 * fixture.json: um registro por classe, com os valores fixados no mapeamento e os demais
 * gerados dentro de withSeed (a mesma seed dá o mesmo fixture). Uma pessoa só para todas as
 * telas, para nome, e-mail e CPF baterem entre cadastro e login.
 */
export function buildFixture(models, { seed, seedSource = "", revealSensitive = false, extensionVersion = "", site = "", exportedAt = null } = {}) {
  const masked = {};
  const pages = withSeed(seed, () => {
    const context = createGeneratorData().person.context();
    return Object.fromEntries(models.map((model) => {
      const record = {};
      model.fields.filter((field) => field.valueType).forEach((field) => {
        const value = resolveFieldValue(field.source, (type, inputType) => generateMappedValue(type, context, inputType));
        if (field.sensitive && !revealSensitive) {
          record[field.identifier] = MASKED_VALUE;
          (masked[model.className] = masked[model.className] || []).push(field.identifier);
        } else {
          record[field.identifier] = normalizeValue(field, value);
        }
      });
      return [model.className, record];
    }));
  });
  return {
    format: FIXTURE_FORMAT,
    formatVersion: PAGE_OBJECT_FORMAT_VERSION,
    extensionVersion,
    ...(site ? { site } : {}),
    ...(exportedAt ? { exportedAt: exportedAt.toISOString() } : {}),
    seed: String(seed ?? ""),
    seedSource,
    reproduce: "Digite esta seed em Gerar dados e exporte de novo os mesmos mapeamentos, na mesma versão da extensão.",
    ...(Object.keys(masked).length ? {
      masked,
      maskedNote: `Campos com ${MASKED_VALUE} são senhas, cartões ou segredos: troque pelo valor real no CI (variável de ambiente).`
    } : {}),
    pages
  };
}

// Seed para o fixture quando Gerar dados não tem uma: "fd-" + 12 dígitos hexadecimais.
export function createExportSeed(getBytes = (length) => crypto.getRandomValues(new Uint8Array(length))) {
  return `fd-${Array.from(getBytes(6), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function header(adapter, extensionVersion, exportedAt) {
  return {
    format: PAGE_OBJECT_FORMAT,
    formatVersion: PAGE_OBJECT_FORMAT_VERSION,
    framework: adapter.id,
    extensionVersion,
    exportedAt: exportedAt.toISOString()
  };
}

// "Copiar como": o arquivo de um mapeamento só, sem fixture.
export function renderPageObject(format, profile, { extensionVersion = "", exportedAt }) {
  const adapter = getAdapter(format);
  const [model] = buildPageModels([profile], { reserved: adapter.reserved, classReserved: adapter.classReserved });
  return adapter.renderPage(model, header(adapter, extensionVersion, exportedAt));
}

/**
 * "Exportar como" de um site: um arquivo por mapeamento em `<pasta do adaptador>/` e o
 * fixture.json no caminho do adaptador, prontos para createZip.
 * @returns {{ fileName: string, pageCount: number, maskedCount: number, files: Array<{ path: string, content: string }> }}
 */
export function buildPageObjectExport({ format, baseUrl, profiles, exportedAt, extensionVersion = "", seed, seedSource = "", revealSensitive = false }) {
  const adapter = getAdapter(format);
  const models = buildPageModels(profiles, { reserved: adapter.reserved, classReserved: adapter.classReserved });
  const fileHeader = header(adapter, extensionVersion, exportedAt);
  const pageFiles = models.map((model) => ({
    path: `${adapter.directory}/${model.className}${adapter.fileExtension}`,
    content: adapter.renderPage(model, fileHeader)
  }));
  const fixture = buildFixture(models, { seed, seedSource, revealSensitive, extensionVersion, site: baseUrl, exportedAt });
  const maskedCount = Object.values(fixture.masked || {}).reduce((sum, list) => sum + list.length, 0);
  return {
    fileName: `fakedata-${adapter.id.split("-")[0]}-${siteSlug(baseUrl)}-${formatLocalDate(exportedAt)}.zip`,
    pageCount: models.length,
    maskedCount,
    // Cada framework põe o fixture onde ele é lido (Playwright: raiz; Cypress: cypress/fixtures;
    // Selenium: src/test/resources). O conteúdo é o mesmo.
    files: [...pageFiles, { path: adapter.fixturePath || "fixture.json", content: `${JSON.stringify(fixture, null, 2)}\n` }]
  };
}
