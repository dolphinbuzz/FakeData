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
const rows = () => [...document.querySelectorAll('[qa-selector="endpoints-item-row"]')];
// Controle de um item da lista pelo qa-selector (itens repetidos: busca dentro da linha).
const rowControl = (index, name) => rows()[index].querySelector(`[qa-selector="${name}"]`);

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

afterEach(async () => {
  // Gravar no storage agenda uma atualização da lista (150 ms): espera antes de tirar o chrome,
  // senão ela dispara depois do teste.
  await advanceTimers(170);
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

    rowControl(0, "endpoints-item-button-curl").click();
    await settle();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("curl 'https://sistema.example.test/api/a' \\\n  -H 'Cookie: {{cookie}}'");

    rowControl(0, "endpoints-item-button-remove").click();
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

describe("popup app - endpoints: expandir, editar o cURL e ações no topo", () => {
  async function editCurl(index, text) {
    const textarea = rowControl(index, "endpoints-item-input-curl");
    textarea.value = text;
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    rowControl(index, "endpoints-item-button-save").click();
    await settle();
  }

  function editKeys() {
    return Object.keys(chromeMock.__testUtils.getSessionData()).filter((key) => key.startsWith("fakedata-endpoint-edit:"));
  }

  async function captureLogin() {
    await capture({
      method: "POST",
      url: "https://sistema.example.test/api/login",
      headers: [["Content-Type", "application/json"], ["Authorization", "Bearer real-token"]],
      body: '{"usuario":"qa","senha":"123"}'
    });
  }

  it("Descartar, Exportar Postman, Exportar Bruno e o menu Swagger e HTML ficam no topo, ao lado de Iniciar mapeamento, com os mesmos ids e qa-selector", async () => {
    await setup();
    await openEndpoints();
    const actions = $("#endpoint-toggle-button").parentElement;
    expect([...actions.querySelectorAll('button:not([role="menuitem"])')].map((button) => [button.id, button.getAttribute("qa-selector")])).toEqual([
      ["endpoint-toggle-button", "endpoints-button-toggle"],
      ["endpoint-export-postman-button", "endpoints-button-export-postman"],
      ["endpoint-export-bruno-button", "endpoints-button-export-bruno"],
      ["endpoint-export-docs-button", "endpoints-button-export-docs"],
      ["endpoint-discard-button", "endpoints-button-discard"]
    ]);
    // Acima da lista, não mais no fim.
    expect(actions.compareDocumentPosition($("#endpoint-list")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect($("#endpoint-discard-button").classList.contains("history-delete-button")).toBe(true);
    expect([$("#endpoint-discard-button").disabled, $("#endpoint-export-postman-button").disabled, $("#endpoint-export-bruno-button").disabled]).toEqual([true, true, true]);
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });
    expect([$("#endpoint-discard-button").disabled, $("#endpoint-export-postman-button").disabled, $("#endpoint-export-bruno-button").disabled]).toEqual([false, false, false]);
  });

  it("clicar no item expande a requisição (método, URL, headers, corpo e cURL) e permite vários abertos", async () => {
    await setup();
    await startMapping();
    await captureLogin();
    await capture({ url: "https://sistema.example.test/api/me" });

    const toggle = rowControl(0, "endpoints-item-button-expand");
    const detail = rowControl(0, "endpoints-item-panel-detail");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBe(detail.id);
    expect(detail.hidden).toBe(true);

    // No navegador o clique foca o botão; a nova renderização devolve o foco a ele.
    toggle.focus();
    toggle.click();
    expect(rowControl(0, "endpoints-item-button-expand").getAttribute("aria-expanded")).toBe("true");
    expect(rowControl(0, "endpoints-item-panel-detail").hidden).toBe(false);
    expect(rowControl(0, "endpoints-item-text-method").textContent).toBe("POST");
    expect(rowControl(0, "endpoints-item-text-url").textContent).toBe("https://sistema.example.test/api/login");
    expect([...rowControl(0, "endpoints-item-list-headers").querySelectorAll("li")].map((li) => li.textContent))
      .toEqual(["Content-Type: application/json", "Authorization: Bearer {{authToken}}"]);
    expect(rowControl(0, "endpoints-item-text-body").textContent).toBe('{\n  "usuario": "qa",\n  "senha": "{{senha}}"\n}');
    expect(rowControl(0, "endpoints-item-input-curl").value).toContain("curl -X POST 'https://sistema.example.test/api/login'");
    expect(document.activeElement).toBe(rowControl(0, "endpoints-item-button-expand"));

    rowControl(1, "endpoints-item-button-expand").click();
    expect(rows().map((row) => row.querySelector('[qa-selector="endpoints-item-panel-detail"]').hidden)).toEqual([false, false]);
    expect(rowControl(1, "endpoints-item-panel-detail").textContent).toContain("Sem corpo");

    rowControl(0, "endpoints-item-button-expand").click();
    expect(rows().map((row) => row.querySelector('[qa-selector="endpoints-item-panel-detail"]').hidden)).toEqual([true, false]);
  });

  it("Copiar cURL e Remover não expandem o item, e não há botão dentro de botão", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });
    await capture({ url: "https://sistema.example.test/api/b" });
    expect(document.querySelectorAll("#endpoint-list button button")).toHaveLength(0);
    rowControl(0, "endpoints-item-button-curl").click();
    await settle();
    expect(rowControl(0, "endpoints-item-button-expand").getAttribute("aria-expanded")).toBe("false");
    rowControl(0, "endpoints-item-button-remove").click();
    await settle();
    expect(rows()).toHaveLength(1);
    expect(rowControl(0, "endpoints-item-button-expand").getAttribute("aria-expanded")).toBe("false");
  });

  it("salvar o cURL editado marca 'editado', mostra a nova requisição e vale para Copiar cURL", async () => {
    await setup();
    await startMapping();
    await captureLogin();
    rowControl(0, "endpoints-item-button-expand").click();
    expect(rowControl(0, "endpoints-item-chip-edited")).toBeNull();
    expect(rowControl(0, "endpoints-item-button-restore").disabled).toBe(true);

    await editCurl(0, "curl -X PUT 'https://sistema.example.test/api/login' \\\n  -H 'Content-Type: application/json' \\\n  -H 'X-Ambiente: hml' \\\n  --data-raw '{\"usuario\":\"editado\"}'");

    expect(rowControl(0, "endpoints-item-chip-edited").textContent).toBe("editado");
    expect(rows()[0].querySelector(".endpoint-method").textContent).toBe("PUT");
    expect(rowControl(0, "endpoints-item-panel-detail").hidden).toBe(false);
    expect(rowControl(0, "endpoints-item-text-method").textContent).toBe("PUT");
    expect([...rowControl(0, "endpoints-item-list-headers").querySelectorAll("li")].map((li) => li.textContent))
      .toEqual(["Content-Type: application/json", "X-Ambiente: hml"]);
    expect(rowControl(0, "endpoints-item-text-body").textContent).toContain('"usuario": "editado"');
    expect(rowControl(0, "endpoints-item-text-notice").hidden).toBe(false);
    expect(rowControl(0, "endpoints-item-text-notice").textContent).toContain("Edição salva");
    expect(rowControl(0, "endpoints-item-button-restore").disabled).toBe(false);
    expect(editKeys()).toEqual(["fakedata-endpoint-edit:POST https://sistema.example.test/api/login"]);

    rowControl(0, "endpoints-item-button-curl").click();
    await settle();
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("curl -X PUT 'https://sistema.example.test/api/login' \\\n  -H 'Content-Type: application/json' \\\n  -H 'X-Ambiente: hml' \\\n  --data-raw '{\"usuario\":\"editado\"}'");
  });

  it("cURL inválido mostra o erro, mantém o texto digitado e não aplica", async () => {
    await setup();
    await startMapping();
    await captureLogin();
    rowControl(0, "endpoints-item-button-expand").click();
    await editCurl(0, "curl -X POST 'https://sistema.example.test/api/login");

    const error = rowControl(0, "endpoints-item-text-error");
    expect(error.hidden).toBe(false);
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toBe("Não foi salvo: Aspas simples sem fechar.");
    expect(rowControl(0, "endpoints-item-input-curl").getAttribute("aria-invalid")).toBe("true");
    expect(rowControl(0, "endpoints-item-input-curl").value).toBe("curl -X POST 'https://sistema.example.test/api/login");
    expect(document.activeElement).toBe(rowControl(0, "endpoints-item-input-curl"));
    expect(rowControl(0, "endpoints-item-chip-edited")).toBeNull();
    expect(editKeys()).toEqual([]);

    await editCurl(0, "curl https://sistema.example.test/api/login --proxy http://p");
    expect(rowControl(0, "endpoints-item-text-error").textContent).toBe("Não foi salvo: Opção não suportada: --proxy");
  });

  it("credencial digitada é mascarada como na captura, com aviso, e o valor real não fica guardado", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/me" });
    rowControl(0, "endpoints-item-button-expand").click();
    await editCurl(0, "curl 'https://sistema.example.test/api/me?senha=digitada' -H 'Authorization: Bearer valor-real-digitado' -H 'Cookie: sid=cookie-real'");

    const notice = rowControl(0, "endpoints-item-text-notice").textContent;
    expect(notice).toContain("viraram variáveis (senha → {{senha}}, Authorization → {{authToken}}, Cookie → {{cookie}})");
    expect(notice).toContain("não vai para o arquivo exportado");
    expect(rowControl(0, "endpoints-item-text-url").textContent).toBe("https://sistema.example.test/api/me?senha={{senha}}");
    expect(JSON.stringify(chromeMock.__testUtils.getSessionData())).not.toMatch(/digitada|valor-real-digitado|cookie-real/);
    expect(rowControl(0, "endpoints-item-input-curl").value).not.toContain("valor-real-digitado");
  });

  it("no modo Remover, o aviso diz que as credenciais saem da exportação e o cURL copiado vem sem elas", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/me" });
    document.querySelector('input[name="endpoint-credential-mode"][value="remove"]').click();
    rowControl(0, "endpoints-item-button-expand").click();
    await editCurl(0, "curl 'https://sistema.example.test/api/me' -H 'Authorization: Bearer real' -H 'X-A: 1'");
    expect(rowControl(0, "endpoints-item-text-notice").textContent).toContain("No modo Remover da collection, essas credenciais saem da exportação.");
    rowControl(0, "endpoints-item-button-curl").click();
    await settle();
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("curl 'https://sistema.example.test/api/me' \\\n  -H 'X-A: 1'");
  });

  it("Restaurar capturado apaga a edição e volta ao cURL capturado", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });
    rowControl(0, "endpoints-item-button-expand").click();
    await editCurl(0, "curl 'https://sistema.example.test/api/a' -H 'X-Editado: 1'");
    expect(editKeys()).toHaveLength(1);

    rowControl(0, "endpoints-item-button-restore").click();
    await settle();
    expect(editKeys()).toEqual([]);
    expect(rowControl(0, "endpoints-item-chip-edited")).toBeNull();
    expect(rowControl(0, "endpoints-item-input-curl").value).toBe("curl 'https://sistema.example.test/api/a'");
    expect(rowControl(0, "endpoints-item-text-notice").textContent).toBe("Voltou à requisição capturada.");
    expect(rowControl(0, "endpoints-item-button-restore").disabled).toBe(true);
  });

  it("salvar sem mudar nada não marca como editado", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });
    rowControl(0, "endpoints-item-button-expand").click();
    await editCurl(0, rowControl(0, "endpoints-item-input-curl").value);
    expect(editKeys()).toEqual([]);
    expect(rowControl(0, "endpoints-item-chip-edited")).toBeNull();
    expect(rowControl(0, "endpoints-item-text-notice").textContent).toBe("Sem diferença da requisição capturada: nada a salvar.");
  });

  it("a edição de um grupo deduplicado vale para o grupo inteiro", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/clientes/1" });
    await capture({ url: "https://sistema.example.test/api/clientes/2" });
    rowControl(0, "endpoints-item-button-expand").click();
    await editCurl(0, "curl 'https://sistema.example.test/api/clientes/1' -H 'X-Grupo: 1'");
    await capture({ url: "https://sistema.example.test/api/clientes/3" });
    expect(rows()).toHaveLength(1);
    expect(rows()[0].querySelector(".endpoint-repeat").textContent).toBe("×3");
    expect(rowControl(0, "endpoints-item-chip-edited")).not.toBeNull();
  });

  it("uma nova captura não perde o item aberto, o rascunho nem o foco do cURL", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });
    rowControl(0, "endpoints-item-button-expand").click();
    const textarea = rowControl(0, "endpoints-item-input-curl");
    textarea.focus();
    textarea.value = "curl 'https://sistema.example.test/api/a' -H 'X-Rascunho: 1'";
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.setSelectionRange(5, 9);

    await capture({ url: "https://sistema.example.test/api/b" });
    const again = rowControl(0, "endpoints-item-input-curl");
    expect(again).not.toBe(textarea);
    expect(again.value).toBe("curl 'https://sistema.example.test/api/a' -H 'X-Rascunho: 1'");
    expect(rowControl(0, "endpoints-item-panel-detail").hidden).toBe(false);
    expect(document.activeElement).toBe(again);
    expect([again.selectionStart, again.selectionEnd]).toEqual([5, 9]);
  });

  it("Exportar Postman usa a versão editada (collection e ambiente) e apaga as edições", async () => {
    await setup();
    await startMapping();
    await captureLogin();
    rowControl(0, "endpoints-item-button-expand").click();
    await editCurl(0, "curl -X POST 'https://sistema.example.test/api/login' -H 'Content-Type: application/json' -H 'X-Tenant: {{tenantId}}' --data-raw '{\"usuario\":\"editado\",\"senha\":\"{{senha}}\"}'");

    click("#endpoint-export-postman-button");
    await settle();
    const files = readZipText(new Uint8Array(await downloads[0].arrayBuffer()));
    const fileBase = downloads[0].filename.replace(/-postman\.zip$/, "");
    const collection = JSON.parse(files[`${fileBase}.postman_collection.json`]);
    const login = collection.item[0].item[0];
    expect(login.request.header).toEqual([
      { key: "Content-Type", value: "application/json", type: "text" },
      { key: "X-Tenant", value: "{{tenantId}}", type: "text" }
    ]);
    expect(JSON.parse(login.request.body.raw)).toEqual({ usuario: "editado", senha: "{{senha}}" });
    const environment = JSON.parse(files[`${fileBase}.postman_environment.json`]);
    expect(environment.values.map(({ key, type }) => [key, type])).toEqual([
      ["baseUrl", "default"],
      ["tenantId", "default"],
      ["senha", "secret"]
    ]);
    expect(editKeys()).toEqual([]);
    expect(chromeMock.__testUtils.getSessionData()).toEqual({});
  });

  it("Exportar Bruno usa a versão editada", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/me" });
    rowControl(0, "endpoints-item-button-expand").click();
    await editCurl(0, "curl -X DELETE 'https://sistema.example.test/api/me' -H 'X-Motivo: teste'");
    click("#endpoint-export-bruno-button");
    await settle();
    const files = readZipText(new Uint8Array(await downloads[0].arrayBuffer()));
    const request = files["FakeData - sistema.example.test/sistema.example.test/DELETE api me.bru"];
    expect(request).toContain("delete {\n  url: {{baseUrl}}/api/me");
    expect(request).toContain("headers {\n  X-Motivo: teste\n}");
    expect(editKeys()).toEqual([]);
  });

  it("Descartar apaga as edições e fecha os itens", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });
    rowControl(0, "endpoints-item-button-expand").click();
    await editCurl(0, "curl 'https://sistema.example.test/api/a' -H 'X-E: 1'");
    click("#endpoint-discard-button");
    await settle();
    expect(chromeMock.__testUtils.getSessionData()).toEqual({});
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });
    expect(rowControl(0, "endpoints-item-button-expand").getAttribute("aria-expanded")).toBe("false");
    expect(rowControl(0, "endpoints-item-chip-edited")).toBeNull();
  });

  it("Remover um item apaga a edição dele", async () => {
    await setup();
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });
    rowControl(0, "endpoints-item-button-expand").click();
    await editCurl(0, "curl 'https://sistema.example.test/api/a' -H 'X-E: 1'");
    rowControl(0, "endpoints-item-button-remove").click();
    await settle();
    expect(editKeys()).toEqual([]);
  });

  it("escapa o conteúdo das requisições nos detalhes e no cURL", async () => {
    await setup();
    await startMapping();
    await capture({
      method: "POST",
      url: "https://sistema.example.test/api/x",
      headers: [["X-Html", "<img src=x onerror=alert(1)>"]],
      body: "<script>alert(1)</script></textarea><b>x</b>"
    });
    rowControl(0, "endpoints-item-button-expand").click();
    expect(document.querySelector("#endpoint-list img, #endpoint-list script, #endpoint-list b")).toBeNull();
    expect(rowControl(0, "endpoints-item-list-headers").textContent).toBe("X-Html: <img src=x onerror=alert(1)>");
    expect(rowControl(0, "endpoints-item-text-body").textContent).toBe("<script>alert(1)</script></textarea><b>x</b>");
    expect(rowControl(0, "endpoints-item-input-curl").value).toContain("</textarea><b>x</b>");
  });
});

describe("popup app - endpoints: Swagger, HTML, nome e descrição", () => {
  const menuItem = (name) => $(`[qa-selector="endpoints-menuitem-export-${name}"]`);
  const SHAPE = { types: ["object"], props: [["id", { types: ["integer"] }], ["nome", { types: ["string"] }]] };

  async function captureOrders() {
    await setup();
    await startMapping();
    await capture({ method: "POST", url: "https://sistema.example.test/api/pedidos/1", headers: [["Content-Type", "application/json"], ["Authorization", "Bearer CANARIO"]], body: '{"cliente":"CANARIO"}', responseContentType: "application/json", responseShape: SHAPE });
    await capture({ url: "https://sistema.example.test/api/clientes", responseContentType: "application/json", responseShape: SHAPE });
  }

  function type(index, name, value) {
    const input = rowControl(index, `endpoints-item-input-${name}`);
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  async function save(index) {
    rowControl(index, "endpoints-item-button-save").click();
    await settle();
  }

  async function exportFrom(name) {
    click("#endpoint-export-docs-button");
    menuItem(name).click();
    await settle();
    return downloads.at(-1);
  }

  const editOf = () => Object.entries(chromeMock.__testUtils.getSessionData()).filter(([key]) => key.startsWith("fakedata-endpoint-edit:")).map(([, value]) => value);

  it("o menu abre pelo teclado, segue o padrão ARIA e fica desligado sem captura", async () => {
    await setup();
    await openEndpoints();
    const button = $("#endpoint-export-docs-button");
    const menu = $("#endpoint-export-docs-menu");
    expect(button.disabled).toBe(true);
    await startMapping();
    await capture({ url: "https://sistema.example.test/api/a" });
    expect(button.disabled).toBe(false);
    expect([button.getAttribute("aria-haspopup"), button.getAttribute("aria-controls"), menu.getAttribute("role")]).toEqual(["menu", menu.id, "menu"]);
    button.click();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(menuItem("openapi-yaml"));
    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(menuItem("openapi-json"));
    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  it.each([
    ["openapi-yaml", /^fakedata-endpoints-sistema\.example\.test-[\d-]+-openapi\.yaml$/, "application/yaml", 'openapi: "3.0.3"'],
    ["openapi-json", /-openapi\.json$/, "application/json", '"openapi": "3.0.3"'],
    ["docs-html", /-documentacao\.html$/, "text/html;charset=utf-8", "<!DOCTYPE html>"]
  ])("exporta %s, apaga a captura e avisa", async (name, filename, mimeType, start) => {
    await captureOrders();
    const file = await exportFrom(name);
    expect(downloads).toHaveLength(1);
    expect(file.filename).toMatch(filename);
    expect(file.type).toBe(mimeType);
    const text = await file.text();
    expect(text).toContain(start);
    expect(text).toContain("/api/pedidos/{pedidoId}");
    expect(text).not.toContain("CANARIO");
    expect(chromeMock.__testUtils.getSessionData()).toEqual({});
    expect($("#endpoint-status").textContent).toContain("A captura foi apagada da extensão.");
    expect($("#endpoint-export-docs-menu").hidden).toBe(true);
    // O botão do menu fica desligado sem captura: o foco vai para Iniciar mapeamento.
    expect(document.activeElement).toBe($("#endpoint-toggle-button"));
  });

  it("Tudo num ZIP traz Postman, Bruno, Swagger nos dois formatos e o HTML", async () => {
    await captureOrders();
    const file = await exportFrom("all");
    expect(file.filename).toMatch(/-completo\.zip$/);
    const paths = Object.keys(readZipText(new Uint8Array(await file.arrayBuffer())));
    [/^postman\/.+postman_collection\.json$/, /^postman\/.+postman_environment\.json$/, /^bruno\/.+\/bruno\.json$/, /^[^/]+-openapi\.yaml$/, /^[^/]+-openapi\.json$/, /^[^/]+-documentacao\.html$/]
      .forEach((pattern) => expect(paths.some((path) => pattern.test(path))).toBe(true));
  });

  it("nome e descrição valem para as exportações sem marcar o cURL como editado", async () => {
    await captureOrders();
    rowControl(1, "endpoints-item-button-expand").click();
    type(1, "name", "Criar pedido");
    type(1, "description", "Cria um pedido.\nPrecisa de login.");
    await save(1);
    expect(editOf()).toEqual([{ name: "Criar pedido", description: "Cria um pedido.\nPrecisa de login.", editedAt: expect.any(Number) }]);
    expect(rowControl(1, "endpoints-item-chip-edited")).toBeNull();
    expect(rowControl(1, "endpoints-item-chip-documented").textContent).toBe("documentado");
    expect(rowControl(1, "endpoints-item-text-notice").textContent).toBe("Nome e descrição salvos. Eles vão para o Swagger, as collections e o HTML.");
    expect(rowControl(1, "endpoints-item-input-name").value).toBe("Criar pedido");
    expect(rowControl(1, "endpoints-item-button-restore").disabled).toBe(true);

    const text = await (await exportFrom("openapi-yaml")).text();
    expect(text).toContain("summary: Criar pedido");
    expect(text).toContain("Precisa de login.");
  });

  it("restaurar o cURL mantém nome e descrição, e apagá-los tira a edição", async () => {
    await captureOrders();
    rowControl(0, "endpoints-item-button-expand").click();
    type(0, "name", "Listar clientes");
    type(0, "curl", "curl 'https://sistema.example.test/api/clientes' -H 'X-E: 1'");
    await save(0);
    expect(editOf()[0]).toMatchObject({ name: "Listar clientes", request: { method: "GET" } });
    expect(rowControl(0, "endpoints-item-chip-edited")).not.toBeNull();

    rowControl(0, "endpoints-item-button-restore").click();
    await settle();
    expect(editOf()).toEqual([{ name: "Listar clientes", description: "", editedAt: expect.any(Number) }]);
    expect(rowControl(0, "endpoints-item-chip-edited")).toBeNull();

    type(0, "name", " ");
    await save(0);
    expect(editOf()).toEqual([]);
    expect(rowControl(0, "endpoints-item-chip-documented")).toBeNull();
  });

  it("com o cURL inválido nada é salvo e o nome digitado continua no campo", async () => {
    await captureOrders();
    rowControl(0, "endpoints-item-button-expand").click();
    type(0, "name", "Não salvo");
    type(0, "curl", "curl 'aberto");
    await save(0);
    expect(editOf()).toEqual([]);
    expect(rowControl(0, "endpoints-item-input-name").value).toBe("Não salvo");
    expect(rowControl(0, "endpoints-item-text-error").hidden).toBe(false);
  });

  it("uma nova captura mantém o rascunho e o foco da descrição", async () => {
    await captureOrders();
    rowControl(0, "endpoints-item-button-expand").click();
    rowControl(0, "endpoints-item-input-description").focus();
    type(0, "description", "rascunho");
    await capture({ url: "https://sistema.example.test/api/clientes" });
    expect(rowControl(0, "endpoints-item-input-description").value).toBe("rascunho");
    expect(document.activeElement).toBe(rowControl(0, "endpoints-item-input-description"));
  });

  it("credencial colada na descrição não é guardada, com aviso, e o texto é escapado na tela", async () => {
    await captureOrders();
    rowControl(0, "endpoints-item-button-expand").click();
    type(0, "name", '"><img src=x>');
    type(0, "description", "</textarea><b>x</b> Bearer CANARIO-1234567 senha: CANARIO-abc");
    await save(0);
    expect(JSON.stringify(chromeMock.__testUtils.getSessionData())).not.toMatch(/CANARIO-(1234567|abc)/);
    expect(rowControl(0, "endpoints-item-text-notice").textContent).toContain("O que parecia credencial foi retirado do texto.");
    const hint = document.getElementById(rowControl(0, "endpoints-item-input-name").getAttribute("aria-describedby"));
    expect(hint.textContent).toContain("o reconhecimento não é completo, então não escreva segredos nesses campos");
    expect(document.querySelector("#endpoint-list img, #endpoint-list b")).toBeNull();
    expect(rowControl(0, "endpoints-item-input-description").value).toBe("</textarea><b>x</b> Bearer [credencial removida] senha: [credencial removida]");
  });
});
