// Integração da aba Acessibilidade no popup.html real: navegação, aviso da faixa do Chrome,
// análise com e sem o leitor, filtros, detalhe, Localizar, exportações, relatórios salvos,
// "a página mudou", erros do depurador e o cartão do popup.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { answerConfirm, confirmTexts, isConfirmOpen } from "./helpers/confirm-dialog.js";
import { findMissingQaSelectors, qa, qaAll } from "./helpers/qa-selector.js";
import { ACTIONS } from "../src/scripts/messages.js";
import { REPORTS_INDEX_KEY } from "../src/scripts/services/a11y-reports-repository.js";
import { secretVariants } from "../src/scripts/domain/a11y-field-values.js";

// A primeira importação do app.js (fria) passa de 5 s com a máquina carregada.
vi.setConfig({ testTimeout: 20000 });

const PAGE = "https://loja.test/cadastro?token=1";
let appUtils;
let chromeMock;
let downloads;

const node = (selector) => ({ selector, html: `<x ${selector}>`, summary: "Corrija isto", label: "" });
const ACCESSIBILITY_RESULT = {
  page: { title: "Crie sua conta", url: PAGE },
  axeVersion: "4.14.1",
  durationMs: 40,
  rules: [
    { id: "button-name", tags: ["wcag2a", "wcag412"], outcome: "violation" },
    { id: "region", tags: ["best-practice"], outcome: "violation" },
    { id: "color-contrast-enhanced", tags: ["wcag2aaa", "wcag146"], outcome: "violation" }
  ],
  results: [
    { ruleId: "button-name", source: "axe-core", outcome: "violation", impact: "critical", tags: ["wcag2a", "wcag412"], help: "", description: "", nodes: [node("#olho")] },
    { ruleId: "region", source: "axe-core", outcome: "violation", impact: "moderate", tags: ["best-practice"], help: "", description: "", nodes: [node("#cookies")] },
    { ruleId: "color-contrast-enhanced", source: "axe-core", outcome: "violation", impact: "serious", tags: ["wcag2aaa", "wcag146"], help: "", description: "", nodes: [node("#ajuda")] },
    { ruleId: "fakedata-placeholder-label", source: "FakeData", outcome: "violation", impact: "moderate", tags: ["wcag2a", "wcag332"], help: "", description: "", nodes: [node("#cpf")] }
  ],
  selectorsByPath: { "1.0": "#olho" },
  tabOrder: [{ path: "1.0", selector: "#olho", label: "", tag: "button" }]
};
const AX_TREE = {
  nodes: [
    { nodeId: "1", role: { value: "RootWebArea" }, childIds: ["2"], backendDOMNodeId: 1 },
    { nodeId: "2", role: { value: "button" }, name: { value: "" }, childIds: [], backendDOMNodeId: 4 }
  ]
};
const DOM_DOCUMENT = {
  root: { nodeType: 9, children: [{ nodeType: 1, backendNodeId: 2, children: [
    { nodeType: 1, backendNodeId: 3, children: [] },
    { nodeType: 1, backendNodeId: 5, children: [{ nodeType: 1, backendNodeId: 4, children: [] }] }
  ] }] }
};

async function settle(rounds = 12) {
  for (let index = 0; index < rounds; index += 1) await nextTick();
}

async function setup({ storage = {}, session = null, windowType = "sidepanel", url, ...mockOptions } = {}) {
  chromeMock = createChromeMock({
    windowType,
    activeTab: { id: 10, url: PAGE, title: "Crie sua conta", active: true },
    accessibilityResult: ACCESSIBILITY_RESULT,
    axTree: AX_TREE,
    domDocument: DOM_DOCUMENT,
    ...mockOptions
  });
  chromeMock.__testUtils.setStorageData(storage);
  if (session) chromeMock.__testUtils.setSessionData(session);
  createPopupDOM(url ? { url } : {});
  downloads = [];
  URL.createObjectURL = vi.fn((blob) => {
    downloads.push({ blob });
    return "blob:a11y";
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(window.HTMLAnchorElement.prototype, "click").mockImplementation(function register() {
    downloads[downloads.length - 1].filename = this.download;
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  appUtils = await loadApp(chromeMock);
  await settle();
}

async function openTab() {
  qa("app-tab-accessibility").click();
  await settle();
}

async function analyze({ withReader = true, confirmNotice = true } = {}) {
  await openTab();
  qa(withReader ? "accessibility-button-analyze" : "accessibility-button-analyze-rules").click();
  await settle();
  if (withReader && confirmNotice && !qa("accessibility-panel-notice").hidden) {
    qa("accessibility-button-confirm-analyze").click();
    await settle(20);
  }
  await settle(20);
}

const issueTitles = () => qaAll("accessibility-list-issues-critical")
  .concat(qaAll("accessibility-list-issues-serious"), qaAll("accessibility-list-issues-moderate"))
  .flatMap((list) => [...list.querySelectorAll(".a11y-issue-title")].map((title) => title.textContent));
const visibleIssueTitles = () => [...document.querySelectorAll("#a11y-issues .a11y-issue-title")].map((title) => title.textContent);

afterEach(() => appUtils && appUtils.cleanup());

describe("aba Acessibilidade: navegação", () => {
  it("é a terceira aba principal e abre o painel com página e nível", async () => {
    await setup();
    const tabs = [...document.querySelectorAll(".app-tabs .app-tab")].map((tab) => tab.textContent.trim());
    expect(tabs).toEqual(["Mapear campos", "Gerar dados", "Acessibilidade", "Performance"]);
    await openTab();
    expect(qa("app-panel-accessibility").hidden).toBe(false);
    expect(qa("app-panel-mapping").hidden).toBe(true);
    expect(qa("app-tab-accessibility").getAttribute("aria-selected")).toBe("true");
    const levels = [...qa("accessibility-select-level").options].map((option) => option.textContent);
    expect(levels).toHaveLength(9);
    expect(qa("accessibility-select-level").value).toBe("wcag21aa");
    expect(qa("accessibility-select-page").value).toBe("10");
    expect(qa("accessibility-panel-empty-state").hidden).toBe(false);
  });

  it("setas, Home e End andam entre as abas principais", async () => {
    await setup();
    const mapping = qa("app-tab-mapping");
    mapping.focus();
    mapping.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(document.activeElement).toBe(qa("app-tab-performance"));
    expect(qa("app-panel-performance").hidden).toBe(false);
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(document.activeElement).toBe(qa("app-tab-accessibility"));
    expect(qa("app-panel-accessibility").hidden).toBe(false);
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    expect(document.activeElement).toBe(mapping);
    mapping.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(document.activeElement).toBe(qa("app-tab-performance"));
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).toBe(mapping);
    mapping.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    expect(document.activeElement).toBe(mapping);
  });

  it("lembra o nível escolhido", async () => {
    await setup({ storage: { "fakedata-a11y-level": "wcag22aa" } });
    expect(qa("accessibility-select-level").value).toBe("wcag22aa");
    qa("accessibility-select-level").value = "wcag20aaa";
    qa("accessibility-select-level").dispatchEvent(new Event("change"));
    expect(appUtils.getStorageData()["fakedata-a11y-level"]).toBe("wcag20aaa");
  });

  it("abre direto na aba quando a URL pede (?tab=accessibility)", async () => {
    await setup({ windowType: "normal", url: "https://extension.test/src/popup.html?view=tab&tab=accessibility" });
    expect(qa("app-panel-accessibility").hidden).toBe(false);
  });

  it("abre direto na aba quando o popup pediu o painel lateral (storage.session)", async () => {
    await setup({ session: { "fakedata-open-tab": "accessibility" } });
    expect(qa("app-panel-accessibility").hidden).toBe(false);
    expect(chromeMock.__testUtils.getSessionData()["fakedata-open-tab"]).toBeUndefined();
  });

  it("sem página HTTP aberta, explica o que fazer", async () => {
    await setup({ openTabs: [] });
    await openTab();
    qa("accessibility-button-analyze").click();
    await settle();
    expect(qa("accessibility-panel-error").hidden).toBe(false);
    expect(qa("accessibility-text-error-title").textContent).toBe("Nenhuma página para analisar");
    expect(qa("accessibility-button-rules-only").hidden).toBe(true);
  });
});

describe("aba Acessibilidade: análise com o leitor", () => {
  it("antes da primeira análise mostra o aviso da faixa amarela e só depois conecta", async () => {
    await setup();
    await openTab();
    qa("accessibility-button-analyze").click();
    await settle();
    expect(qa("accessibility-panel-notice").hidden).toBe(false);
    expect(qa("accessibility-panel-notice").textContent).toContain("“FakeData” começou a depurar este navegador");
    expect(chromeMock.debugger.attach).not.toHaveBeenCalled();
    qa("accessibility-button-confirm-analyze").click();
    await settle(30);
    expect(chromeMock.debugger.attach).toHaveBeenCalledTimes(1);
    expect(chromeMock.__testUtils.isDebuggerAttached(10)).toBe(false);
    expect(appUtils.getStorageData()["fakedata-a11y-notice-seen"]).toBe(true);
    expect(qa("accessibility-panel-results").hidden).toBe(false);
  });

  it("depois do aviso visto, analisa direto", async () => {
    await setup({ storage: { "fakedata-a11y-notice-seen": true } });
    await analyze({ confirmNotice: false });
    expect(qa("accessibility-panel-notice").hidden).toBe(true);
    expect(qa("accessibility-panel-results").hidden).toBe(false);
  });

  it("mostra a contagem, os grupos por gravidade e o status sem rede", async () => {
    await setup();
    await analyze();
    expect(qa("accessibility-text-count").textContent).toBe("3 problemas em 3 elementos");
    expect(qa("accessibility-text-status").textContent).toContain("Nada saiu do seu navegador.");
    expect(issueTitles()).toEqual(["Botão sem nome", "Rótulo só no placeholder", "Conteúdo fora das regiões"]);
    expect(findMissingQaSelectors(qa("app-panel-accessibility"))).toEqual([]);
  });

  it("filtra por gravidade, por boa prática e pelo nível", async () => {
    await setup();
    await analyze();
    qa("accessibility-filter-critical").click();
    expect(visibleIssueTitles()).not.toContain("Botão sem nome");
    expect(document.activeElement).toBe(qa("accessibility-filter-critical"));
    expect(qa("accessibility-filter-critical").getAttribute("aria-pressed")).toBe("false");
    qa("accessibility-filter-critical").click();

    qa("accessibility-filter-best-practice").click();
    expect(visibleIssueTitles()).not.toContain("Conteúdo fora das regiões");
    expect(qa("accessibility-text-count").textContent).toBe("2 problemas em 2 elementos");
    qa("accessibility-filter-best-practice").click();

    qa("accessibility-select-level").value = "wcag21aaa";
    qa("accessibility-select-level").dispatchEvent(new Event("change"));
    expect(visibleIssueTitles()).toContain("Contraste abaixo do nível AAA");
  });

  it("sem nenhum filtro marcado, diz que nada combina", async () => {
    await setup();
    await analyze();
    ["critical", "moderate"].forEach((id) => qa(`accessibility-filter-${id}`).click());
    expect(qa("accessibility-text-no-matches")).not.toBe(null);
  });

  it("detalhe com como corrigir, Localizar e Copiar seletor; Voltar devolve o foco", async () => {
    await setup();
    await analyze();
    qa("accessibility-item-button-details-button-name").click();
    await settle();
    const detail = qa("accessibility-panel-detail");
    expect(detail.textContent).toContain("WCAG 4.1.2 Nome, função, valor (A)");
    expect(detail.textContent).toContain("Dê um nome ao botão");
    expect(detail.textContent).toContain("O leitor diz:");
    expect(document.activeElement.id).toBe("a11y-detail-title");

    qa("accessibility-item-button-locate", detail).click();
    await settle();
    const sent = appUtils.getSentMessages().filter((item) => item.message.action === ACTIONS.HIGHLIGHT_FIELD);
    expect(sent.at(-1)).toEqual({ tabId: 10, message: { action: ACTIONS.HIGHLIGHT_FIELD, selector: "#olho" } });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(qa("accessibility-text-live").textContent).toBe("Destacado na página com o marca-texto.");

    qa("accessibility-item-button-copy-selector", detail).click();
    await settle();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("#olho");

    qa("accessibility-button-back").click();
    expect(document.activeElement).toBe(qa("accessibility-item-button-details-button-name"));
  });

  it("elemento que sumiu da página avisa em vez de destacar", async () => {
    await setup({ sendMessageResponses: { [ACTIONS.ACCESSIBILITY_ANALYZE]: { result: ACCESSIBILITY_RESULT }, [ACTIONS.HIGHLIGHT_FIELD]: { highlighted: false } } });
    await analyze();
    qa("accessibility-item-button-details-button-name").click();
    qa("accessibility-item-button-locate").click();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(qa("accessibility-text-live").textContent).toContain("Não achei esse elemento");
  });

  it("“O que o leitor diz” mostra a ordem de leitura e a do Tab, com o filtro de problemas", async () => {
    await setup();
    await analyze();
    qa("accessibility-tab-reader").click();
    expect(qa("accessibility-panel-reader").hidden).toBe(false);
    const reading = qa("accessibility-list-reading-order");
    expect(reading.textContent).toContain("botão");
    expect(reading.textContent).toContain("Botão sem nome");
    qa("accessibility-option-order-tab").click();
    expect(qa("accessibility-option-order-tab").getAttribute("aria-pressed")).toBe("true");
    const only = qa("accessibility-checkbox-only-problems");
    only.checked = true;
    only.dispatchEvent(new Event("change", { bubbles: true }));
    expect(qa("accessibility-list-reading-order").querySelectorAll("li")).toHaveLength(1);
    qa("accessibility-tab-reader").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(document.activeElement).toBe(qa("accessibility-tab-issues"));
  });

  it("Parar análise desconecta do depurador e volta ao início", async () => {
    await setup({ storage: { "fakedata-a11y-notice-seen": true } });
    chromeMock.debugger.sendCommand.mockImplementationOnce(() => {});
    await openTab();
    qa("accessibility-button-analyze").click();
    await settle();
    expect(qa("accessibility-panel-progress").hidden).toBe(false);
    expect(qa("accessibility-list-steps").textContent).toContain("Conectado ao depurador desta aba");
    qa("accessibility-button-stop").click();
    await settle();
    expect(chromeMock.__testUtils.isDebuggerAttached(10)).toBe(false);
    expect(qa("accessibility-panel-empty-state").hidden).toBe(false);
  });

  it("Cancelar na faixa do Chrome vira “Análise interrompida”, com a opção de seguir só com as regras", async () => {
    await setup({ storage: { "fakedata-a11y-notice-seen": true } });
    chromeMock.debugger.sendCommand.mockImplementationOnce(() => chromeMock.__testUtils.emitDebuggerDetach(10, "canceled_by_user"));
    await analyze({ confirmNotice: false });
    expect(qa("accessibility-text-error-title").textContent).toBe("Análise interrompida");
    expect(qa("accessibility-button-rules-only").hidden).toBe(false);
    qa("accessibility-button-rules-only").click();
    await settle(30);
    expect(qa("accessibility-panel-results").hidden).toBe(false);
    expect(qa("accessibility-text-status").textContent).toContain("só com as regras WCAG");
  });

  it("falha ao conectar (DevTools aberto) mostra a mensagem do Chrome e a alternativa", async () => {
    await setup({ storage: { "fakedata-a11y-notice-seen": true }, debuggerAttachError: "Another debugger is already attached" });
    await analyze({ confirmNotice: false });
    expect(qa("accessibility-text-error-title").textContent).toBe("Não deu para conectar ao depurador");
    expect(qa("accessibility-panel-error").textContent).toContain("Another debugger is already attached");
    qa("accessibility-button-retry").click();
    await settle(30);
    expect(chromeMock.debugger.attach).toHaveBeenCalledTimes(2);
  });

  it("extensão não recarregada (sem chrome.debugger): pede para recarregar, sem culpar a página", async () => {
    await setup({ storage: { "fakedata-a11y-notice-seen": true } });
    delete chromeMock.debugger;
    await analyze({ confirmNotice: false });
    expect(qa("accessibility-text-error-title").textContent).toBe("Recarregue a extensão");
    expect(qa("accessibility-panel-error").textContent).toContain("chrome://extensions");
    expect(qa("accessibility-panel-error").textContent).not.toContain("Cannot read properties");
    expect(qa("accessibility-button-rules-only").hidden).toBe(true);
  });

  it("avisa quando a página muda depois da análise, sem analisar sozinha", async () => {
    await setup();
    await analyze();
    const realNow = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(realNow + 5000);
    appUtils.getAppMessageListener()({ action: ACTIONS.PAGE_CONTENT_CHANGED, changeType: "dom", url: PAGE }, { tab: { id: 10, url: PAGE } });
    expect(qa("accessibility-bar-stale").hidden).toBe(false);
    expect(qa("accessibility-bar-stale").textContent).toContain("A página mudou desde a análise");
    expect(chromeMock.debugger.attach).toHaveBeenCalledTimes(1);
  });

  it("mudança logo depois da análise (a própria injeção) não conta", async () => {
    await setup();
    await analyze();
    appUtils.getAppMessageListener()({ action: ACTIONS.PAGE_CONTENT_CHANGED, changeType: "dom", url: PAGE }, { tab: { id: 10, url: PAGE } });
    expect(qa("accessibility-bar-stale").hidden).toBe(true);
  });
});

describe("aba Acessibilidade: só as regras WCAG", () => {
  it("não usa o depurador e explica por que não há leitor", async () => {
    await setup();
    await analyze({ withReader: false });
    expect(chromeMock.debugger.attach).not.toHaveBeenCalled();
    qa("accessibility-tab-reader").click();
    expect(qa("accessibility-panel-reader-unavailable")).not.toBe(null);
    qa("accessibility-button-analyze-reader").click();
    await settle();
    expect(qa("accessibility-panel-notice").hidden).toBe(false);
  });

  it("página bloqueada (chrome://) mostra o erro sem a alternativa", async () => {
    await setup({ scriptingExecuteScript: false });
    await analyze({ withReader: false });
    expect(qa("accessibility-text-error-title").textContent).toBe("Esta página não pode ser analisada");
    expect(qa("accessibility-button-rules-only").hidden).toBe(true);
  });

  it("página sem problemas lembra que regra automática não é teste completo", async () => {
    await setup({ accessibilityResult: { ...ACCESSIBILITY_RESULT, results: [] } });
    await analyze({ withReader: false });
    expect(qa("accessibility-panel-no-issues").textContent).toContain("Isso não garante que a página é acessível");
  });
});

describe("aba Acessibilidade: exportar", () => {
  it("exporta Markdown, CSV, JSON e HTML e copia o resumo", async () => {
    await setup();
    await analyze();
    for (const format of ["markdown", "csv", "json", "html"]) qa(`accessibility-menuitem-export-${format}`).click();
    expect(downloads.map((item) => item.filename)).toEqual([
      expect.stringMatching(/^acessibilidade-loja-test-\d{4}-\d{2}-\d{2}-\d{4}\.md$/),
      expect.stringMatching(/\.csv$/),
      expect.stringMatching(/\.json$/),
      expect.stringMatching(/\.html$/)
    ]);
    const html = await downloads[3].blob.text();
    expect(html).toContain("default-src 'none'");
    const json = JSON.parse(await downloads[2].blob.text());
    expect(json.page.url).toBe("https://loja.test/cadastro");
    qa("accessibility-menuitem-copy-summary").click();
    await settle();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining("**Acessibilidade: Crie sua conta**"));
  });
});

describe("aba Acessibilidade: relatórios salvos", () => {
  it("salva, lista, abre e exclui com confirmação", async () => {
    await setup();
    await analyze();
    qa("accessibility-button-save").click();
    await settle();
    expect(appUtils.getStorageData()[REPORTS_INDEX_KEY]).toHaveLength(1);
    expect(qa("accessibility-button-saved-reports").textContent).toContain("1");

    qa("accessibility-button-saved-reports").click();
    await settle();
    expect(qa("accessibility-panel-saved").hidden).toBe(false);
    const [entry] = appUtils.getStorageData()[REPORTS_INDEX_KEY];
    const item = qa(`accessibility-item-saved-${entry.id.replace(/[^a-z0-9]+/g, "-")}`);
    expect(item.textContent).toContain("Crie sua conta");
    expect(item.textContent).toContain("https://loja.test/cadastro");
    expect(item.textContent).toContain("WCAG 2.1 AA");

    item.querySelector("[data-a11y-open-saved]").click();
    await settle();
    expect(qa("accessibility-bar-saved").hidden).toBe(false);
    expect(qa("accessibility-button-save").hidden).toBe(true);
    qa("accessibility-menuitem-export-json").click();
    expect(downloads).toHaveLength(1);

    qa("accessibility-button-saved-reports").click();
    await settle();
    qa(`accessibility-item-saved-${entry.id.replace(/[^a-z0-9]+/g, "-")}`).querySelector("[data-a11y-delete-saved]").click();
    await settle();
    expect(isConfirmOpen()).toBe(true);
    expect(confirmTexts().title).toBe("Excluir relatório?");
    await answerConfirm(true);
    await settle();
    expect(appUtils.getStorageData()[REPORTS_INDEX_KEY]).toEqual([]);
    expect(qa("accessibility-text-saved-empty")).not.toBe(null);

    qa("accessibility-button-saved-back").click();
    expect(qa("accessibility-panel-results").hidden).toBe(false);
    expect(qa("accessibility-bar-saved").hidden).toBe(true);
  });

  it("cancelar a exclusão mantém o relatório", async () => {
    await setup();
    await analyze();
    qa("accessibility-button-save").click();
    await settle();
    qa("accessibility-button-saved-reports").click();
    await settle();
    document.querySelector("[data-a11y-delete-saved]").click();
    await settle();
    await answerConfirm(false);
    expect(appUtils.getStorageData()[REPORTS_INDEX_KEY]).toHaveLength(1);
  });

  it("fechar o relatório salvo volta para a análise atual", async () => {
    await setup();
    await analyze();
    qa("accessibility-button-save").click();
    await settle();
    qa("accessibility-button-saved-reports").click();
    await settle();
    document.querySelector("[data-a11y-open-saved]").click();
    await settle();
    qa("accessibility-button-close-saved").click();
    expect(qa("accessibility-bar-saved").hidden).toBe(true);
    expect(qa("accessibility-button-save").hidden).toBe(false);
  });

  it("avisa no limite de relatórios e não grava", async () => {
    await setup({ storage: { [REPORTS_INDEX_KEY]: Array.from({ length: 20 }, (_, i) => ({ id: `r${i}`, title: "x", url: "u", counts: {}, issues: 0 })) } });
    await analyze();
    qa("accessibility-button-save").click();
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(qa("accessibility-text-live").textContent).toContain("limite de 20 relatórios");
    expect(appUtils.getStorageData()[REPORTS_INDEX_KEY]).toHaveLength(20);
    qa("accessibility-button-saved-reports").click();
    await settle();
    expect(qa("accessibility-text-saved-note").textContent).toContain("Você chegou ao limite");
  });

  it("erro do storage ao salvar aparece para a pessoa", async () => {
    await setup({ storageLocalError: "QUOTA_BYTES quota exceeded" });
    await analyze({ withReader: false });
    qa("accessibility-button-save").click();
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(qa("accessibility-text-live").textContent).toContain("Não deu para salvar o relatório");
  });
});

describe("aba Acessibilidade: popup", () => {
  it("mostra a aba com o cartão que leva ao painel lateral", async () => {
    await setup({ windowType: "popup" });
    expect(qa("app-tab-accessibility").hidden).toBe(false);
    expect(qa("app-tab-generator").hidden).toBe(true);
    await openTab();
    expect(qa("accessibility-panel-popup").hidden).toBe(false);
    expect(document.querySelector("#a11y-main").hidden).toBe(true);
    const close = vi.spyOn(window, "close").mockImplementation(() => {});
    qa("accessibility-button-open-sidepanel").click();
    expect(chromeMock.sidePanel.open).toHaveBeenCalled();
    expect(chromeMock.__testUtils.getSessionData()["fakedata-open-tab"]).toBe("accessibility");
    expect(close).toHaveBeenCalled();
    qa("accessibility-button-open-tab").click();
    expect(chromeMock.tabs.create).toHaveBeenCalledWith({ url: "chrome-extension://test/src/popup.html?view=tab&tab=accessibility" }, expect.any(Function));
  });
});

describe("aba Acessibilidade: nome do botão de relatórios salvos", () => {
  it("o nome acessível contém o texto visível (WCAG 2.5.3)", async () => {
    await setup();
    const button = qa("accessibility-button-saved-reports");
    expect(button.hasAttribute("aria-label")).toBe(false);
    expect(button.textContent.replace(/\s+/g, " ").trim()).toBe("Relatórios salvos 0 de 20");
  });
});

describe("aba Acessibilidade: página da extensão fechada no meio da análise", () => {
  it("desconecta o depurador no pagehide", async () => {
    await setup({ storage: { "fakedata-a11y-notice-seen": true } });
    chromeMock.debugger.sendCommand.mockImplementationOnce(() => {});
    await openTab();
    qa("accessibility-button-analyze").click();
    await settle();
    expect(chromeMock.__testUtils.isDebuggerAttached(10)).toBe(true);
    window.dispatchEvent(new window.Event("pagehide"));
    await settle();
    expect(chromeMock.__testUtils.isDebuggerAttached(10)).toBe(false);
  });

  it("pagehide sem análise em andamento não mexe no depurador", async () => {
    await setup();
    window.dispatchEvent(new window.Event("pagehide"));
    expect(chromeMock.debugger.detach).not.toHaveBeenCalled();
  });
});

describe("aba Acessibilidade: limite total dos relatórios salvos", () => {
  it("avisa quando a soma dos relatórios passaria de 4 MB e não grava", async () => {
    const heavy = Array.from({ length: 9 }, (_, i) => ({ id: `r${i}`, title: "x", url: "u", counts: {}, issues: 0, bytes: 500 * 1024 }));
    await setup({ storage: { [REPORTS_INDEX_KEY]: heavy } });
    await analyze({ withReader: false });
    qa("accessibility-button-save").click();
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(qa("accessibility-text-live").textContent).toContain("4 MB");
    expect(appUtils.getStorageData()[REPORTS_INDEX_KEY]).toHaveLength(9);
    qa("accessibility-button-saved-reports").click();
    await settle();
    expect(qa("accessibility-text-saved-note").textContent).toContain("de 4 MB");
  });
});

describe("aba Acessibilidade: aviso visível ao salvar", () => {
  it("diz na tela que o relatório guarda textos da página", async () => {
    await setup();
    await analyze({ withReader: false });
    expect(qa("accessibility-text-save-status").hidden).toBe(true);
    qa("accessibility-button-save").click();
    await settle();
    const notice = qa("accessibility-text-save-status");
    expect(notice.hidden).toBe(false);
    expect(notice.textContent).toContain("Relatório salvo");
    expect(notice.textContent).toContain("guarda textos da página analisada");
  });
});

describe("aba Acessibilidade: nenhum valor de campo em nenhuma saída", () => {
  const CANARY_TREE = {
    nodes: [
      { nodeId: "1", role: { value: "RootWebArea" }, childIds: ["2", "3", "4", "6"], backendDOMNodeId: 1 },
      { nodeId: "2", role: { value: "radio" }, name: { value: "Outra CANARIO-OUTRA" }, childIds: [], backendDOMNodeId: 4 },
      { nodeId: "3", role: { value: "textbox" }, name: { value: "" }, value: { value: "CANARIO-OUTRA" }, childIds: [], backendDOMNodeId: 6 },
      { nodeId: "4", role: { value: "heading" }, name: { value: "Busca CANARIO-H2" }, childIds: ["5"], backendDOMNodeId: 7 },
      { nodeId: "5", role: { value: "searchbox" }, name: { value: "" }, value: { value: "CANARIO-H2" }, childIds: [] },
      { nodeId: "6", role: { value: "button" }, name: { value: "Senha •••••• ok" }, childIds: ["7"], backendDOMNodeId: 8 },
      { nodeId: "7", role: { value: "textbox" }, name: { value: "" }, value: { value: "••••••" }, childIds: [] }
    ]
  };

  it("relatório salvo, exportações e resumo saem sem os canários", async () => {
    // A página manda os valores atuais dos campos (fonte única); a árvore traz os nomes com eles.
    const accessibilityResult = { ...ACCESSIBILITY_RESULT, secrets: secretVariants([{ type: "text", value: "CANARIO-OUTRA" }, { type: "search", value: "CANARIO-H2" }]) };
    await setup({ storage: { "fakedata-a11y-notice-seen": true }, axTree: CANARY_TREE, accessibilityResult });
    await analyze({ confirmNotice: false });
    qa("accessibility-tab-reader").click();
    expect(qa("accessibility-list-reading-order").textContent).toContain("Outra ***");
    for (const format of ["markdown", "csv", "json", "html"]) qa(`accessibility-menuitem-export-${format}`).click();
    qa("accessibility-menuitem-copy-summary").click();
    qa("accessibility-button-save").click();
    await settle();
    const outputs = [
      ...(await Promise.all(downloads.map((item) => item.blob.text()))),
      ...navigator.clipboard.writeText.mock.calls.map(([text]) => text),
      JSON.stringify(appUtils.getStorageData()),
      document.querySelector("#accessibility-panel").textContent
    ];
    expect(downloads).toHaveLength(4);
    outputs.forEach((text) => {
      expect(text).not.toMatch(/CANARIO/);
      expect(text).not.toMatch(/•/);
    });
    expect(outputs[2]).toContain("Outra ***");
  });
});

// Um caso por linha da 3ª auditoria (B1 e B2). Cada um traz o valor como a página lê
// (entries, que viram a lista de segredos pelo mesmo secretVariants da página) e a forma em
// que ele vazava (leak): no nome da árvore do Chrome, no rótulo, no trecho e na ordem do Tab.
describe("aba Acessibilidade: cada caso da auditoria sai limpo em todas as saídas", () => {
  const CASES = [
    ["B1 número digitado (a árvore traz o float32)", [{ type: "number", value: "12345678909" }], "12345678848"],
    ["B1 número decimal (vírgula do pt-BR)", [{ type: "number", value: "1234.56" }], "1234,56"],
    ["B1 número de 8 dígitos", [{ type: "number", value: "12345678" }], "12345678"],
    ["B1 faixa alta em notação científica", [{ type: "range", value: "1e21" }], "1e+21"],
    ["B1 select múltiplo", [{ type: "option", value: "azul" }, { type: "option", value: "Azul Royal" }], "Azul Royal"],
    ["B1 select com size > 1", [{ type: "option", value: "op-2" }, { type: "option", value: "Opção da lista" }], "Opção da lista"],
    ["B1 campo display:none/hidden/aria-hidden citado por aria-labelledby", [{ type: "text", value: "Valor oculto citado" }], "Valor oculto citado"],
    ["B1 meter com aria-valuetext", [{ type: "text", value: "Setenta e três por cento" }, { type: "number", value: "73" }], "Setenta e três por cento"],
    ["B1 role=slider com aria-valuetext", [{ type: "text", value: "Volume altíssimo" }, { type: "number", value: "42" }], "Volume altíssimo"],
    ["B2 atributo de vizinho igual ao valor (alt, title, aria-label, data-*)", [{ type: "text", value: "Valor do vizinho" }], "Valor do vizinho"],
    ["B2 contêiner com mais de 50 descendentes", [{ type: "text", value: "Valor no contêiner" }], "Valor no contêiner"],
    ["B2 rótulo (label) do nó", [{ type: "email", value: "maria@exemplo.com" }], "maria@exemplo.com"],
    ["B2 aria-label igual ao valor na ordem de leitura e do Tab", [{ type: "text", value: "Seletor espelhado" }], "Seletor espelhado"]
  ];

  function leakyResult(entries, leak) {
    const leakyNode = { selector: "#olho", html: `<div data-eco="${leak}" title="${leak}"><img alt="${leak}"></div>`, summary: "", label: `Rótulo ${leak}` };
    return {
      ...ACCESSIBILITY_RESULT,
      page: { title: `Olá ${leak}`, url: PAGE },
      results: ACCESSIBILITY_RESULT.results.map((result, index) => (index === 0 ? { ...result, nodes: [leakyNode] } : result)),
      tabOrder: [{ path: "1.0", selector: "#olho", label: `Tab ${leak}`, tag: "button" }],
      secrets: secretVariants(entries)
    };
  }

  const leakyTree = (leak) => ({
    nodes: [
      { nodeId: "1", role: { value: "RootWebArea" }, childIds: ["2", "3"], backendDOMNodeId: 1 },
      { nodeId: "2", role: { value: "button" }, name: { value: `Botão ${leak}` }, childIds: [], backendDOMNodeId: 4 },
      { nodeId: "3", role: { value: "StaticText" }, name: { value: `Você escolheu ${leak}.` }, childIds: [] }
    ]
  });

  async function allOutputs(withReader) {
    if (withReader) {
      qa("accessibility-tab-reader").click();
      const reading = qa("accessibility-list-reading-order").textContent;
      qa("accessibility-option-order-tab").click();
      const tab = qa("accessibility-list-reading-order").textContent;
      qa("accessibility-tab-issues").click();
      return { reading, tab };
    }
    return {};
  }

  for (const withReader of [true, false]) {
    it.each(CASES)(`${withReader ? "com" : "sem"} o leitor — %s`, async (_name, entries, leak) => {
      await setup({ storage: { "fakedata-a11y-notice-seen": true }, accessibilityResult: leakyResult(entries, leak), axTree: leakyTree(leak) });
      await analyze({ withReader, confirmNotice: false });
      const screens = await allOutputs(withReader);
      qa("accessibility-item-button-details-button-name").click();
      await settle();
      const detail = qa("accessibility-panel-detail").textContent;
      qa("accessibility-button-back").click();
      await settle();
      for (const format of ["markdown", "csv", "json", "html"]) qa(`accessibility-menuitem-export-${format}`).click();
      qa("accessibility-menuitem-copy-summary").click();
      qa("accessibility-button-save").click();
      await settle();
      expect(downloads).toHaveLength(4);
      const outputs = {
        ...screens,
        detail,
        panel: document.querySelector("#accessibility-panel").textContent,
        markdown: await downloads[0].blob.text(),
        csv: await downloads[1].blob.text(),
        json: await downloads[2].blob.text(),
        html: await downloads[3].blob.text(),
        summary: navigator.clipboard.writeText.mock.calls.map(([text]) => text).join("\n"),
        saved: JSON.stringify(appUtils.getStorageData())
      };
      Object.entries(outputs).forEach(([where, text]) => expect(text.toLowerCase(), where).not.toContain(leak.toLowerCase()));
      const json = JSON.parse(outputs.json);
      expect(JSON.stringify(json)).not.toContain("secrets");
      if (withReader) {
        expect(screens.reading).toContain("Botão ***");
        expect(screens.tab).toContain("Botão ***");
      }
      expect(detail).toContain("Rótulo ***");
    });
  }
});

describe("aba Acessibilidade: limpeza incompleta e axe que não rodou", () => {
  it("passou do teto: aviso na tela, ao salvar, ao exportar e no resumo", async () => {
    await setup({ storage: { "fakedata-a11y-notice-seen": true }, accessibilityResult: { ...ACCESSIBILITY_RESULT, secrets: [], cleaningComplete: false } });
    await analyze({ withReader: false });
    const warning = qa("accessibility-text-report-warning");
    expect(warning.hidden).toBe(false);
    expect(warning.textContent).toContain("limpeza dos valores ficou incompleta");
    qa("accessibility-menuitem-export-markdown").click();
    await settle();
    // O aviso entra na região viva 30 ms depois do clique (announce); settle() não garante esse tempo.
    await vi.waitFor(() => expect(qa("accessibility-text-live").textContent).toContain("limpeza dos valores ficou incompleta"));
    expect(await downloads[0].blob.text()).toContain("limpeza dos valores ficou incompleta");
    qa("accessibility-menuitem-copy-summary").click();
    await settle();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining("limpeza dos valores ficou incompleta"));
    qa("accessibility-button-save").click();
    await settle();
    expect(qa("accessibility-text-save-status").textContent).toContain("limpeza dos valores ficou incompleta");
  });

  it("dentro do teto e com o axe rodando, sem aviso", async () => {
    await setup({ storage: { "fakedata-a11y-notice-seen": true } });
    await analyze({ withReader: false });
    expect(qa("accessibility-text-report-warning").hidden).toBe(true);
  });

  it("axe-core quebrou na página: a tela diz que só as checagens do FakeData rodaram", async () => {
    await setup({ storage: { "fakedata-a11y-notice-seen": true }, accessibilityResult: { ...ACCESSIBILITY_RESULT, axeFailed: true } });
    await analyze({ withReader: false });
    expect(qa("accessibility-text-report-warning").textContent).toContain("o axe-core não conseguiu analisar esta página");
  });
});
