import { sanitizeProfiles, stripUrlCredentials, takeUniqueId } from "../domain/profile-credentials.js";
import { getBaseUrl } from "../domain/url-utils.js";

const isApplication = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// Converte o formato antigo (lista de campos por URL) e tira usuário e senha das URLs e ids já
// salvos. Devolve null quando não há nada a mudar. Nenhum mapeamento é descartado.
function migrateMappings(stored) {
  const next = {};
  let changed = false;
  Object.entries(stored).forEach(([key, value]) => {
    if (Array.isArray(value)) return;
    next[key] = value;
    if (!isApplication(value) || !Array.isArray(value.pages)) return;
    const pages = sanitizeProfiles(value.pages);
    if (pages.every((profile, index) => profile === value.pages[index])) return;
    next[key] = { ...value, pages };
    changed = true;
  });
  // As listas entram depois dos sites já convertidos, para nenhuma sobrescrever a outra.
  Object.entries(stored).forEach(([legacyUrl, fields]) => {
    if (!Array.isArray(fields)) return;
    changed = true;
    const pageUrl = stripUrlCredentials(legacyUrl);
    const baseUrl = getBaseUrl(legacyUrl) || pageUrl;
    const application = isApplication(next[baseUrl]) ? next[baseUrl] : {};
    const pages = Array.isArray(application.pages) ? application.pages : [];
    const id = `${pageUrl}::legacy`;
    // Já convertido antes (mesmo id e mesmos campos): não duplica.
    const converted = pages.some((profile) => profile && profile.id === id && JSON.stringify(profile.fields) === JSON.stringify(fields));
    const taken = new Set(pages.map((profile) => profile && profile.id));
    next[baseUrl] = {
      ...application,
      pages: converted ? pages : pages.concat({ id: takeUniqueId(id, taken), name: "Mapeamento salvo", pageUrl, fields })
    };
  });
  return changed ? next : null;
}

// Roda em toda abertura e só grava quando há o que mudar. Com falha no storage, a extensão abre
// do mesmo jeito, os dados ficam como estavam e a próxima abertura tenta de novo.
export function migrateLegacyProfiles(callback) {
  chrome.storage.local.get({ "fakedata-field-mappings": {} }, (result) => {
    if (chrome.runtime.lastError) {
      console.error("Não foi possível ler os mapeamentos salvos para a migração.", chrome.runtime.lastError.message);
      callback();
      return;
    }
    const migrated = migrateMappings(result["fakedata-field-mappings"] || {});
    if (!migrated) {
      callback();
      return;
    }
    chrome.storage.local.set({ "fakedata-field-mappings": migrated }, () => {
      if (chrome.runtime.lastError) {
        console.error("Não foi possível gravar a migração dos mapeamentos salvos.", chrome.runtime.lastError.message);
      }
      callback();
    });
  });
}

export function readProfiles(baseUrl, callback) {
  chrome.storage.local.get({ "fakedata-field-mappings": {} }, (result) => {
    const stored = result["fakedata-field-mappings"] || {};
    const profiles = stored[baseUrl];
    callback(profiles && Array.isArray(profiles.pages) ? profiles.pages : []);
  });
}

export function writeProfiles(baseUrl, profiles, callback) {
  chrome.storage.local.get({ "fakedata-field-mappings": {} }, (result) => {
    const stored = result["fakedata-field-mappings"] || {};
    stored[baseUrl] = { pages: profiles };
    chrome.storage.local.set({ "fakedata-field-mappings": stored }, callback);
  });
}

// Todos os mapeamentos salvos, de todos os sites, agrupados por base URL.
export function readAllProfiles(callback) {
  chrome.storage.local.get({ "fakedata-field-mappings": {} }, (result) => {
    const stored = result["fakedata-field-mappings"] || {};
    const groups = Object.keys(stored)
      .filter((baseUrl) => stored[baseUrl] && Array.isArray(stored[baseUrl].pages) && stored[baseUrl].pages.length)
      .sort((a, b) => a.localeCompare(b))
      .map((baseUrl) => ({ baseUrl, profiles: stored[baseUrl].pages }));
    callback(groups);
  });
}
