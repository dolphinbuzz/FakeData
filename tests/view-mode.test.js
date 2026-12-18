import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Executa o script (que roda ao ser carregado) com a URL informada.
async function runWithUrl(search) {
  window.history.replaceState(null, "", `/src/popup.html${search}`);
  delete document.documentElement.dataset.view;
  vi.resetModules();
  await import("../src/scripts/view-mode.js");
  return document.documentElement.dataset.view;
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
  delete document.documentElement.dataset.view;
});

describe("view-mode", () => {
  it("marca o painel lateral e a aba pelo parâmetro view", async () => {
    expect(await runWithUrl("?view=sidepanel")).toBe("sidepanel");
    expect(await runWithUrl("?view=tab")).toBe("tab");
  });

  it("usa popup quando não há parâmetro ou ele é desconhecido", async () => {
    expect(await runWithUrl("")).toBe("popup");
    expect(await runWithUrl("?view=qualquer")).toBe("popup");
  });

  it("o manifest abre o painel lateral com view=sidepanel", () => {
    const manifest = JSON.parse(readFileSync(resolve("manifest.json"), "utf8"));
    expect(manifest.side_panel.default_path).toBe("src/popup.html?view=sidepanel");
    expect(manifest.action.default_popup).toBe("src/popup.html");
  });

  it("o popup carrega o script no head, antes do conteúdo", () => {
    const html = readFileSync(resolve("src/popup.html"), "utf8");
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head).toContain('<script src="scripts/view-mode.js"></script>');
  });
});
