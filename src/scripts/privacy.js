// Ícones do botão de tema: o botão mostra o tema que será ativado ao clicar.
const SUN_ICON = '<svg class="theme-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"></path></svg>';
const MOON_ICON = '<svg class="theme-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z"></path></svg>';

const themeToggle = document.querySelector("#theme-toggle");

function applyTheme(theme) {
  const selectedTheme = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = selectedTheme;

  const isLight = selectedTheme === "light";
  themeToggle.innerHTML = isLight ? SUN_ICON : MOON_ICON;
  themeToggle.setAttribute("aria-label", isLight ? "Ativar tema escuro" : "Ativar tema claro");
  themeToggle.title = isLight ? "Ativar tema escuro" : "Ativar tema claro";
}

const savedTheme = localStorage.getItem("fakedata-theme") || "dark";
applyTheme(savedTheme);

themeToggle.addEventListener("click", () => {
  const nextTheme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  localStorage.setItem("fakedata-theme", nextTheme);
  applyTheme(nextTheme);
});
