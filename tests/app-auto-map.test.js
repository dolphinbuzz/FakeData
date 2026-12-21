import { afterEach, describe, expect, it } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, getLastSentMessage, getPageFieldsStatus, getMappedFields } from "./helpers/interaction.js";

const SESSION_KEY = "fakedata-auto-map";
const SITE = "https://sistema.example.test";
const SCRIPT_ID = "fakedata-auto-map";

let chromeMock;
let appUtils;

async function setup(options = {}, storage = {}) {
  createPopupDOM();
  chromeMock = createChromeMock({ scanFields: scannedFields, ...options });
  chromeMock.__testUtils.setStorageData(storage);
  appUtils = await loadApp(chromeMock);
}

function session() {
  return appUtils.getStorageData()[SESSION_KEY];
}

function bar() {
  return document.querySelector("#auto-map-bar");
}

const button = { key: "auto::#salvar", selector: "#salvar", label: "Salvar", kind: "button", dataType: "button", fixed: false, fixedValue: "" };

function autoProfile(state, fields, extra = {}) {
  return {
    id: `auto::${SITE}/clientes/:id::${state}`,
    name: `Automático /clientes/:id · estado ${state}`,
    pageUrl: `${SITE}/clientes/7`,
    fields,
    autoMap: { route: `${SITE}/clientes/:id`, path: "/clientes/:id", state, createdAt: 10, updatedAt: 10, ...extra }
  };
}

afterEach(() => {
  appUtils.cleanup();
});

describe("mapeamento automático na interface", () => {
  it("começa escondido e é iniciado pelo menu Mais ações: grava a sessão, registra o content script e avisa a página", async () => {
    await setup();
    expect(bar().hidden).toBe(true);

    click("#auto-map-start-button");
    await nextTick();

    expect(session()).toMatchObject({ active: true, paused: false, origin: SITE });
    expect(typeof session().startedAt).toBe("number");
    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([{
      id: SCRIPT_ID,
      matches: [`${SITE}/*`],
      js: ["src/scripts/content.js"],
      runAt: "document_idle",
      allFrames: false,
      persistAcrossSessions: false
    }]);
    expect(getLastSentMessage(chromeMock, ACTIONS.AUTO_MAP_SYNC)).toEqual({ action: ACTIONS.AUTO_MAP_SYNC });
    expect(bar().hidden).toBe(false);
    expect(document.querySelector("#auto-map-text").textContent).toMatch(/mapeando sistema\.example\.test/i);
    expect(document.querySelector("#auto-map-start-button").disabled).toBe(true);
    expect(getPageFieldsStatus()).toMatch(/navegue normalmente/i);
  });

  it("pausa, retoma e finaliza: remove o registro e resume o que foi salvo", async () => {
    await setup();
    click("#auto-map-start-button");
    await nextTick();
    const startedAt = session().startedAt;

    click("#auto-map-pause-button");
    expect(session().paused).toBe(true);
    expect(document.querySelector("#auto-map-pause-button").textContent).toBe("Retomar");
    expect(document.querySelector("#auto-map-pause-button").getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector("#auto-map-text").textContent).toMatch(/pausado/i);
    expect(bar().classList.contains("is-paused")).toBe(true);

    click("#auto-map-pause-button");
    expect(session().paused).toBe(false);
    expect(document.querySelector("#auto-map-pause-button").textContent).toBe("Pausar");

    // O content script gravou dois estados em dois caminhos durante a sessão.
    chromeMock.__testUtils.setStorageData({
      "fakedata-field-mappings": {
        [SITE]: {
          pages: [
            { id: "manual", name: "Manual", pageUrl: `${SITE}/cadastro`, fields: [] },
            autoProfile(1, [button], { updatedAt: startedAt + 1 }),
            { ...autoProfile(1, [button], { updatedAt: startedAt + 2 }), autoMap: { route: `${SITE}/login`, path: "/login", state: 1, updatedAt: startedAt + 2 } }
          ]
        }
      }
    });
    click("#auto-map-finish-button");
    await nextTick();

    expect(session().active).toBe(false);
    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([]);
    expect(bar().hidden).toBe(true);
    expect(document.querySelector("#auto-map-start-button").disabled).toBe(false);
    expect(getPageFieldsStatus()).toBe("Mapeamento automático finalizado: 2 estados em 2 caminhos. Eles aparecem em Mapeamento e em Editar seletores.");
  });

  it("não inicia em página que não é HTTP(S)", async () => {
    const tab = { id: 10, url: "chrome://extensions" };
    await setup({ activeTab: tab, openTabs: [tab] });
    click("#auto-map-start-button");
    await nextTick();
    expect(session()).toBeUndefined();
    expect(getPageFieldsStatus()).toMatch(/abra uma página http/i);
  });

  it("ao abrir com uma sessão ativa, mostra a barra e refaz o registro (ex.: navegador reiniciado)", async () => {
    await setup({}, { [SESSION_KEY]: { active: true, paused: true, origin: SITE, startedAt: 5 } });
    expect(bar().hidden).toBe(false);
    expect(document.querySelector("#auto-map-text").textContent).toMatch(/pausado/i);
    expect(chromeMock.__testUtils.getRegisteredScripts().map((script) => script.id)).toEqual([SCRIPT_ID]);
  });

  it("ao abrir com a sessão finalizada, remove um registro que tenha sobrado", async () => {
    createPopupDOM();
    chromeMock = createChromeMock({ scanFields: scannedFields });
    chromeMock.__testUtils.setStorageData({ [SESSION_KEY]: { active: false, origin: SITE, startedAt: 5 } });
    chromeMock.__testUtils.registerScript({ id: SCRIPT_ID, matches: [`${SITE}/*`], js: ["src/scripts/content.js"] });
    appUtils = await loadApp(chromeMock);
    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([]);
    expect(bar().hidden).toBe(true);
  });

  it("finalizar pelo indicador da página (storage.onChanged) esconde a barra e remove o registro", async () => {
    await setup();
    click("#auto-map-start-button");
    await nextTick();

    chromeMock.__testUtils.emitStorageChange({ [SESSION_KEY]: { ...session(), active: false } });
    await nextTick();
    expect(bar().hidden).toBe(true);
    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([]);
    expect(getPageFieldsStatus()).toMatch(/^Mapeamento automático finalizado/);
  });

  it("com a sessão ativa, os estados gravados pela página aparecem no select de mapeamentos", async () => {
    const tab = { id: 10, url: `${SITE}/clientes/42` };
    await setup({ activeTab: tab, openTabs: [tab] });
    click("#auto-map-start-button");
    await nextTick();

    chromeMock.__testUtils.emitStorageChange({
      "fakedata-field-mappings": { [SITE]: { pages: [autoProfile(1, [scannedFields[0]]), autoProfile(2, [scannedFields[1]])] } }
    });
    await nextTick();
    const options = [...document.querySelectorAll("#saved-mappings-select option")].map((option) => option.textContent);
    expect(options).toEqual([
      "Nenhum mapeamento selecionado",
      `Automático /clientes/:id · estado 1 (${SITE}/clientes/7)`,
      `Automático /clientes/:id · estado 2 (${SITE}/clientes/7)`
    ]);
  });

  it("botões salvos aparecem na lista, mas não são preenchidos, limpos nem recebem botão flutuante", async () => {
    const tab = { id: 10, url: `${SITE}/clientes/42` };
    await setup({
      activeTab: tab,
      openTabs: [tab],
      profiles: [autoProfile(1, [{ ...scannedFields[0], dataType: "email" }, button])]
    });

    // Único perfil do caminho: carregado automaticamente e mesclado com o escaneamento.
    expect(document.querySelector("#saved-mappings-select").value).toBe(`auto::${SITE}/clientes/:id::1`);
    expect(getMappedFields().map((field) => field.selector)).toEqual(["#email", "#cpf", "#salvar"]);
    const controls = getLastSentMessage(chromeMock, ACTIONS.UPDATE_PAGE_FIELD_CONTROLS);
    expect(controls.fields.map((field) => field.selector)).toEqual(["#email", "#cpf"]);

    appUtils.clearSentMessages();
    click("#fill-all-button");
    await nextTick();
    expect(getLastSentMessage(chromeMock, ACTIONS.FILL_ALL).fields.map((field) => field.selector)).toEqual(["#email", "#cpf"]);
    expect(getPageFieldsStatus()).toBe("2 de 2 campo(s) preenchido(s).");

    click("#clear-all-button");
    expect(getLastSentMessage(chromeMock, ACTIONS.CLEAR_PAGE_FIELDS).selectors).toEqual(["#email", "#cpf"]);

    appUtils.clearSentMessages();
    document.querySelectorAll(".page-field")[2].querySelector('[data-action="fill"]').click();
    expect(getLastSentMessage(chromeMock, ACTIONS.FILL_FIELD)).toBeUndefined();
    expect(getPageFieldsStatus()).toBe("Botões guardam só o seletor e não são preenchidos.");
  });

  it("perfil só com botões: Preencher todos avisa que não há campo preenchível", async () => {
    const tab = { id: 10, url: `${SITE}/clientes/42` };
    await setup({ activeTab: tab, openTabs: [tab], scanFields: [], profiles: [autoProfile(1, [button])] });
    appUtils.clearSentMessages();
    click("#fill-all-button");
    expect(getLastSentMessage(chromeMock, ACTIONS.FILL_ALL)).toBeUndefined();
    expect(getPageFieldsStatus()).toBe("Nenhum campo preenchível: botões guardam só o seletor.");
  });

  it("sem a API de registro, avisa que a captura vale só até a página recarregar", async () => {
    createPopupDOM();
    chromeMock = createChromeMock({ scanFields: scannedFields });
    delete chromeMock.scripting.registerContentScripts;
    appUtils = await loadApp(chromeMock);
    click("#auto-map-start-button");
    await nextTick();
    expect(session().active).toBe(true);
    expect(getPageFieldsStatus()).toMatch(/só nesta página/i);
  });

  it("avisa quando a página não responde ao iniciar", async () => {
    await setup({ sendMessageResponses: { [ACTIONS.SCAN_FIELDS]: { fields: scannedFields }, [ACTIONS.AUTO_MAP_SYNC]: null } });
    click("#auto-map-start-button");
    await nextTick();
    expect(getPageFieldsStatus()).toMatch(/recarregue a página/i);
  });
});
