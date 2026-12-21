import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, type } from "./helpers/interaction.js";
import { contrastRatio } from "../src/scripts/domain/contrast.js";
import { getTheme } from "../src/scripts/domain/themes.js";
import { analyzeCustom, customFromTheme, formatRatio } from "../src/scripts/domain/custom-theme.js";

let chromeMock;
let appUtils;
let media;

// matchMedia simulado, com troca ao vivo (como o sistema mudando de claro para escuro).
function installMatchMedia(initial = {}) {
  const state = { dark: false, moreContrast: false, ...initial };
  const lists = new Map();
  window.matchMedia = (query) => {
    if (!lists.has(query)) {
      const listeners = new Set();
      lists.set(query, {
        media: query,
        get matches() {
          if (query === "(prefers-color-scheme: dark)") return state.dark;
          if (query === "(prefers-contrast: more)") return state.moreContrast;
          return false;
        },
        addEventListener: (_type, listener) => listeners.add(listener),
        removeEventListener: (_type, listener) => listeners.delete(listener),
        listeners
      });
    }
    return lists.get(query);
  };
  return {
    set(next) {
      Object.assign(state, next);
      lists.forEach((list) => list.listeners.forEach((listener) => listener({ matches: list.matches })));
    }
  };
}

async function start({ systemDark = true, storage = {}, legacy = null, windowType = "tab" } = {}) {
  createPopupDOM();
  media = installMatchMedia({ dark: systemDark });
  if (legacy) localStorage.setItem("fakedata-theme", legacy);
  chromeMock = createChromeMock({ scanFields: scannedFields, windowType });
  chromeMock.__testUtils.setStorageData(storage);
  appUtils = await loadApp(chromeMock);
}

const root = () => document.documentElement;
const stored = () => appUtils.getStorageData().appearance;
const menu = () => document.querySelector("#appearance-menu");
const option = (id) => document.querySelector(`[data-theme-choice="${id}"]`);
const press = (key, target = document.activeElement, extra = {}) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra }));

afterEach(() => {
  appUtils.cleanup();
});

describe("aparência - padrão e migração", () => {
  it("quem instala segue o sistema e a escolha vai para chrome.storage.local", async () => {
    await start({ systemDark: true });
    expect(root().dataset.theme).toBe("dark");
    expect(stored()).toMatchObject({ theme: "system", textSize: "normal", spacing: "normal" });
    expect(JSON.parse(localStorage.getItem("fakedata-appearance")).theme).toBe("system");
  });

  it("migra a escolha antiga do botão sol/lua e apaga a chave antiga", async () => {
    await start({ systemDark: true, legacy: "light" });
    expect(root().dataset.theme).toBe("light");
    expect(stored().theme).toBe("light");
    expect(localStorage.getItem("fakedata-theme")).toBeNull();
  });

  it("o que está no storage vence a chave antiga", async () => {
    await start({ legacy: "light", storage: { appearance: { theme: "carbon" } } });
    expect(root().dataset.theme).toBe("carbon");
  });
});

describe("aparência - menu (padrão de menu acessível)", () => {
  beforeEach(async () => {
    await start({ systemDark: true });
  });

  it("o botão do cabeçalho abre o menu Aparência e o foco vai para os itens", () => {
    const button = document.querySelector("#appearance-button");
    expect(button.getAttribute("aria-label")).toBe("Aparência");
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    expect(document.querySelector("#theme-toggle")).toBeNull();

    click("#appearance-button");
    expect(menu().hidden).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(menu().contains(document.activeElement)).toBe(true);
  });

  it("lista Seguir o sistema, os sete temas e Personalizado, cada um com amostra de quatro cores", () => {
    const radios = [...menu().querySelectorAll('[role="menuitemradio"][data-theme-choice]')];
    expect(radios.map((item) => item.dataset.themeChoice))
      .toEqual(["system", "light", "dark", "hc-light", "hc-dark", "signals", "carbon", "greenbar", "custom"]);
    expect(option("system").getAttribute("aria-checked")).toBe("true");
    expect(option("system").textContent).toContain("Agora: Escuro");
    expect(option("signals").textContent).toContain("Para daltonismo");
    const swatch = option("carbon").querySelector(".theme-swatch");
    expect(swatch.dataset.theme).toBe("carbon");
    expect(swatch.querySelectorAll("i")).toHaveLength(4);
  });

  it("navega com as setas, Home e End, e Esc fecha devolvendo o foco ao botão", () => {
    click("#appearance-button");
    const first = document.activeElement;
    press("ArrowDown");
    expect(document.activeElement).not.toBe(first);
    press("End");
    const items = [...menu().querySelectorAll('[role^="menuitem"]')];
    expect(document.activeElement).toBe(items[items.length - 1]);
    press("Home");
    expect(document.activeElement).toBe(items[0]);
    press("Escape");
    expect(menu().hidden).toBe(true);
    expect(document.activeElement).toBe(document.querySelector("#appearance-button"));
  });

  it("escolher um tema troca o tema na hora, salva e mantém o menu aberto", () => {
    click("#appearance-button");
    option("carbon").click();
    expect(root().dataset.theme).toBe("carbon");
    expect(option("carbon").getAttribute("aria-checked")).toBe("true");
    expect(option("system").getAttribute("aria-checked")).toBe("false");
    expect(stored().theme).toBe("carbon");
    expect(JSON.parse(localStorage.getItem("fakedata-appearance")).theme).toBe("carbon");
    expect(menu().hidden).toBe(false);
  });

  it("tamanho do texto, espaçamento e animações marcam o <html> e são salvos", () => {
    click("#appearance-button");
    document.querySelector('[data-text-size-choice="larger"]').click();
    expect(root().dataset.textSize).toBe("larger");
    expect(document.querySelector('[data-text-size-choice="larger"]').getAttribute("aria-checked")).toBe("true");
    const spacing = document.querySelector("#appearance-spacing");
    expect(spacing.getAttribute("role")).toBe("menuitemcheckbox");
    spacing.click();
    expect(spacing.getAttribute("aria-checked")).toBe("true");
    expect(root().dataset.spacing).toBe("comfortable");
    document.querySelector('[data-motion-choice="reduce"]').click();
    expect(root().dataset.motion).toBe("reduce");
    expect(stored()).toMatchObject({ textSize: "larger", spacing: "comfortable", motion: "reduce" });
  });
});

describe("aparência - Seguir o sistema ao vivo", () => {
  it("acompanha a troca de claro/escuro e o pedido de mais contraste", async () => {
    await start({ systemDark: false });
    expect(root().dataset.theme).toBe("light");
    media.set({ dark: true });
    expect(root().dataset.theme).toBe("dark");
    expect(option("system").textContent).toContain("Agora: Escuro");
    media.set({ moreContrast: true });
    expect(root().dataset.theme).toBe("hc-dark");
  });

  it("com um tema escolhido, ignora o sistema mas avisa que ele pede mais contraste", async () => {
    await start({ storage: { appearance: { theme: "greenbar" } } });
    media.set({ dark: false, moreContrast: true });
    expect(root().dataset.theme).toBe("greenbar");
    expect(option("system").textContent).toContain("Seu sistema pede mais contraste");
  });
});

describe("aparência - outra visão da extensão", () => {
  it("aplica a mudança feita no painel lateral ou na aba (storage.onChanged)", async () => {
    await start();
    chromeMock.__testUtils.emitStorageChange({ appearance: { theme: "hc-light", textSize: "large" } });
    expect(root().dataset.theme).toBe("hc-light");
    expect(root().dataset.textSize).toBe("large");
    expect(option("hc-light").getAttribute("aria-checked")).toBe("true");
  });
});

describe("aparência - editor do tema personalizado", () => {
  const modal = () => document.querySelector("#custom-theme-modal");
  const dialog = () => modal().querySelector('[role="dialog"]');
  const alertBox = () => document.querySelector("#custom-theme-alert");
  const save = () => document.querySelector("#custom-theme-save");

  beforeEach(async () => {
    await start({ systemDark: true });
    click("#appearance-button");
    click("#edit-custom-theme-button");
  });

  it("abre um diálogo modal com o foco dentro, no tema de base, e só a prévia usa as cores novas", () => {
    expect(modal().hidden).toBe(false);
    expect(menu().hidden).toBe(true);
    expect(dialog().getAttribute("aria-modal")).toBe("true");
    expect(dialog().getAttribute("aria-labelledby")).toBe("custom-theme-title");
    expect(dialog().contains(document.activeElement)).toBe(true);
    expect(document.querySelector("#custom-theme-base").value).toBe("dark");
    expect(dialog().dataset.theme).toBe("dark");

    type("#custom-hex-background", "#fff8e7");
    const preview = document.querySelector("#custom-theme-preview");
    expect(preview.dataset.theme).toBe("custom");
    expect(preview.style.getPropertyValue("--background")).toBe("#fff8e7");
    // O editor e a página continuam no tema de antes.
    expect(dialog().dataset.theme).toBe("dark");
    expect(root().dataset.theme).toBe("dark");
    expect(document.querySelector("#custom-color-background").value).toBe("#fff8e7");
  });

  it("abaixo de 4,5:1 avisa e oferece Ajustar, que leva o texto ao mínimo", () => {
    type("#custom-hex-text", "#707780");
    expect(alertBox().hidden).toBe(false);
    expect(document.querySelector("#custom-theme-alert-text").textContent).toContain("4,5:1");
    expect(document.querySelector("#custom-theme-fix").textContent).toBe("Ajustar texto para 4,5:1");
    expect(save().disabled).toBe(false);
    // O texto é medido contra o fundo e contra o cartão (o pior dos dois).
    const ratio = analyzeCustom({ ...customFromTheme("dark"), text: "#707780" }).textRatio;
    expect(document.querySelector('[data-ratio-for="text"]').textContent).toBe(`Baixo: ${formatRatio(ratio)}`);

    click("#custom-theme-fix");
    const fixed = document.querySelector("#custom-hex-text").value;
    expect(contrastRatio(fixed, getTheme("dark").tokens.background)).toBeGreaterThanOrEqual(4.5);
    expect(alertBox().hidden).toBe(true);
  });

  it("abaixo de 3:1 bloqueia Salvar tema", () => {
    type("#custom-hex-text", "#5f6670");
    expect(save().disabled).toBe(true);
    expect(document.querySelector("#custom-theme-alert-text").textContent).toContain("Abaixo de 3:1 não dá para salvar");
  });

  it("código hexadecimal inválido é marcado e não muda a prévia", () => {
    type("#custom-hex-text", "#zzz");
    expect(document.querySelector("#custom-hex-text").getAttribute("aria-invalid")).toBe("true");
    expect(document.querySelector("#custom-theme-preview").style.getPropertyValue("--text")).toBe(getTheme("dark").tokens.text);
  });

  it("Começar de troca a base; Restaurar padrão volta às cores dela", () => {
    const base = document.querySelector("#custom-theme-base");
    base.value = "light";
    base.dispatchEvent(new Event("change", { bubbles: true }));
    expect(dialog().dataset.theme).toBe("light");
    expect(document.querySelector("#custom-hex-background").value).toBe("#f4f5f7");
    type("#custom-hex-accent", "#e0a100");
    click("#custom-theme-reset");
    expect(document.querySelector("#custom-hex-accent").value).toBe("#2450e0");
  });

  it("Salvar tema aplica o personalizado, salva e fecha devolvendo o foco", () => {
    type("#custom-hex-accent", "#e0a100");
    click("#custom-theme-save");
    expect(modal().hidden).toBe(true);
    expect(root().dataset.theme).toBe("custom");
    expect(root().style.getPropertyValue("--accent")).toBe("#e0a100");
    expect(stored()).toMatchObject({ theme: "custom", custom: { base: "dark", accent: "#e0a100" } });
    expect(document.activeElement).toBe(document.querySelector("#appearance-button"));
    expect(option("custom").getAttribute("aria-checked")).toBe("true");
    expect(option("custom").querySelector(".theme-swatch").style.getPropertyValue("--accent")).toBe("#e0a100");
  });

  it("Esc fecha sem salvar e o foco volta ao botão Aparência", () => {
    type("#custom-hex-accent", "#b3261e");
    press("Escape", dialog());
    expect(modal().hidden).toBe(true);
    expect(stored().theme).toBe("system");
    expect(document.activeElement).toBe(document.querySelector("#appearance-button"));
  });

  it("prende o foco no diálogo (Tab no último volta ao primeiro)", () => {
    const focusables = [...dialog().querySelectorAll("button:not([disabled]), input, select")];
    focusables[focusables.length - 1].focus();
    press("Tab", document.activeElement);
    expect(document.activeElement).toBe(focusables[0]);
    press("Tab", document.activeElement, { shiftKey: true });
    expect(document.activeElement).toBe(focusables[focusables.length - 1]);
  });
});

describe("aparência - Personalizado sem cores salvas", () => {
  it("escolher Personalizado pela primeira vez abre o editor", async () => {
    await start();
    click("#appearance-button");
    option("custom").click();
    await nextTick();
    expect(document.querySelector("#custom-theme-modal").hidden).toBe(false);
    expect(root().dataset.theme).toBe("dark");
  });
});

describe("aparência - falha ao salvar", () => {
  it("se o storage recusar, o tema não muda e o editor avisa sem fechar", async () => {
    await start();
    chromeMock.storage.local.set.mockImplementation((items, callback) => {
      chromeMock.runtime.lastError = { message: "cota" };
      callback();
      chromeMock.runtime.lastError = null;
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    click("#appearance-button");
    option("carbon").click();
    expect(root().dataset.theme).toBe("dark");
    click("#edit-custom-theme-button");
    click("#custom-theme-save");
    expect(document.querySelector("#custom-theme-modal").hidden).toBe(false);
    expect(document.querySelector("#custom-theme-alert-text").textContent).toBe("Não foi possível salvar o tema. Tente de novo.");
    expect(errorSpy).toHaveBeenCalled();
  });
});
