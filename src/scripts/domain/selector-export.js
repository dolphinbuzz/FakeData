// "Exportar todos os seletores" (Editar seletores): monta os arquivos do ZIP com os
// mapeamentos salvos de um site, um JSON por mapeamento mais um index.json.
// Lógica pura: não acessa chrome.* nem o DOM. O empacotamento fica em domain/zip.js.
import { automationFields, automationSelectors } from "./mapping-audit.js";
import { sanitizeProfiles } from "./profile-credentials.js";

export const SELECTOR_EXPORT_FORMAT = "fakedata-selectors";
const FORMAT_VERSION = 1;
// Cada parte do nome do arquivo (caminho e nome do mapeamento) tem no máximo 50 caracteres:
// o nome final fica abaixo de ~110, longe do limite de 255 dos sistemas de arquivo.
const MAX_PART_LENGTH = 50;

// Data local no formato AAAA-MM-DD (toISOString usaria a data UTC, que muda à noite no Brasil).
export function formatLocalDate(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Só letras ASCII minúsculas, dígitos e hífens: sem acento e sem / \ : * ? " < > |.
function slugify(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function limit(slug) {
  return slug.slice(0, MAX_PART_LENGTH).replace(/-+$/g, "");
}

function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// Caminho da página: o do mapeamento automático (com :id e rota de hash) ou o da URL salva.
// Também usado pela exportação como Page Object (domain/page-object-export.js).
export function pagePath(profile) {
  if (profile.autoMap && profile.autoMap.path) return profile.autoMap.path;
  try {
    return decode(new URL(profile.pageUrl).pathname);
  } catch {
    return "";
  }
}

// Host do site (com a porta trocada por hífen), para o nome do ZIP.
export function siteSlug(baseUrl) {
  let host = "";
  try {
    host = new URL(baseUrl).host;
  } catch {
    host = "";
  }
  return host.toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "") || "site";
}

export function selectorExportZipName(baseUrl, date) {
  return `fakedata-seletores-${siteSlug(baseUrl)}-${formatLocalDate(date)}.zip`;
}

/**
 * Nome do arquivo do mapeamento: `<caminho>__<nome do mapeamento>.json`
 * (ex.: register-html__cadastro.json). Repetidos ganham -2, -3… O nome escolhido é
 * guardado em `taken`, para o próximo da mesma exportação não colidir.
 */
export function selectorExportFileName(profile, taken) {
  const path = limit(slugify(pagePath(profile))) || "root";
  const name = limit(slugify(profile.name)) || "mapeamento";
  const base = `${path}__${name}`;
  let fileName = `${base}.json`;
  for (let suffix = 2; taken.has(fileName); suffix += 1) fileName = `${base}-${suffix}.json`;
  taken.add(fileName);
  return fileName;
}

function json(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * Arquivos da exportação de um site, prontos para createZip.
 * - `index.json`: site, data, versão e a lista de páginas (arquivo, mapeamento, URL, caminho).
 * - um arquivo por mapeamento: `selectors` ({ locator: seletor }, o mesmo do Copiar JSON)
 *   e `meta` (mapeamento, URL, caminho, tipo e rótulo de cada campo, data e versão).
 * @returns {{ fileName: string, pageCount: number, files: Array<{ path: string, content: string }> }}
 */
export function buildSelectorExport({ baseUrl, profiles, exportedAt, extensionVersion = "" }) {
  const taken = new Set(["index.json"]);
  const exportedAtIso = exportedAt.toISOString();
  const pages = [];
  const pageFiles = sanitizeProfiles(profiles || []).map((profile) => {
    const fields = profile.fields || [];
    const selectors = automationSelectors(fields);
    const usable = automationFields(fields);
    const fieldInfo = Object.fromEntries(usable.map((field) => [
      field.locatorName,
      { label: field.label || "", type: field.dataType || "auto" }
    ]));
    const file = selectorExportFileName(profile, taken);
    const mapping = profile.name || "Sem nome";
    const path = pagePath(profile) || "/";
    const autoMap = Boolean(profile.autoMap);
    const meta = {
      format: SELECTOR_EXPORT_FORMAT,
      formatVersion: FORMAT_VERSION,
      mapping,
      mappingId: profile.id || "",
      site: baseUrl,
      pageUrl: profile.pageUrl || "",
      path,
      autoMap,
      ...(autoMap && profile.autoMap.state ? { autoMapState: profile.autoMap.state } : {}),
      fields: fieldInfo,
      skippedFields: fields.length - usable.length,
      exportedAt: exportedAtIso,
      extensionVersion
    };
    pages.push({ file, mapping, pageUrl: meta.pageUrl, path, autoMap, selectorCount: Object.keys(selectors).length });
    return { path: file, content: json({ selectors, meta }) };
  });

  const index = {
    format: SELECTOR_EXPORT_FORMAT,
    formatVersion: FORMAT_VERSION,
    site: baseUrl,
    exportedAt: exportedAtIso,
    extensionVersion,
    pageCount: pages.length,
    pages
  };
  return {
    fileName: selectorExportZipName(baseUrl, exportedAt),
    pageCount: pages.length,
    files: [{ path: "index.json", content: json(index) }, ...pageFiles]
  };
}
