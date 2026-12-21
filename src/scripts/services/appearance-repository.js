// Aparência em chrome.storage.local (chave "appearance"), com callbacks e runtime.lastError,
// e a cópia síncrona em localStorage que o theme-boot.js lê antes da primeira pintura.
import {
  APPEARANCE_CACHE_KEY,
  APPEARANCE_STORAGE_KEY,
  LEGACY_THEME_KEY,
  migrateLegacyTheme,
  normalizeAppearance,
  toCache
} from "../domain/appearance.js";

const storageArea = () => (globalThis.chrome && chrome.storage && chrome.storage.local) || null;

function readLegacy() {
  try {
    return localStorage.getItem(LEGACY_THEME_KEY);
  } catch (_error) {
    return null;
  }
}

export function writeAppearanceCache(appearance) {
  try {
    localStorage.setItem(APPEARANCE_CACHE_KEY, JSON.stringify(toCache(appearance)));
  } catch (_error) {
    // Sem localStorage a primeira pintura usa o padrão; o storage continua valendo.
  }
}

export function saveAppearance(appearance, callback = () => {}) {
  const storage = storageArea();
  const normalized = normalizeAppearance(appearance);
  if (!storage) {
    callback(null, normalized);
    return;
  }
  storage.set({ [APPEARANCE_STORAGE_KEY]: normalized }, () => {
    const error = chrome.runtime.lastError;
    if (error) {
      console.error("Não foi possível salvar a aparência.", error);
      callback(error, normalized);
      return;
    }
    callback(null, normalized);
  });
}

// Lê a aparência salva. Na primeira vez, migra a escolha antiga do botão sol/lua
// (localStorage.fakedata-theme) para o storage e apaga a chave antiga.
export function loadAppearance(callback) {
  const storage = storageArea();
  if (!storage) {
    callback(migrateLegacyTheme(readLegacy()));
    return;
  }
  storage.get({ [APPEARANCE_STORAGE_KEY]: null }, (result) => {
    const error = chrome.runtime.lastError;
    if (error) {
      console.warn("Não foi possível ler a aparência; usando a escolha local.", error);
      callback(migrateLegacyTheme(readLegacy()));
      return;
    }
    const saved = result && result[APPEARANCE_STORAGE_KEY];
    if (saved) {
      callback(normalizeAppearance(saved));
      return;
    }
    const migrated = migrateLegacyTheme(readLegacy());
    saveAppearance(migrated, (saveError) => {
      if (!saveError) {
        try {
          localStorage.removeItem(LEGACY_THEME_KEY);
        } catch (_error) {
          // A chave antiga só é lida se o storage falhar; pode ficar.
        }
      }
      callback(migrated);
    });
  });
}

// Mudança feita em outra visão (popup, painel lateral, aba ou página de privacidade).
export function subscribeAppearance(listener) {
  const onChanged = globalThis.chrome && chrome.storage && chrome.storage.onChanged;
  if (!onChanged || typeof onChanged.addListener !== "function") return () => {};
  const handler = (changes, areaName) => {
    if (areaName !== "local" || !changes || !changes[APPEARANCE_STORAGE_KEY]) return;
    listener(normalizeAppearance(changes[APPEARANCE_STORAGE_KEY].newValue));
  };
  onChanged.addListener(handler);
  return () => onChanged.removeListener(handler);
}
