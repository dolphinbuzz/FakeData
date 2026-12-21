// Editor do tema personalizado (modal): quatro cores, contraste medido ao vivo, aviso com
// "Ajustar" abaixo de 4,5:1 e "Salvar tema" bloqueado abaixo de 3:1. O diálogo fica no tema
// de base e só a prévia recebe as cores novas: uma escolha ilegível nunca esconde o editor.
// Também serve de prévia do tema importado de arquivo (openImport): mesmas regras de
// contraste, título "Importar tema" e botão "Aplicar tema"; fechar não muda nada.
import { normalizeHex } from "../domain/contrast.js";
import {
  CUSTOM_KEYS,
  CUSTOM_WARN_RATIO,
  adjustCustom,
  analyzeCustom,
  customFromTheme,
  deriveCustomTokens,
  formatRatio,
  normalizeCustom
} from "../domain/custom-theme.js";
import { resolveThemeId } from "../domain/appearance.js";
import { THEMES } from "../domain/themes.js";
import { setCustomTokens } from "./appearance-controller.js";

const FOCUSABLE = "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";
const ACCENT_MIN = 3;

export function initCustomThemeEditor({ refs, controller }) {
  const { modal, baseSelect, nameInput, title, hint, preview, alertBox, alertText, fixButton, saveButton, resetButton, closeButton, returnFocusTo } = refs;
  if (!modal) return { open() {}, openImport() {}, close() {} };
  const dialog = modal.querySelector("[role='dialog']");
  let draft = null;
  let pendingFix = null;
  // Modo importação: callback chamado depois de aplicar o tema vindo do arquivo.
  let onImportApplied = null;
  const editTexts = { title: title.textContent, hint: hint.textContent, save: saveButton.textContent };

  function setMode(texts) {
    title.textContent = texts.title;
    hint.textContent = texts.hint;
    saveButton.textContent = texts.save;
  }

  baseSelect.replaceChildren(...THEMES.map(({ id, name }) => new Option(name, id)));

  const inputsFor = (key) => modal.querySelectorAll(`[data-color-key="${key}"]`);

  // Contraste mostrado em cada linha: o par que aquela cor decide.
  function badgeFor(key, report) {
    if (key === "background" || key === "text") return { ratio: report.textRatio, ok: report.textRatio >= CUSTOM_WARN_RATIO };
    if (key === "accent") {
      const ratio = report.accentRatio < ACCENT_MIN ? report.accentRatio : report.actionRatio;
      return { ratio, ok: report.accentRatio >= ACCENT_MIN && report.actionRatio >= CUSTOM_WARN_RATIO };
    }
    return { ratio: report.markRatio, ok: report.markRatio >= CUSTOM_WARN_RATIO };
  }

  function render({ syncInputs = true } = {}) {
    const report = analyzeCustom(draft);
    dialog.dataset.theme = draft.base;
    baseSelect.value = draft.base;
    const { tokens, scheme } = deriveCustomTokens(draft);
    setCustomTokens(preview, tokens, scheme);

    if (syncInputs) nameInput.value = draft.name || "";
    CUSTOM_KEYS.forEach((key) => {
      if (syncInputs) {
        inputsFor(key).forEach((input) => {
          input.value = draft[key];
          input.removeAttribute("aria-invalid");
        });
      }
      const badge = modal.querySelector(`[data-ratio-for="${key}"]`);
      const { ratio, ok } = badgeFor(key, report);
      badge.textContent = `${ok ? "Passa" : "Baixo"}: ${formatRatio(ratio)}`;
      badge.classList.toggle("is-low", !ok);
    });

    const [issue] = report.issues;
    pendingFix = issue ? issue.key : null;
    alertBox.hidden = !issue;
    alertText.textContent = issue ? issue.message : "";
    fixButton.textContent = issue ? issue.fixLabel : "";
    fixButton.hidden = !issue;
    saveButton.disabled = !report.canSave;
    saveButton.title = report.canSave ? "" : "Contraste do texto abaixo de 3:1";
  }

  // Cor digitada ou escolhida: só entra no rascunho se for um hexadecimal válido.
  function onColorInput(event) {
    const key = event.target.dataset && event.target.dataset.colorKey;
    if (!key) return;
    const value = normalizeHex(event.target.value);
    if (!value) {
      event.target.setAttribute("aria-invalid", "true");
      return;
    }
    event.target.removeAttribute("aria-invalid");
    draft = { ...draft, [key]: value };
    inputsFor(key).forEach((input) => {
      if (input !== event.target) input.value = value;
    });
    render({ syncInputs: false });
  }

  function show() {
    modal.hidden = false;
    render();
    nameInput.focus();
  }

  function open() {
    const appearance = controller.get();
    const current = resolveThemeId(appearance, controller.getMedia());
    draft = appearance.custom ? { ...appearance.custom } : customFromTheme(current);
    onImportApplied = null;
    setMode(editTexts);
    show();
  }

  // Prévia de um tema já validado (domain/theme-file.js). O nome vem de arquivo de outra
  // pessoa: entra só por textContent e value, nunca como HTML.
  function openImport(custom, { onApplied } = {}) {
    draft = { ...custom };
    onImportApplied = typeof onApplied === "function" ? onApplied : () => {};
    setMode({
      title: "Importar tema",
      hint: `Confira “${custom.name}” na prévia. Nada muda até você aplicar, e dá para ajustar as cores antes.`,
      save: "Aplicar tema"
    });
    show();
  }

  function close() {
    if (modal.hidden) return;
    modal.hidden = true;
    onImportApplied = null;
    setMode(editTexts);
    if (returnFocusTo) returnFocusTo.focus();
  }

  function save() {
    if (!analyzeCustom(draft).canSave) return;
    const custom = normalizeCustom(draft);
    const applied = onImportApplied;
    controller.update({ theme: "custom", custom }, (error) => {
      if (error) {
        alertBox.hidden = false;
        alertText.textContent = "Não foi possível salvar o tema. Tente de novo.";
        fixButton.hidden = true;
        return;
      }
      close();
      if (applied) applied(custom);
    });
  }

  // Foco preso no diálogo: Tab no último volta ao primeiro e Shift+Tab no primeiro vai ao último.
  function onModalKeydown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    const focusables = [...dialog.querySelectorAll(FOCUSABLE)].filter((element) => !element.closest("[hidden]") && !element.closest("[inert]"));
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  modal.addEventListener("input", onColorInput);
  nameInput.addEventListener("input", () => {
    draft = { ...draft, name: nameInput.value };
  });
  modal.addEventListener("keydown", onModalKeydown);
  baseSelect.addEventListener("change", () => {
    draft = { ...customFromTheme(baseSelect.value), name: draft.name };
    render();
  });
  fixButton.addEventListener("click", () => {
    const key = pendingFix;
    if (!key) return;
    draft = adjustCustom(draft, key);
    render();
    // Resolvido, o botão some com o aviso: o foco vai para o código da cor ajustada.
    const target = modal.querySelector(`.custom-color-hex[data-color-key="${key}"]`);
    if (fixButton.hidden && target) target.focus();
  });
  resetButton.addEventListener("click", () => {
    draft = { ...customFromTheme(draft.base), name: draft.name };
    render();
  });
  saveButton.addEventListener("click", save);
  if (closeButton) closeButton.addEventListener("click", close);
  const backdrop = modal.querySelector("[data-custom-theme-close]");
  if (backdrop) backdrop.addEventListener("click", close);

  return { open, openImport, close };
}
