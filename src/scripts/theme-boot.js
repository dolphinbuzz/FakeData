// Aplica a aparência antes da primeira pintura (script clássico no <head>, como o view-mode.js).
// Lê a cópia síncrona em localStorage; a fonte da verdade é chrome.storage.local ("appearance"),
// sincronizada depois por ui/appearance-controller.js. A resolução de "Seguir o sistema" repete,
// resumida, a de domain/appearance.js (tests/theme-boot.test.js confere que concordam).
(function applyStoredAppearance() {
  const root = document.documentElement;
  let cache = null;
  try {
    cache = JSON.parse(localStorage.getItem("fakedata-appearance") || "null");
  } catch (_error) {
    cache = null;
  }
  if (!cache || typeof cache !== "object") {
    // Escolha antiga do botão sol/lua, enquanto a migração para o storage não roda.
    const legacy = localStorage.getItem("fakedata-theme");
    cache = { theme: legacy === "light" || legacy === "dark" ? legacy : "system" };
  }

  const matches = (query) => Boolean(window.matchMedia && window.matchMedia(query).matches);
  let theme = typeof cache.theme === "string" ? cache.theme : "system";
  const tokens = theme === "custom" && cache.customTokens && typeof cache.customTokens === "object" ? cache.customTokens : null;
  if (theme === "custom" && !tokens) theme = "system";
  if (theme === "system") {
    const dark = matches("(prefers-color-scheme: dark)");
    theme = matches("(prefers-contrast: more)") ? (dark ? "hc-dark" : "hc-light") : (dark ? "dark" : "light");
  }

  root.dataset.theme = theme;
  root.dataset.textSize = cache.textSize || "normal";
  root.dataset.spacing = cache.spacing || "normal";
  root.dataset.motion = cache.motion || "system";
  if (tokens) {
    Object.keys(tokens).forEach((name) => {
      if (/^[a-z-]+$/.test(name) && /^#[0-9a-f]{6}$/i.test(tokens[name])) root.style.setProperty(`--${name}`, tokens[name]);
    });
    root.style.colorScheme = cache.customScheme === "light" ? "light" : "dark";
  }
})();
