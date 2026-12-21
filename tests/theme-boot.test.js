import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_APPEARANCE, resolveThemeId, toCache } from "../src/scripts/domain/appearance.js";
import { customFromTheme, deriveCustomTokens } from "../src/scripts/domain/custom-theme.js";

const root = () => document.documentElement;

// matchMedia simulado: responde às media queries de cor e contraste.
function mockMedia({ dark = false, moreContrast = false } = {}) {
  window.matchMedia = vi.fn((query) => ({
    matches: (query === "(prefers-color-scheme: dark)" && dark) || (query === "(prefers-contrast: more)" && moreContrast)
  }));
}

async function runBoot() {
  vi.resetModules();
  await import("../src/scripts/theme-boot.js");
}

beforeEach(() => {
  localStorage.clear();
  root().removeAttribute("data-theme");
  root().removeAttribute("data-text-size");
  root().removeAttribute("data-spacing");
  root().removeAttribute("data-motion");
  root().removeAttribute("style");
});

afterEach(() => {
  delete window.matchMedia;
});

describe("theme-boot - primeira pintura", () => {
  it("sem nada salvo segue o sistema (escuro ou claro)", async () => {
    mockMedia({ dark: true });
    await runBoot();
    expect(root().dataset.theme).toBe("dark");
    mockMedia({ dark: false });
    await runBoot();
    expect(root().dataset.theme).toBe("light");
  });

  it("concorda com resolveThemeId em todas as combinações de Seguir o sistema", async () => {
    for (const dark of [false, true]) {
      for (const moreContrast of [false, true]) {
        mockMedia({ dark, moreContrast });
        await runBoot();
        expect(root().dataset.theme).toBe(resolveThemeId(DEFAULT_APPEARANCE, { dark, moreContrast }));
      }
    }
  });

  it("usa a escolha antiga do botão sol/lua enquanto a migração não acontece", async () => {
    mockMedia({ dark: true });
    localStorage.setItem("fakedata-theme", "light");
    await runBoot();
    expect(root().dataset.theme).toBe("light");
  });

  it("aplica a cópia salva: tema, texto, espaçamento e animações", async () => {
    mockMedia({ dark: true });
    localStorage.setItem("fakedata-appearance", JSON.stringify(toCache({ ...DEFAULT_APPEARANCE, theme: "greenbar", textSize: "larger", spacing: "comfortable", motion: "reduce" })));
    await runBoot();
    expect(root().dataset.theme).toBe("greenbar");
    expect(root().dataset.textSize).toBe("larger");
    expect(root().dataset.spacing).toBe("comfortable");
    expect(root().dataset.motion).toBe("reduce");
  });

  it("aplica as cores calculadas do personalizado no <html>", async () => {
    const custom = { ...customFromTheme("dark"), accent: "#e0a100" };
    localStorage.setItem("fakedata-appearance", JSON.stringify(toCache({ ...DEFAULT_APPEARANCE, theme: "custom", custom })));
    await runBoot();
    expect(root().dataset.theme).toBe("custom");
    const { tokens } = deriveCustomTokens(custom);
    expect(root().style.getPropertyValue("--accent")).toBe(tokens.accent);
    expect(root().style.getPropertyValue("--on-accent")).toBe(tokens["on-accent"]);
    expect(root().style.colorScheme).toBe("dark");
  });

  it("ignora cópia corrompida e segue o sistema", async () => {
    mockMedia({ dark: true, moreContrast: true });
    localStorage.setItem("fakedata-appearance", "{quebrado");
    await runBoot();
    expect(root().dataset.theme).toBe("hc-dark");
  });
});

describe("theme-boot - carregamento nas páginas", () => {
  ["src/popup.html", "src/privacy.html"].forEach((file) => {
    it(`${file} carrega o script externo no <head> (sem script inline, CSP do MV3)`, () => {
      const html = readFileSync(resolve(file), "utf8");
      const head = html.slice(0, html.indexOf("</head>"));
      expect(head).toContain('<script src="scripts/theme-boot.js"></script>');
      expect(head).not.toMatch(/<script>(?!<)/);
    });
  });
});
