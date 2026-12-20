// A extensão aberta (painel lateral ou aba) executa o atalho pressionado na página testada.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { expectSentAction } from "./helpers/interaction.js";

const MONITORED_TAB = { id: 10, url: "https://sistema.example.test/cadastro?etapa=1#dados" };
const OTHER_TAB = { id: 22, url: "https://outro.example.test/" };

let chromeMock;
let appUtils;

async function setup(overrides = {}) {
  createPopupDOM();
  chromeMock = createChromeMock({ scanFields: scannedFields, activeTab: MONITORED_TAB, openTabs: [MONITORED_TAB, OTHER_TAB], ...overrides });
  appUtils = await loadApp(chromeMock);
  await nextTick();
  appUtils.clearSentMessages();
}

// Simula a mensagem do content script; devolve a resposta (ou undefined se não respondeu).
function sendShortcut(shortcutAction, tab = MONITORED_TAB) {
  const sendResponse = vi.fn();
  const returned = appUtils.getAppMessageListener()(
    { action: ACTIONS.PAGE_SHORTCUT_PRESSED, shortcutAction },
    { tab: { ...tab }, frameId: 0 },
    sendResponse
  );
  return { sendResponse, returned };
}

afterEach(() => {
  if (appUtils) appUtils.cleanup();
  appUtils = null;
});

describe("atalho vindo da página testada", () => {
  it("executa a mesma ação do atalho quando vem da aba monitorada", async () => {
    await setup();
    const { sendResponse } = sendShortcut("scan");
    await nextTick();
    expect(expectSentAction(chromeMock, ACTIONS.SCAN_FIELDS)).toBe(true);
    expect(sendResponse).toHaveBeenCalledWith({ received: true, executed: true });
  });

  it("Preencher todos pela página envia FILL_ALL para a aba monitorada", async () => {
    await setup();
    sendShortcut("fill");
    await nextTick();
    const fill = appUtils.getSentMessages().find(({ message }) => message.action === ACTIONS.FILL_ALL);
    expect(fill).toBeTruthy();
    expect(fill.tabId).toBe(MONITORED_TAB.id);
  });

  it("Marcar todos pela página marca os campos", async () => {
    await setup();
    sendShortcut("mark");
    await nextTick();
    expect(expectSentAction(chromeMock, ACTIONS.MARK_ALL_FIELDS)).toBe(true);
  });

  it("ignora a mensagem de outra aba e não responde (outra visão pode atender)", async () => {
    await setup();
    const { sendResponse, returned } = sendShortcut("scan", OTHER_TAB);
    await nextTick();
    expect(expectSentAction(chromeMock, ACTIONS.SCAN_FIELDS)).toBe(false);
    expect(sendResponse).not.toHaveBeenCalled();
    expect(returned).not.toBe(true);
  });

  it("ignora mensagem sem aba de origem e ação desconhecida", async () => {
    await setup();
    const sendResponse = vi.fn();
    appUtils.getAppMessageListener()({ action: ACTIONS.PAGE_SHORTCUT_PRESSED, shortcutAction: "scan" }, {}, sendResponse);
    expect(sendResponse).not.toHaveBeenCalled();

    const unknown = sendShortcut("inexistente");
    expect(unknown.sendResponse).toHaveBeenCalledWith({ received: true, executed: false });
    expect(appUtils.getSentMessages()).toEqual([]);
  });

  it("responde executed: false quando o controle da ação está desabilitado", async () => {
    await setup();
    document.querySelector("#save-mappings-button").disabled = true;
    const { sendResponse } = sendShortcut("save");
    expect(sendResponse).toHaveBeenCalledWith({ received: true, executed: false });
  });
});
