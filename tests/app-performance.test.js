// Integração da aba Performance no popup.html real: medir, progresso, Parar, resultado, INP ao
// vivo, exportações, medições salvas, comparação, erros, popup e privacidade das saídas.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM } from "./fixtures/dom-factory.js";
import { performanceSample } from "./fixtures/performance-sample.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { answerConfirm, confirmTexts, isConfirmOpen } from "./helpers/confirm-dialog.js";
import { findInvalidQaValues, findMissingQaSelectors, qa, qaAll } from "./helpers/qa-selector.js";
import { ACTIONS } from "../src/scripts/messages.js";
import { PERF_INDEX_KEY, perfReportKey } from "../src/scripts/services/perf-reports-repository.js";

vi.setConfig({ testTimeout: 20000 });

const PAGE = "https://loja.test/vitrine?token=CANARIO";
const TAB = { id: 10, url: PAGE, title: "Vitrine", active: true };
let appUtils;
let chromeMock;
let downloads;
let samples;
let typed;

async function settle(rounds = 25) {
  for (let index = 0; index < rounds; index += 1) await nextTick();
}

async function setup({ windowType = "sidepanel", url, session, storage, activeTab = TAB, ...options } = {}) {
  samples = options.samples || [performanceSample()];
  typed = options.typed || false;
  let reads = 0;
  chromeMock = createChromeMock({
    windowType, activeTab,
    executeScriptResult: (details) => {
      if (details.args.length === 1) return typed === "erro" ? undefined : { typed };
      const sample = samples[Math.min(reads, samples.length - 1)];
      reads += 1;
      return { sample };
    },
    ...options
  });
  if (storage) chromeMock.__testUtils.setStorageData(storage);
  if (session) chromeMock.__testUtils.setSessionData(session);
  createPopupDOM(url ? { url } : {});
  downloads = [];
  URL.createObjectURL = vi.fn((blob) => { downloads.push({ blob }); return "blob:perf"; });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(window.HTMLAnchorElement.prototype, "click").mockImplementation(function register() { downloads.at(-1).filename = this.download; });
  appUtils = await loadApp(chromeMock);
  await settle();
  chromeMock.__testUtils.clearSentMessages();
}

async function openTab() {
  qa("app-tab-performance").click();
  await settle();
}
async function click(name) {
  qa(name).click();
  await settle();
}
async function measure({ runs = "1", button = "performance-button-measure" } = {}) {
  await openTab();
  qa("performance-select-runs").value = runs;
  await click(button);
}
const text = (name) => qa(name).textContent.replace(/\s+/g, " ").trim();
const visibleView = () => ["empty-state", "progress", "error", "results", "saved", "compare"].filter((name) => !qa(`performance-panel-${name}`).hidden);
const announced = async () => { await new Promise((resolve) => { setTimeout(resolve, 40); }); return text("performance-text-live"); };

afterEach(() => appUtils && appUtils.cleanup());

describe("aba e tela inicial", () => {
  it("é a quarta aba, só com a parte Página, e recomenda 3 medições", async () => {
    await setup();
    await openTab();
    expect(qa("app-panel-performance").hidden).toBe(false);
    expect(visibleView()).toEqual(["empty-state"]);
    expect(qa("app-panel-performance").textContent).not.toMatch(/endpoint/i);
    expect(qa("performance-select-runs").value).toBe("3");
    expect([...qa("performance-select-runs").options].map((option) => option.value)).toEqual(["1", "3", "5", "10"]);
    expect(qa("performance-select-page").selectedOptions[0].textContent).toBe("Vitrine, loja.test");
    expect(qa("performance-panel-empty-state").textContent).toContain("Recarregar apaga o que você digitou");
  });

  it("nada roda na página sem um clique", async () => {
    await setup();
    chromeMock.scripting.executeScript.mockClear();
    await openTab();
    expect(chromeMock.scripting.executeScript).not.toHaveBeenCalled();
    expect(chromeMock.tabs.reload).not.toHaveBeenCalled();
  });

  it("abre direto pelo endereço e pelo pedido do popup", async () => {
    await setup({ url: "https://extension.test/src/popup.html?view=tab&tab=performance" });
    expect(qa("app-panel-performance").hidden).toBe(false);
    appUtils.cleanup();
    await setup({ session: { "fakedata-open-tab": "performance" } });
    expect(qa("app-panel-performance").hidden).toBe(false);
    expect(chromeMock.__testUtils.getSessionData()["fakedata-open-tab"]).toBeUndefined();
  });

  it("os atalhos do mapeamento continuam valendo com a aba aberta", async () => {
    await setup();
    await openTab();
    chromeMock.__testUtils.clearSentMessages();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "S", code: "KeyS", altKey: true, shiftKey: true, bubbles: true }));
    await settle();
    expect(chromeMock.__testUtils.getSentMessages().some(({ message }) => message.action === ACTIONS.SCAN_FIELDS)).toBe(true);
  });
});

describe("medir", () => {
  it("mostra cada medição e o resultado com a mediana", async () => {
    await setup({ samples: [4710, 4180, 4390].map((lcp) => performanceSample({ metrics: { lcp } })), completeReload: false });
    await measure({ runs: "3" });
    const complete = async () => {
      chromeMock.__testUtils.emitTabUpdated(10, { status: "loading" });
      chromeMock.__testUtils.emitTabUpdated(10, { status: "complete" });
      await settle();
    };
    expect(visibleView()).toEqual(["progress"]);
    expect(document.activeElement.textContent).toBe("Medindo a página");
    await complete();
    const steps = [...qa("performance-list-steps").children].map((item) => item.textContent);
    expect(steps).toEqual(["1ª medição: LCP em 4,71 s", "2ª medição: carregando a página", "3ª medição"]);
    expect(document.querySelector("#perf-meter").getAttribute("aria-valuenow")).toBe("1");
    await complete();
    await complete();
    expect(visibleView()).toEqual(["results"]);
    expect(text("performance-text-count")).toMatch(/^Mediana de 3 medições, às \d\d:\d\d$/);
    expect(text("performance-item-metric-lcp")).toContain("4,39 s");
    expect(text("performance-item-metric-lcp")).toContain("Ruim");
    expect(document.activeElement.textContent).toBe("A página demora a aparecer");
    expect(await announced()).toContain("Medição concluída");
    expect(qa("performance-summary-runs").textContent).toBe("Ver as 3 medições");
  });

  it("não escaneia nem mexe na página enquanto mede, e escaneia de novo no fim", async () => {
    await setup({ completeReload: false });
    await measure();
    chromeMock.__testUtils.clearSentMessages();
    chromeMock.tabs.onActivated.addListener.mock.calls.forEach(([listener]) => listener({ tabId: 10 }));
    await settle();
    expect(chromeMock.__testUtils.getSentMessages()).toEqual([]);
    chromeMock.__testUtils.emitTabUpdated(10, { status: "loading" });
    chromeMock.__testUtils.emitTabUpdated(10, { status: "complete" });
    await settle();
    expect(chromeMock.__testUtils.getSentMessages().some(({ message }) => message.action === ACTIONS.SCAN_FIELDS)).toBe(true);
  });

  it("com algo digitado, pergunta antes de recarregar; Cancelar não recarrega", async () => {
    await setup({ typed: true });
    await measure();
    expect(isConfirmOpen()).toBe(true);
    expect(confirmTexts().message).toContain("apaga o que você digitou");
    await answerConfirm(false);
    await settle();
    expect(chromeMock.tabs.reload).not.toHaveBeenCalled();
    await click("performance-button-measure");
    await answerConfirm(true);
    await settle();
    expect(chromeMock.tabs.reload).toHaveBeenCalledTimes(1);
  });

  it("se não dá para conferir, pergunta também", async () => {
    await setup({ typed: "erro" });
    await measure();
    expect(isConfirmOpen()).toBe(true);
    expect(confirmTexts().message).toContain("Não deu para conferir");
    expect(chromeMock.tabs.reload).not.toHaveBeenCalled();
  });

  it("Analisar sem recarregar usa o que já carregou, mesmo com simulação escolhida", async () => {
    await setup({ typed: true });
    await openTab();
    qa("performance-select-network").value = "3g";
    await click("performance-button-analyze");
    expect(isConfirmOpen()).toBe(false);
    expect(chromeMock.tabs.reload).not.toHaveBeenCalled();
    expect(chromeMock.debugger.attach).not.toHaveBeenCalled();
    expect(text("performance-text-count")).toContain("do carregamento que já aconteceu");
    expect(text("performance-text-conditions")).not.toContain("3G");
  });

  it("simulação só liga quando escolhida, com aviso da faixa, e desliga no fim", async () => {
    await setup();
    await measure();
    expect(chromeMock.debugger.attach).not.toHaveBeenCalled();
    await click("performance-button-results-back");
    qa("performance-select-network").value = "slow4g";
    qa("performance-select-cpu").value = "4";
    await click("performance-button-measure");
    expect(chromeMock.debugger.attach).toHaveBeenCalledTimes(1);
    expect(chromeMock.__testUtils.isDebuggerAttached(10)).toBe(false);
    expect(text("performance-text-conditions")).toContain("com rede 4G lento e processador 4 vezes mais lento");
  });

  it("Parar volta para a tela de antes e devolve a página ao normal", async () => {
    await setup({ completeReload: false });
    await openTab();
    qa("performance-select-cpu").value = "6";
    await measure();
    expect(document.querySelector("#perf-progress-banner").hidden).toBe(false);
    expect(chromeMock.__testUtils.isDebuggerAttached(10)).toBe(true);
    await click("performance-button-stop");
    expect(visibleView()).toEqual(["empty-state"]);
    expect(chromeMock.__testUtils.isDebuggerAttached(10)).toBe(false);
    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([]);
    expect(document.activeElement).toBe(qa("performance-button-measure"));
    expect(await announced()).toBe("Medição parada. A página voltou ao normal.");
  });

  it("fechar o painel no meio desliga tudo na hora", async () => {
    await setup({ completeReload: false });
    await openTab();
    qa("performance-select-network").value = "3g";
    await measure();
    window.dispatchEvent(new window.Event("pagehide"));
    expect(chromeMock.__testUtils.isDebuggerAttached(10)).toBe(false);
    expect(chromeMock.scripting.unregisterContentScripts).toHaveBeenCalled();
  });

  it("na aba da extensão, volta para o resultado depois de medir", async () => {
    await setup({ url: "https://extension.test/src/popup.html?view=tab" });
    document.documentElement.dataset.view = "tab";
    chromeMock.tabs.getCurrent.mockImplementation((callback) => callback({ id: 77 }));
    await measure();
    expect(chromeMock.tabs.update.mock.calls.map(([id]) => id)).toEqual([10, 77]);
    expect(document.querySelectorAll("#perf-result-body > div")).toHaveLength(2);
  });
});

describe("resultado", () => {
  it("INP: falta interagir até a pessoa clicar, depois aparece sozinho sem fechar o que está aberto", async () => {
    await setup();
    await measure();
    expect(text("performance-item-metric-inp")).toContain("Falta interagir");
    expect(text("performance-item-metric-inp")).not.toMatch(/\b0 ms/);
    const details = qaAll("performance-item-summary-finding-slow-script")[0].closest("details");
    details.open = true;
    chromeMock.__testUtils.getPorts().at(-1).emit({ inp: { value: 264, interactions: 1 } });
    expect(text("performance-item-metric-inp")).toContain("264 ms");
    expect(text("performance-item-metric-inp")).toContain("Precisa melhorar");
    expect(details.isConnected && details.open).toBe(true);
    expect(await announced()).toBe("INP de 264 ms.");
  });

  it("medir de novo desliga o acompanhamento anterior", async () => {
    await setup();
    await measure();
    const [first] = chromeMock.__testUtils.getPorts();
    await click("performance-button-again");
    expect(first.connected).toBe(false);
    expect(chromeMock.__testUtils.getPorts()).toHaveLength(2);
  });

  it.each(["performance-button-results-back", "performance-button-saved"])("sair do resultado (%s) desliga o acompanhamento", async (button) => {
    await setup();
    await measure();
    const [port] = chromeMock.__testUtils.getPorts();
    await click(button);
    expect(port.connected).toBe(false);
    if (button === "performance-button-saved") {
      await click("performance-button-saved-back");
      expect(text("performance-item-metric-inp")).not.toContain("aparece aqui na hora");
    }
  });

  it("Localizar e Copiar seletor usam o elemento do item", async () => {
    await setup();
    await measure();
    chromeMock.__testUtils.clearSentMessages();
    await click("performance-item-button-locate");
    expect(chromeMock.__testUtils.getSentMessages()[0]).toMatchObject({ tabId: 10, message: { action: ACTIONS.HIGHLIGHT_FIELD, selector: '[data-testid="hero-banner"]' } });
    expect(await announced()).toContain("Destacado");
    await click("performance-item-button-copy-selector");
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('[data-testid="hero-banner"]');
  });

  it("linha do tempo: setas, Home e End leem cada barra, e a tabela tem os mesmos valores", async () => {
    await setup();
    await measure();
    const plot = qa("performance-chart-timeline");
    const press = (key) => plot.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    expect(plot.tabIndex).toBe(0);
    press("ArrowRight");
    expect(text("performance-text-timeline-reading")).toBe("Servidor: 420 ms, de 0 ms a 420 ms.");
    expect(qa("performance-text-timeline-reading").getAttribute("aria-live")).toBe("polite");
    press("End");
    expect(text("performance-text-timeline-reading")).toBe("Tarefas longas: 390 ms, de 2,50 s a 2,89 s.");
    press("ArrowDown");
    expect(text("performance-text-timeline-reading")).toContain("Servidor");
    press("ArrowUp");
    expect(text("performance-text-timeline-reading")).toContain("Tarefas longas");
    press("Home");
    expect(text("performance-text-timeline-reading")).toContain("Servidor");
    expect(press("a")).toBe(true);
    const bars = plot.querySelectorAll("[data-perf-tip]");
    expect(qa("performance-panel-timeline").querySelectorAll("tbody tr")).toHaveLength(bars.length);
    bars[1].dispatchEvent(new window.MouseEvent("pointerover", { bubbles: true }));
    expect(text("performance-text-timeline-reading")).toContain("HTML");
    expect(qa("performance-text-timeline-reading").hasAttribute("aria-live")).toBe(false);
  });

  it("exporta nos quatro formatos e copia o resumo", async () => {
    await setup();
    await measure();
    for (const format of ["markdown", "csv", "json", "html"]) await click(`performance-menuitem-export-${format}`);
    expect(downloads.map((item) => item.filename.replace(/.*\./, ""))).toEqual(["md", "csv", "json", "html"]);
    expect(downloads[0].filename).toMatch(/^performance-loja-test-/);
    await click("performance-menuitem-copy-summary");
    expect(navigator.clipboard.writeText.mock.calls.at(-1)[0]).toContain("A página demora a aparecer");
  });

  it("texto vindo da página nunca vira HTML", async () => {
    const evil = performanceSample({ lcpElement: null, images: [], slowScripts: [{ url: "https://loja.test/<img src=x onerror=alert(1)>", inline: false, duration: 90 }] });
    await setup({ samples: [evil] });
    await measure();
    expect(document.querySelector("#perf-results img")).toBeNull();
  });

  it("todo controle tem qa-selector válido, também depois de salvar e comparar", async () => {
    await setup();
    await measure();
    await click("performance-button-save");
    await click("performance-button-saved");
    expect(findMissingQaSelectors(qa("app-panel-performance"))).toEqual([]);
    expect(findInvalidQaValues(qa("app-panel-performance"))).toEqual([]);
  });
});

describe("medições salvas e comparação", () => {
  async function saveTwo() {
    await setup({ samples: [performanceSample({ metrics: { lcp: 5120 } }), performanceSample({ metrics: { lcp: 4390 } })] });
    await measure();
    await click("performance-button-save");
    await click("performance-button-again");
    await click("performance-button-save");
  }

  it("salva, avisa o que guarda e conta", async () => {
    await setup();
    await measure();
    await click("performance-button-save");
    expect(text("performance-button-save")).toBe("Salvo");
    expect(text("performance-text-save-status")).toContain("Medição salva (1 de 20). Ela fica só neste navegador.");
    expect(document.querySelector("#perf-saved-count").textContent).toBe("1");
    const data = chromeMock.__testUtils.getStorageData();
    expect(data[perfReportKey(data[PERF_INDEX_KEY][0].id)].metrics.lcp).toBe(4390);
    // INP novo depois de salvar: a cópia salva ficou para trás, dá para salvar de novo.
    chromeMock.__testUtils.getPorts().at(-1).emit({ inp: { value: 90, interactions: 1 } });
    expect(text("performance-button-save")).toBe("Salvar");
    await click("performance-button-save");
    expect(chromeMock.__testUtils.getStorageData()[PERF_INDEX_KEY]).toHaveLength(1);
  });

  it("cota cheia aparece na tela", async () => {
    await setup({ storageLocalError: "QUOTA_BYTES" });
    await measure();
    await click("performance-button-save");
    expect(text("performance-text-save-status")).toContain("Não deu para salvar");
    expect(text("performance-button-save")).toBe("Salvar");
  });

  it("compara duas, com aviso quando não são exatamente duas", async () => {
    await saveTwo();
    await click("performance-button-saved");
    await click("performance-button-compare");
    expect(text("performance-text-saved-error")).toBe("Marque exatamente duas medições.");
    qa("performance-list-saved").querySelectorAll("input").forEach((input) => { input.checked = true; input.dispatchEvent(new window.Event("change", { bubbles: true })); });
    expect(text("performance-text-saved-error")).toBe("");
    await click("performance-button-compare");
    expect(visibleView()).toEqual(["compare"]);
    const row = [...qa("performance-item-comparison-lcp").children].map((cell) => cell.textContent);
    expect(row).toEqual(["LCP", "5,12 s", "4,39 s", "−14%melhorou"]);
    await click("performance-button-compare-back");
    expect(visibleView()).toEqual(["saved"]);
    expect([...qa("performance-list-saved").querySelectorAll("input")].every((input) => input.checked)).toBe(true);
  });

  it("apaga as marcadas só depois de confirmar", async () => {
    await saveTwo();
    await click("performance-button-saved");
    await click("performance-button-delete-picked");
    expect(text("performance-text-saved-error")).toContain("Marque");
    const input = qa("performance-list-saved").querySelector("input");
    input.checked = true;
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
    await click("performance-button-delete-picked");
    await answerConfirm(false);
    expect(qa("performance-list-saved").children).toHaveLength(2);
    await click("performance-button-delete-picked");
    await answerConfirm(true);
    await settle();
    expect(qa("performance-list-saved").children).toHaveLength(1);
    expect(chromeMock.__testUtils.getStorageData()[PERF_INDEX_KEY]).toHaveLength(1);
  });

  it("abre uma salva sem oferecer Salvar nem prometer INP ao vivo, e volta", async () => {
    await saveTwo();
    await click("performance-button-saved");
    qa("performance-list-saved").querySelectorAll("[data-perf-open]")[1].click();
    await settle();
    expect(visibleView()).toEqual(["results"]);
    expect(qa("performance-button-save").hidden).toBe(true);
    expect(text("performance-item-metric-lcp")).toContain("5,12 s");
    expect(text("performance-item-metric-inp")).toContain("Ninguém interagiu");
    await click("performance-button-results-back");
    expect(visibleView()).toEqual(["saved"]);
    await click("performance-button-saved-back");
    expect(text("performance-item-metric-lcp")).toContain("4,39 s");
  });

  it("lista vazia ensina o que fazer e esconde as ações", async () => {
    await setup();
    await openTab();
    await click("performance-button-saved");
    expect(text("performance-text-saved-empty")).toContain("Nenhuma medição salva");
    expect(document.querySelector("#perf-saved-actions").hidden).toBe(true);
    await click("performance-button-saved-back");
    expect(visibleView()).toEqual(["empty-state"]);
  });
});

describe("quando não dá para medir", () => {
  it("página interna do Chrome aparece como a escolhida e explica por quê", async () => {
    // Sem a permissão "tabs", o Chrome não diz o endereço nem o título de chrome://.
    await setup({ activeTab: { id: 3, active: true } });
    await openTab();
    expect(qa("performance-select-page").selectedOptions[0].textContent).toBe("Página interna do navegador");
    await click("performance-button-measure");
    expect(text("performance-text-error-title")).toBe("Esta página não pode ser medida");
    expect(document.activeElement).toBe(qa("performance-text-error-title"));
    expect(chromeMock.tabs.reload).not.toHaveBeenCalled();
  });

  it("segundo plano: descarta e oferece medir de novo", async () => {
    await setup({ samples: [performanceSample({ hidden: true }), performanceSample()] });
    await measure();
    expect(text("performance-text-error-title")).toBe("A medição não valeu");
    await click("performance-button-retry");
    expect(visibleView()).toEqual(["results"]);
  });

  it("extensão não recarregada (sem chrome.debugger): pede para recarregar, sem culpar a página", async () => {
    await setup();
    delete chrome.debugger;
    await openTab();
    await measure();
    expect(text("performance-text-error-title")).toBe("Recarregue a extensão");
    expect(text("performance-panel-error")).toContain("chrome://extensions");
  });

  it("depurador ocupado: dá para medir sem simulação", async () => {
    await setup({ debuggerAttachError: "Another debugger is already attached" });
    await openTab();
    qa("performance-select-network").value = "slow4g";
    await measure();
    expect(text("performance-text-error-title")).toBe("Não deu para ligar a simulação");
    await click("performance-button-without-simulation");
    expect(visibleView()).toEqual(["results"]);
    expect(text("performance-text-conditions")).toContain("sem simulação");
  });

  it("Cancelar na faixa: interrompida, sem resultado", async () => {
    await setup({ completeReload: false });
    await openTab();
    qa("performance-select-network").value = "slow4g";
    await measure();
    chromeMock.__testUtils.emitDebuggerDetach(10);
    await settle();
    expect(text("performance-text-error-title")).toBe("Medição interrompida");
  });

  it("nenhuma aba aberta", async () => {
    await setup({ openTabs: [] });
    await openTab();
    await click("performance-button-measure");
    expect(text("performance-text-error-title")).toBe("Nenhuma página para medir");
  });
});

describe("popup", () => {
  it("mostra só o cartão e leva para o painel ou para uma aba, já na Performance", async () => {
    await setup({ windowType: "popup" });
    await openTab();
    expect(qa("performance-panel-popup").hidden).toBe(false);
    expect(document.querySelector("#perf-main").hidden).toBe(true);
    window.close = vi.fn();
    await click("performance-button-open-sidepanel");
    expect(chromeMock.sidePanel.open).toHaveBeenCalled();
    expect(chromeMock.__testUtils.getSessionData()["fakedata-open-tab"]).toBe("performance");
    await click("performance-button-open-tab");
    expect(chromeMock.tabs.create.mock.calls.at(-1)[0].url).toContain("view=tab&tab=performance");
  });
});

describe("privacidade", () => {
  it("nem a query da aba nem o título chegam ao que é salvo, exportado ou ao console", async () => {
    const logs = ["log", "warn", "error", "info"].map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
    await setup({ activeTab: { ...TAB, title: "Olá, TITULO-CANARIO" } });
    await measure();
    await click("performance-button-save");
    for (const format of ["markdown", "csv", "json", "html"]) await click(`performance-menuitem-export-${format}`);
    await click("performance-menuitem-copy-summary");
    const blobs = await Promise.all(downloads.map((item) => new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(item.blob);
    })));
    const outputs = [JSON.stringify(chromeMock.__testUtils.getStorageData()), ...blobs, navigator.clipboard.writeText.mock.calls.at(-1)[0], document.querySelector("#perf-results").innerHTML].join("\n");
    expect(outputs).not.toContain("CANARIO");
    logs.forEach((spy) => expect(JSON.stringify(spy.mock.calls)).not.toContain("CANARIO"));
  });
});
