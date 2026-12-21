import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM } from "./fixtures/dom-factory.js";
import { advanceTimers, loadApp, nextTick } from "./helpers/app-loader.js";
import { click } from "./helpers/interaction.js";
import { readZipText } from "./helpers/zip-reader.js";
import {
  BODY_LIMIT,
  ENDPOINT_COUNT_KEY,
  ENDPOINT_REQUEST_PREFIX,
  ENDPOINT_SESSION_KEY,
  MAX_TOTAL_REQUESTS,
  sanitizeCapturedRequest
} from "../src/scripts/domain/endpoint-capture.js";

const PAGE = "https://sistema.example.test/cadastro";
let appUtils;
let chromeMock;
let downloads;

const $ = (selector) => document.querySelector(selector);

async function setup({ windowType = "tab", configure, ...mockOptions } = {}) {
  chromeMock = createChromeMock({ windowType, activeTab: { id: 10, url: PAGE, active: true }, ...mockOptions });
  if (configure) configure(chromeMock);
  createPopupDOM();
  downloads = [];
  URL.createObjectURL = vi.fn((blob) => {
    downloads.push(blob);
    return "blob:endpoint";
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(window.HTMLAnchorElement.prototype, "click").mockImplementation(function registrar() {
    downloads[downloads.length - 1].filename = this.download;
  });
  appUtils = await loadApp(chromeMock);
  await settle();
}

async function settle() {
  for (let index = 0; index < 10; index += 1) await nextTick();
}

let sequence = 0;
// Simula o content script coletor gravando no storage.session (dispara storage.onChanged).
async function capture(overrides) {
  sequence += 1;
  const record = sanitizeCapturedRequest({
    type: "fetch",
    method: "GET",
    headers: [],
    status: 200,
    durationMs: 80,
    tokenPaths: [],
    ...overrides
  });
  const id = `r${sequence}`;
  chromeMock.storage.session.set({ [`${ENDPOINT_REQUEST_PREFIX}${id}`]: { ...record, id, capturedAt: sequence } });
  await advanceTimers(200);
  await settle();
}

async function openEndpoints() {
  click("#endpoint-mapping-tab");
  await settle();
}

async function startMapping() {
  await openEndpoints();
  click("#endpoint-toggle-button");
  await settle();
}

afterEach(() => {
  appUtils?.cleanup();
  delete URL.createObjectURL;
  delete URL.revokeObjectURL;
  vi.restoreAllMocks();
});

describe("popup app - mapeamento de endpoints", () => {
  it("é uma subaba do mapeamento, aberta no painel e na aba, e some no popup", async () => {
    await setup();
    await openEndpoints();
    expect($("#endpoint-mapping-panel").hidden).toBe(false);
    expect($("#automatic-mapping-panel").hidden).toBe(true);
    expect($("#endpoint-toggle-button").textContent.trim()).toBe("Iniciar mapeamento");
    expect($("#endpoint-count").textContent).toBe("Nenhuma requisição");
    expect($("#endpoint-export-postman-button").disabled).toBe(true);

    appUtils.cleanup();
    await setup({ windowType: "popup" });
    expect($("#endpoint-mapping-tab").hidden).toBe(true);
    expect($("#endpoint-mapping-panel").hidden).toBe(true);
  });

  it("inicia a captura na página monitorada e lista as requisições agrupadas", async () => {
    await setup();
    await startMapping();

    expect($("#endpoint-toggle-button").textContent.trim()).toBe("Finalizar");
    expect($("#endpoint-toggle-button").getAttribute("aria-pressed")).toBe("true");
    expect($("#endpoint-status").textContent).toContain("Capturando as requisições de https://sistema.example.test");
    expect(chromeMock.__testUtils.getRegisteredScripts().map((script) => script.id))
      .toEqual(["fakedata-endpoint-recorder", "fakedata-endpoint-collector"]);

    await capture({ url: "https://sistema.example.test/api/clientes/1" });
    await capture({ url: "https://sistema.example.test/api/clientes/2" });
    await capture({ method: "POST", url: "https://api.outra.test/v1/pedidos" });

    expect($("#endpoint-count").textContent).toBe("2 endpoints · 3 requisições");
    const items = [...document.querySelectorAll(".endpoint-item")].map((item) => [
      item.querySelector(".endpoint-method").textContent,
      item.querySelector(".endpoint-path").textContent,
      item.querySelector(".endpoint-repeat")?.textContent || ""
    ]);
    expect(items).toEqual([
      ["POST", "/v1/pedidos", ""],
      ["GET", "/api/clientes/:clienteId", "×2"]
    ]);
    expect([...document.querySelectorAll(".endpoint-host-title")].map((title) => title.textContent))
      .toEqual(["api.outra.test", "sistema.example.test"]);
    expect($("#endpoint-export-postman-button").disabled).toBe(false);
  });

  it("finalizar para a captura e mantém a lista para exportar", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/status" });
    click("#endpoint-toggle-button");
    await settle();

    expect($("#endpoint-toggle-button").textContent.trim()).toBe("Iniciar mapeamento");
    expect($("#endpoint-status").textContent).toBe("Mapeamento finalizado. Exporte a collection ou descarte a captura.");
    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([]);
    expect(chromeMock.__testUtils.getSessionAccessLevel()).toBe("TRUSTED_CONTEXTS");
    expect(document.querySelectorAll(".endpoint-item")).toHaveLength(1);
  });

  it("exporta collection e ambiente do Postman num ZIP e apaga a captura da extensão", async () => {
    await setup();
    await startMapping();
    await capture({
      method: "POST",
      url: "https://sistema.example.test/api/login",
      headers: [["Content-Type", "application/json"]],
      body: '{"usuario":"qa","senha":"123"}',
      tokenPaths: ["token"]
    });
    await capture({ url: "https://sistema.example.test/api/me", headers: [["Authorization", "Bearer abc.def"]] });

    click("#endpoint-export-postman-button");
    await settle();

    expect(downloads).toHaveLength(1);
    expect(downloads[0].type).toBe("application/zip");
    expect(downloads[0].filename).toMatch(/^fakedata-endpoints-sistema\.example\.test-\d{4}-\d{2}-\d{2}-postman\.zip$/);
    const files = readZipText(new Uint8Array(await downloads[0].arrayBuffer()));
    const fileBase = downloads[0].filename.replace(/-postman\.zip$/, "");
    expect(Object.keys(files)).toEqual([`${fileBase}.postman_collection.json`, `${fileBase}.postman_environment.json`]);
    const collection = JSON.parse(files[`${fileBase}.postman_collection.json`]);
    expect(collection.info.schema).toBe("https://schema.getpostman.com/json/collection/v2.1.0/collection.json");
    expect(collection.variable.map((variable) => variable.key)).toEqual(["baseUrl", "authToken", "senha"]);
    const environment = JSON.parse(files[`${fileBase}.postman_environment.json`]);
    expect(environment).toEqual({
      name: "sistema.example.test",
      values: [
        { key: "baseUrl", value: "https://sistema.example.test", type: "default", enabled: true },
        { key: "authToken", value: "", type: "secret", enabled: true },
        { key: "senha", value: "", type: "secret", enabled: true }
      ],
      _postman_variable_scope: "environment"
    });
    expect(JSON.stringify(files)).not.toContain("abc.def");

    const session = chromeMock.__testUtils.getSessionData();
    expect(Object.keys(session)).toEqual([]);
    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([]);
    expect($("#endpoint-status").textContent).toBe("Collection e ambiente do Postman exportados (descompacte e importe os dois arquivos juntos). A captura foi apagada da extensão.");
    expect(document.querySelectorAll(".endpoint-item")).toHaveLength(0);
  });

  it("exporta para o Bruno num ZIP e respeita o modo remover credenciais", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/me", headers: [["Authorization", "Bearer abc"]] });
    document.querySelector('input[name="endpoint-credential-mode"][value="remove"]').click();
    click("#endpoint-export-bruno-button");
    await settle();

    expect(downloads[0].type).toBe("application/zip");
    expect(downloads[0].filename).toMatch(/-bruno\.zip$/);
    const files = readZipText(new Uint8Array(await downloads[0].arrayBuffer()));
    expect(Object.keys(files)).toContain("FakeData - sistema.example.test/bruno.json");
    expect(files["FakeData - sistema.example.test/sistema.example.test/GET api me.bru"]).toContain("url: {{baseUrl}}/api/me");
    // No modo remover a credencial não entra nem no request nem no ambiente.
    expect(files["FakeData - sistema.example.test/environments/sistema.example.test.bru"]).toBe("vars {\n  baseUrl: https://sistema.example.test\n}\n");
    expect(JSON.stringify(files)).not.toContain("Authorization");
    expect($("#endpoint-status").textContent).toBe("Collection e ambiente do Bruno exportados (descompacte e use Open Collection). A captura foi apagada da extensão.");
  });

  it("filtra estáticos e analytics por padrão e permite ver tudo ou só o domínio", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });
    await capture({ url: "https://sistema.example.test/app.js" });
    await capture({ url: "https://www.google-analytics.com/g/collect" });
    await capture({ url: "https://api.outra.test/b" });
    const paths = () => [...document.querySelectorAll(".endpoint-path")].map((item) => item.textContent);

    expect(paths()).toEqual(["/b", "/api/a"]);
    $("#endpoint-ignore-static").click();
    $("#endpoint-ignore-analytics").click();
    expect(paths()).toEqual(["/b", "/api/a", "/app.js", "/g/collect"]);
    $("#endpoint-same-origin").click();
    expect(paths()).toEqual(["/api/a", "/app.js"]);
    $("#endpoint-ignore-static").click();
    $("#endpoint-same-origin").click();
    $("#endpoint-ignore-analytics").click();
  });

  it("escapa o HTML de paths e URLs vindos da página", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/%3Cimg%20src=x%20onerror=alert(1)%3E/<b>\"x" });
    expect(document.querySelector("#endpoint-list img")).toBeNull();
    expect(document.querySelector("#endpoint-list b")).toBeNull();
    expect($(".endpoint-path").textContent).toContain("%3Cimg");
    expect($(".endpoint-path").getAttribute("title")).toContain("https://sistema.example.test/api/");
  });

  it("marca o endpoint cujo corpo foi cortado no limite de captura", async () => {
    await setup();
    await startMapping();
    await capture({ method: "POST", url: "https://sistema.example.test/api/upload", body: "x".repeat(BODY_LIMIT + 5) });
    await capture({ url: "https://sistema.example.test/api/pequeno" });
    const flags = [...document.querySelectorAll(".endpoint-item")].map((item) => item.querySelector(".endpoint-flag")?.textContent || "");
    expect(flags).toEqual(["", "corpo cortado"]);
  });

  it("avisa quando o teto de requisições da sessão foi atingido", async () => {
    await setup();
    await startMapping();
    chromeMock.storage.session.set({ [ENDPOINT_COUNT_KEY]: MAX_TOTAL_REQUESTS });
    await capture({ url: "https://sistema.example.test/api/a" });
    expect($("#endpoint-status").textContent).toContain(`Limite de ${MAX_TOTAL_REQUESTS} requisições atingido`);
  });

  it("avisa quando nenhuma requisição passa nos filtros", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/logo.png" });
    expect($("#endpoint-list").textContent).toContain("Nenhuma requisição passa nos filtros atuais.");
    expect($("#endpoint-export-bruno-button").disabled).toBe(true);
  });

  it("copia o cURL de um endpoint e remove um endpoint da lista", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a", headers: [["Cookie", "s=1"]] });
    await capture({ url: "https://sistema.example.test/api/b" });

    document.querySelector('[data-endpoint-curl="0"]').click();
    await settle();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("curl 'https://sistema.example.test/api/a' \\\n  -H 'Cookie: {{cookie}}'");

    document.querySelector('[data-endpoint-remove="0"]').click();
    await settle();
    expect([...document.querySelectorAll(".endpoint-path")].map((item) => item.textContent)).toEqual(["/api/b"]);
    expect(Object.keys(chromeMock.__testUtils.getSessionData()).filter((key) => key.startsWith(ENDPOINT_REQUEST_PREFIX))).toHaveLength(1);
  });

  it("descartar apaga tudo sem exportar", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });
    click("#endpoint-discard-button");
    await settle();
    expect(chromeMock.__testUtils.getSessionData()).toEqual({});
    expect($("#endpoint-status").textContent).toBe("Captura descartada. Nada ficou guardado na extensão.");
    expect(downloads).toHaveLength(0);
  });

  it("fechar a aba mapeada para a captura, mantém os dados e avisa", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });

    const onRemoved = chromeMock.tabs.onRemoved.addListener.mock.calls[0][0];
    onRemoved(10, { windowId: 1 });
    await settle();

    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([]);
    expect(chromeMock.__testUtils.getSessionData()[ENDPOINT_SESSION_KEY]).toMatchObject({ active: false, tabClosed: true });
    expect($("#endpoint-status").textContent).toContain("A aba do mapeamento foi fechada");
    expect(document.querySelectorAll(".endpoint-item")).toHaveLength(1);
  });

  it("ao abrir a extensão, percebe que a aba mapeada foi fechada enquanto ela estava fechada", async () => {
    await setup({
      existingTabIds: [],
      configure: (mock) => mock.__testUtils.setSessionData({
        [ENDPOINT_SESSION_KEY]: { active: true, tabId: 77, origin: "https://sistema.example.test" },
        [`${ENDPOINT_REQUEST_PREFIX}x`]: { ...sanitizeCapturedRequest({ type: "xhr", method: "GET", url: "https://sistema.example.test/api/x" }), id: "x", capturedAt: 1 }
      })
    });
    await openEndpoints();
    expect($("#endpoint-status").textContent).toContain("A aba do mapeamento foi fechada");
    expect($("#endpoint-toggle-button").textContent.trim()).toBe("Iniciar mapeamento");
  });

  it("retoma a captura ativa ao reabrir a extensão com a aba ainda aberta", async () => {
    await setup({
      configure: (mock) => mock.__testUtils.setSessionData({
        [ENDPOINT_SESSION_KEY]: { active: true, tabId: 10, origin: "https://sistema.example.test" }
      })
    });
    await openEndpoints();
    expect($("#endpoint-toggle-button").textContent.trim()).toBe("Finalizar");
  });

  it("avisa quando não há página HTTP(S) para mapear ou quando a injeção falha", async () => {
    await setup({ openTabs: [] });
    await startMapping();
    expect($("#endpoint-status").textContent).toBe("Abra uma página HTTP(S) e escolha-a em Página para mapear os endpoints.");

    appUtils.cleanup();
    await setup({ scriptingExecuteScript: false });
    await startMapping();
    expect($("#endpoint-status").textContent).toBe("Não foi possível iniciar o mapeamento nesta página: Cannot access contents");
    expect($("#endpoint-toggle-button").textContent.trim()).toBe("Iniciar mapeamento");
  });

  it("explica quando o navegador não tem as APIs necessárias", async () => {
    await setup({ configure: (mock) => { delete mock.storage.session; } });
    await openEndpoints();
    expect($("#endpoint-toggle-button").disabled).toBe(true);
    expect($("#endpoint-status").textContent).toContain("Este navegador não permite o mapeamento de endpoints");
  });

  it("ignora mudanças de storage que não são do mapeamento", async () => {
    await setup();
    await openEndpoints();
    chromeMock.storage.session.get.mockClear();
    chromeMock.__testUtils.notifyStorageChange({ outra: { newValue: 1 } }, "session");
    chromeMock.__testUtils.notifyStorageChange({ [`${ENDPOINT_REQUEST_PREFIX}a`]: { newValue: {} } }, "local");
    await advanceTimers(200);
    expect(chromeMock.storage.session.get).not.toHaveBeenCalled();
  });
});
