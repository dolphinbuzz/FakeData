import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const script = readFileSync(resolve("src/scripts/view-mode.js"), "utf8");

// Executa o script clássico como o navegador faria, com a URL informada.
function runWithUrl(search) {
  window.history.replaceState(null, "", `/src/popup.html${search}`);
  delete document.documentElement.dataset.view;
  new Function(script)();
  return document.documentElement.dataset.view;
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
  delete document.documentElement.dataset.view;
});

describe("view-mode", () => {
  it("marca o painel lateral e a aba pelo parâmetro view", () => {
    expect(runWithUrl("?view=sidepanel")).toBe("sidepanel");
    expect(runWithUrl("?view=tab")).toBe("tab");
  });

  it("usa popup quando não há parâmetro ou ele é desconhecido", () => {
    expect(runWithUrl("")).toBe("popup");
    expect(runWithUrl("?view=qualquer")).toBe("popup");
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
