import { afterEach, describe, expect, it } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click } from "./helpers/interaction.js";

// Organização da aba Mapear campos: menus ⋯, painel de opções, contagem e barra fixa.
let appUtils;

async function setup({ scanFields = scannedFields, windowType = "tab" } = {}) {
  const chromeMock = createChromeMock({ scanFields, windowType });
  createPopupDOM();
  appUtils = await loadApp(chromeMock);
}

function keydown(element, key) {
  element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}

const $ = (selector) => document.querySelector(selector);

afterEach(() => {
  appUtils.cleanup();
});

describe("popup app - organização da aba Mapear campos", () => {
  it("abre e fecha o menu Mais pelo botão, atualizando aria-expanded", async () => {
    await setup();
    expect($("#more-actions-menu").hidden).toBe(true);

    click("#more-actions-button");
    expect($("#more-actions-menu").hidden).toBe(false);
    expect($("#more-actions-button").getAttribute("aria-expanded")).toBe("true");
    // O foco vai para o primeiro item visível.
    expect(document.activeElement).toBe($("#mark-all-button"));

    click("#more-actions-button");
    expect($("#more-actions-menu").hidden).toBe(true);
    expect($("#more-actions-button").getAttribute("aria-expanded")).toBe("false");
  });

  it("fecha o menu com Escape e devolve o foco ao botão", async () => {
    await setup();
    click("#more-actions-button");
    keydown($("#mark-all-button"), "Escape");
    expect($("#more-actions-menu").hidden).toBe(true);
    expect(document.activeElement).toBe($("#more-actions-button"));
  });

  it("navega pelos itens com as setas, voltando ao início no fim", async () => {
    await setup();
    click("#more-actions-button");
    const items = [...document.querySelectorAll('#more-actions-menu [role="menuitem"]')];
    keydown(items[0], "ArrowDown");
    expect(document.activeElement).toBe(items[1]);
    keydown(items[1], "ArrowUp");
    keydown(items[0], "ArrowUp");
    expect(document.activeElement).toBe(items.at(-1));
  });

  it("fecha o menu com clique fora dele", async () => {
    await setup();
    click("#mapping-options-button");
    expect($("#mapping-options-menu").hidden).toBe(false);
    click("#page-fields-status");
    expect($("#mapping-options-menu").hidden).toBe(true);
  });

  it("executa a ação do item e fecha o menu", async () => {
    await setup();
    await nextTick();
    click("#more-actions-button");
    click("#mark-all-button");
    await nextTick();
    expect($("#more-actions-menu").hidden).toBe(true);
    expect($("#mark-all-button span").textContent).toBe("Desmarcar todos");
    // O atalho continua visível ao lado do rótulo.
    expect($("#mark-all-button kbd").textContent).toBe("Alt+Shift+M");
  });

  it("guarda Renomear, Exportar, Importar e Excluir no menu do mapeamento", async () => {
    await setup();
    const items = [...document.querySelectorAll("#mapping-options-menu [role='menuitem']")].map((item) => item.id);
    expect(items).toEqual(["rename-mapping-button", "export-profiles-button", "import-profiles-button", "delete-mapping-button"]);
    expect($("#delete-mapping-button").classList.contains("danger-item")).toBe(true);
  });

  it("abre as opções de preenchimento pelo menu Mais e fecha pelo X", async () => {
    await setup();
    expect($("#fill-options-panel").hidden).toBe(true);
    click("#more-actions-button");
    click("#fill-options-button");
    expect($("#fill-options-panel").hidden).toBe(false);
    expect($("#more-actions-menu").hidden).toBe(true);
    expect($("#fill-options-panel").contains(document.activeElement)).toBe(true);
    // Intervalo, botões flutuantes e regras condicionais ficam no painel.
    for (const id of ["#fill-delay", "#floating-controls-toggle", "#conditional-rules"]) {
      expect($("#fill-options-panel").contains($(id))).toBe(true);
    }
    // Os templates de formulário foram removidos: nada deles resta no popup.
    expect(document.body.textContent).not.toMatch(/template/i);
    for (const id of ["#form-template-select", "#apply-template-button", "#apply-template-menu-button"]) {
      expect($(id)).toBeNull();
    }

    click("#close-fill-options-button");
    expect($("#fill-options-panel").hidden).toBe(true);
    expect(document.activeElement).toBe($("#more-actions-button"));
  });

  it("lista no menu ⋯ as opções da proposta, todas com ícone", async () => {
    await setup();
    const items = [...$("#more-actions-menu").querySelectorAll('[role="menuitem"]')];
    expect(items.map((item) => item.querySelector("span").textContent.trim())).toEqual([
      "Marcar todos",
      "Remapear todos",
      "Preenchimento condicional (JSON)…",
      "Desfazer preenchimento",
      "Copiar JSON dos seletores",
      "Opções de preenchimento…",
      "Atalhos de teclado"
    ]);
    expect(items.every((item) => item.querySelector("svg"))).toBe(true);
    const mappingItems = [...$("#mapping-options-menu").querySelectorAll('[role="menuitem"]')];
    expect(mappingItems.every((item) => item.querySelector("svg"))).toBe(true);
  });

  it.each([
    ["#conditional-rules-menu-button", "#conditional-rules"],
    ["#shortcuts-menu-button", "#shortcut-help"]
  ])("%s abre as opções de preenchimento já em %s", async (itemId, targetId) => {
    await setup();
    click("#more-actions-button");
    click(itemId);
    expect($("#fill-options-panel").hidden).toBe(false);
    expect($("#more-actions-menu").hidden).toBe(true);
    expect(document.activeElement).toBe($(targetId));
    // As regras condicionais ficam num bloco recolhível: ele precisa abrir.
    if (targetId === "#conditional-rules") expect($(".conditional-rules").open).toBe(true);
  });

  it("mostra quantos campos a página tem na barra da lista", async () => {
    await setup();
    await nextTick();
    expect($("#page-fields-count").textContent).toBe(`${scannedFields.length} campos`);
  });

  it("usa o singular com um campo e avisa quando não há campos", async () => {
    await setup({ scanFields: [scannedFields[0]] });
    await nextTick();
    expect($("#page-fields-count").textContent).toBe("1 campo");
    appUtils.cleanup();

    await setup({ scanFields: [] });
    await nextTick();
    expect($("#page-fields-count").textContent).toBe("Nenhum campo");
  });

  it("deixa Limpar, Salvar e Preencher todos na barra fixa depois da lista", async () => {
    await setup();
    const bar = $(".mapping-action-bar");
    expect([...bar.querySelectorAll("button")].map((button) => button.id))
      .toEqual(["clear-all-button", "save-mappings-button", "fill-all-button"]);
    expect($("#fill-all-button").classList.contains("primary")).toBe(true);
    // A barra vem depois da lista, para ficar presa no rodapé enquanto ela rola.
    expect($("#page-fields").compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("põe os créditos e o link de Privacidade dentro da barra, abaixo dos botões", async () => {
    await setup();
    const credits = $(".mapping-action-bar .bar-credits");
    expect(credits).not.toBeNull();
    expect(credits.textContent.replace(/\s+/g, " ").trim()).toBe("Feito para QAs Chrome & Edge Privacidade");
    expect(credits.querySelector("a").getAttribute("href")).toBe("privacy.html");
    expect($("#fill-all-button").compareDocumentPosition(credits) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // O rodapé solto continua existindo para as telas sem barra (Gerar dados, Testar seletor).
    expect($(".app-footer a").getAttribute("href")).toBe("privacy.html");
  });
});
