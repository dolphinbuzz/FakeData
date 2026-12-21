// Estado da aparência na página: lê/grava pelo repositório, marca o <html> e acompanha o
// sistema (prefers-color-scheme, prefers-contrast) e as mudanças feitas em outras visões.
// Usado pelo popup/painel/aba (app.js) e pela página de privacidade.
import {
  DEFAULT_APPEARANCE,
  SYSTEM_QUERIES,
  normalizeAppearance,
  readSystemPreferences,
  resolveAppearance
} from "../domain/appearance.js";
import { THEME_TOKENS } from "../domain/themes.js";
import { loadAppearance, saveAppearance, subscribeAppearance, writeAppearanceCache } from "../services/appearance-repository.js";

// Aplica (ou remove) as cores calculadas de um tema personalizado num elemento.
export function setCustomTokens(element, tokens, scheme) {
  THEME_TOKENS.forEach((name) => {
    if (tokens) element.style.setProperty(`--${name}`, tokens[name]);
    else element.style.removeProperty(`--${name}`);
  });
  if (tokens) element.style.colorScheme = scheme;
  else element.style.removeProperty("color-scheme");
}

export function applyResolvedAppearance(root, resolved) {
  root.dataset.theme = resolved.themeId;
  root.dataset.textSize = resolved.textSize;
  root.dataset.spacing = resolved.spacing;
  root.dataset.motion = resolved.motion;
  setCustomTokens(root, resolved.tokens, resolved.scheme);
}

export function createAppearanceController({ root = document.documentElement, win = window } = {}) {
  let appearance = normalizeAppearance(DEFAULT_APPEARANCE);
  let media = readSystemPreferences(win);
  const listeners = new Set();

  function apply() {
    applyResolvedAppearance(root, resolveAppearance(appearance, media));
    listeners.forEach((listener) => listener({ appearance, media }));
  }

  function accept(next) {
    appearance = normalizeAppearance(next);
    writeAppearanceCache(appearance);
    apply();
  }

  function watchSystem() {
    if (typeof win.matchMedia !== "function") return;
    SYSTEM_QUERIES.forEach((query) => {
      const list = win.matchMedia(query);
      if (!list || typeof list.addEventListener !== "function") return;
      list.addEventListener("change", () => {
        media = readSystemPreferences(win);
        apply();
      });
    });
  }

  function load(callback = () => {}) {
    loadAppearance((loaded) => {
      accept(loaded);
      callback(appearance);
    });
  }

  // Grava primeiro; só aplica se a gravação deu certo (como os atalhos).
  function update(partial, callback = () => {}) {
    const next = normalizeAppearance({ ...appearance, ...partial });
    saveAppearance(next, (error, saved) => {
      if (!error) accept(saved);
      callback(error, appearance);
    });
  }

  watchSystem();
  subscribeAppearance(accept);

  return {
    load,
    update,
    get: () => appearance,
    getMedia: () => media,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
