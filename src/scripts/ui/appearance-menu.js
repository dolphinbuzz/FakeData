// Menu "Aparência" do cabeçalho: temas (com amostra de quatro cores), Seguir o sistema,
// Personalizado, tamanho do texto, espaçamento e animações. Abre, fecha e navega pelo
// teclado com initActionMenu (padrão dos menus ⋯). Os itens são montados com APIs de DOM.
import { describeSystemTheme } from "../domain/appearance.js";
import { deriveCustomTokens } from "../domain/custom-theme.js";
import { THEMES } from "../domain/themes.js";
import { qaSelector } from "../domain/qa-selector.js";
import { initActionMenu } from "./action-menu.js";
import { setCustomTokens } from "./appearance-controller.js";

const CHOICES = [
  { id: "system", name: "Seguir o sistema" },
  ...THEMES.map(({ id, name, hint }) => ({ id, name, hint })),
  { id: "custom", name: "Personalizado" }
];

function createSwatch(themeId) {
  const swatch = document.createElement("span");
  swatch.className = themeId === "system" ? "theme-swatch is-system" : "theme-swatch";
  swatch.setAttribute("aria-hidden", "true");
  if (themeId === "system") {
    // Seguir o sistema: metade Claro, metade Escuro.
    ["light", "dark"].forEach((half) => {
      const chip = document.createElement("i");
      chip.className = "swatch-background";
      chip.dataset.theme = half;
      swatch.append(chip);
    });
    return swatch;
  }
  // A amostra usa as cores reais do tema: o data-theme redefine os tokens só dentro dela.
  swatch.dataset.theme = themeId;
  ["background", "text", "accent", "mark"].forEach((token) => {
    const chip = document.createElement("i");
    chip.className = `swatch-${token}`;
    swatch.append(chip);
  });
  return swatch;
}

function createOption({ id, name, hint }) {
  const item = document.createElement("button");
  item.type = "button";
  item.className = "appearance-option";
  item.setAttribute("role", "menuitemradio");
  item.setAttribute("aria-checked", "false");
  item.dataset.themeChoice = id;
  item.setAttribute("qa-selector", qaSelector("appearance-option-theme", id));
  const radio = document.createElement("span");
  radio.className = "appearance-radio";
  radio.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.className = "appearance-option-text";
  const label = document.createElement("span");
  label.textContent = name;
  const small = document.createElement("small");
  small.textContent = hint || "";
  small.hidden = !hint;
  text.append(label, small);
  item.append(radio, createSwatch(id), text);
  return item;
}

export function initAppearanceMenu({ refs, controller, onEditCustom }) {
  const { button, menu, themeOptions, editButton } = refs;
  if (!button || !menu || !themeOptions) return { close() {} };
  themeOptions.replaceChildren(...CHOICES.map(createOption));
  const actionMenu = initActionMenu(button, menu);
  const option = (id) => themeOptions.querySelector(`[data-theme-choice="${id}"]`);

  function setChecked(selector, isChecked) {
    menu.querySelectorAll(selector).forEach((item) => item.setAttribute("aria-checked", String(isChecked(item))));
  }

  function render({ appearance, media }) {
    setChecked("[data-theme-choice]", (item) => item.dataset.themeChoice === appearance.theme);
    setChecked("[data-text-size-choice]", (item) => item.dataset.textSizeChoice === appearance.textSize);
    setChecked("[data-motion-choice]", (item) => item.dataset.motionChoice === appearance.motion);
    setChecked("#appearance-spacing", () => appearance.spacing === "comfortable");
    const systemHint = option("system").querySelector("small");
    // Com tema escolhido, o pedido de mais contraste do sistema vira uma sugestão.
    systemHint.textContent = appearance.theme !== "system" && media.moreContrast
      ? "Seu sistema pede mais contraste"
      : describeSystemTheme(media);
    systemHint.hidden = false;
    const customSwatch = option("custom").querySelector(".theme-swatch");
    if (appearance.custom) {
      const { tokens, scheme } = deriveCustomTokens(appearance.custom);
      setCustomTokens(customSwatch, tokens, scheme);
      customSwatch.dataset.theme = "custom";
    } else {
      setCustomTokens(customSwatch, null);
      customSwatch.dataset.theme = "dark";
    }
  }

  function persist(partial) {
    controller.update(partial);
  }

  menu.addEventListener("click", (event) => {
    const item = event.target.closest('[role="menuitemradio"], [role="menuitemcheckbox"]');
    if (!item || !menu.contains(item)) return;
    const appearance = controller.get();
    if (item.dataset.themeChoice) {
      const theme = item.dataset.themeChoice;
      // Sem cores salvas, Personalizado leva direto ao editor.
      if (theme === "custom" && !appearance.custom) {
        actionMenu.close();
        onEditCustom();
        return;
      }
      persist({ theme });
    } else if (item.dataset.textSizeChoice) {
      persist({ textSize: item.dataset.textSizeChoice });
    } else if (item.dataset.motionChoice) {
      persist({ motion: item.dataset.motionChoice });
    } else if (item.id === "appearance-spacing") {
      persist({ spacing: appearance.spacing === "comfortable" ? "normal" : "comfortable" });
    }
  });

  // O item Editar é role="menuitem": initActionMenu fecha o menu depois deste listener.
  if (editButton) editButton.addEventListener("click", () => onEditCustom());

  controller.subscribe(render);
  render({ appearance: controller.get(), media: controller.getMedia() });

  return { close: actionMenu.close };
}
