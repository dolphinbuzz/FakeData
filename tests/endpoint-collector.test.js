import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createContentPageDOM } from "./fixtures/dom-factory.js";
import {
  ENDPOINT_COUNT_KEY,
  ENDPOINT_REQUEST_PREFIX,
  ENDPOINT_SESSION_KEY,
  ENDPOINT_SHAPE_SIZE_KEY,
  MAX_REQUESTS_PER_PAGE,
  MAX_TOTAL_REQUESTS
} from "../src/scripts/domain/endpoint-capture.js";
import { TOTAL_SHAPE_BYTES_LIMIT } from "../src/scripts/domain/endpoint-shape.js";

let sessionData;
let failWrites;

function setupChrome() {
  sessionData = {};
  failWrites = false;
  globalThis.chrome = {
    runtime: {
      lastError: null,
      getURL: vi.fn((filePath) => pathToFileURL(resolve(filePath)).href)
    },
    storage: {
      session: {
        get: vi.fn((keys, callback) => callback(Object.fromEntries([].concat(keys).map((key) => [key, sessionData[key]])))),
        set: vi.fn((items, callback) => {
          if (failWrites) {
            chrome.runtime.lastError = { message: "Access to storage is not allowed from this context." };
            callback();
            chrome.runtime.lastError = null;
            return;
          }
          Object.assign(sessionData, items);
          callback();
        })
      }
    }
  };
}

async function loadCollector() {
  vi.resetModules();
  await import("../src/scripts/endpoint-collector.js");
}

function rawRequest(overrides = {}) {
  return {
    type: "fetch",
    method: "GET",
    url: "https://app.example.test/api/users",
    headers: [["authorization", "Bearer segredo"]],
    status: 200,
    durationMs: 10,
    tokenPaths: [],
    ...overrides
  };
}

function postFromPage(data, source = window) {
  window.dispatchEvent(new window.MessageEvent("message", { data, source }));
}

async function settle() {
  for (let index = 0; index < 20; index += 1) await new Promise((resolveTick) => setTimeout(resolveTick, 0));
}

function storedRequests() {
  return Object.entries(sessionData)
    .filter(([key]) => key.startsWith(ENDPOINT_REQUEST_PREFIX))
    .map(([, value]) => value);
}

beforeEach(async () => {
  createContentPageDOM({ url: "https://app.example.test/pagina" });
  setupChrome();
  sessionData[ENDPOINT_SESSION_KEY] = { active: true, origin: "https://app.example.test", tabId: 10 };
  await loadCollector();
});

afterEach(() => {
  delete globalThis.chrome;
  vi.restoreAllMocks();
});

describe("endpoint-collector (content script)", () => {
  it("grava a requisição mascarada numa chave própria do storage.session", async () => {
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest() });
    await settle();
    const [saved] = storedRequests();
    expect(saved).toMatchObject({
      method: "GET",
      url: "https://app.example.test/api/users",
      headers: [["authorization", "Bearer {{authToken}}"]]
    });
    expect(saved.id).toMatch(/^[a-z0-9]+-[a-z0-9]+$/);
    expect(typeof saved.capturedAt).toBe("number");
    expect(JSON.stringify(sessionData)).not.toContain("segredo");
  });

  it("ignora mensagens de outra janela, de outra origem de dados ou com formato inválido", async () => {
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest() }, null);
    postFromPage({ source: "outra-coisa", request: rawRequest() });
    postFromPage("texto");
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest({ method: "HACK" }) });
    await settle();
    expect(storedRequests()).toHaveLength(0);
  });

  it("não grava quando o mapeamento não está ativo ou é de outra origem", async () => {
    sessionData[ENDPOINT_SESSION_KEY] = { active: false, origin: "https://app.example.test" };
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest() });
    await settle();
    sessionData[ENDPOINT_SESSION_KEY] = { active: true, origin: "https://outra.test" };
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest() });
    await settle();
    delete sessionData[ENDPOINT_SESSION_KEY];
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest() });
    await settle();
    expect(storedRequests()).toHaveLength(0);
  });

  it("descarta sem erro quando o storage recusa a gravação e segue funcionando", async () => {
    failWrites = true;
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest() });
    await settle();
    expect(storedRequests()).toHaveLength(0);
    failWrites = false;
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest({ url: "https://app.example.test/b" }) });
    await settle();
    expect(storedRequests().map((item) => item.url)).toEqual(["https://app.example.test/b"]);
  });

  it("segue funcionando depois de um erro do contexto da extensão", async () => {
    chrome.storage.session.get.mockImplementationOnce(() => {
      throw new Error("Extension context invalidated.");
    });
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest() });
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest({ url: "https://app.example.test/c" }) });
    await settle();
    expect(storedRequests().map((item) => item.url)).toEqual(["https://app.example.test/c"]);
  });

  it("respeita o limite de requisições por página carregada", async () => {
    for (let index = 0; index < MAX_REQUESTS_PER_PAGE + 3; index += 1) {
      postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest({ url: `https://app.example.test/r/${index}` }) });
    }
    await settle();
    await vi.waitFor(() => expect(storedRequests().length).toBe(MAX_REQUESTS_PER_PAGE));
    await settle();
    expect(storedRequests()).toHaveLength(MAX_REQUESTS_PER_PAGE);
  });

  it("conta as requisições gravadas e para no teto da sessão inteira (várias páginas)", async () => {
    sessionData[ENDPOINT_COUNT_KEY] = MAX_TOTAL_REQUESTS - 2;
    for (let index = 0; index < 5; index += 1) {
      postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest({ url: `https://app.example.test/t/${index}` }) });
    }
    await settle();
    expect(storedRequests()).toHaveLength(2);
    expect(sessionData[ENDPOINT_COUNT_KEY]).toBe(MAX_TOTAL_REQUESTS);
  });

  it("guarda só a estrutura validada da resposta e soma o tamanho dela", async () => {
    const responseShape = {
      types: ["object"],
      props: [["cpf", { types: ["string"], valor: "CANARIO-VALOR" }], ["529.982.247-25", { types: ["integer"] }]],
      exemplo: "CANARIO-VALOR"
    };
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest({ responseShape, resposta: "CANARIO-VALOR" }) });
    await settle();
    expect(storedRequests()[0].responseShape).toEqual({ types: ["object"], props: [["cpf", { types: ["string"] }]], extra: { types: ["integer"] } });
    expect(JSON.stringify(sessionData)).not.toMatch(/CANARIO|529/);
    expect(sessionData[ENDPOINT_SHAPE_SIZE_KEY]).toBe(JSON.stringify(storedRequests()[0].responseShape).length);
  });

  it("no teto das estruturas, grava a requisição sem a estrutura", async () => {
    sessionData[ENDPOINT_SHAPE_SIZE_KEY] = TOTAL_SHAPE_BYTES_LIMIT - 5;
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest({ responseShape: { types: ["string"] } }) });
    await settle();
    expect(storedRequests()).toHaveLength(1);
    expect(storedRequests()[0].responseShape).toBeNull();
    expect(sessionData[ENDPOINT_SHAPE_SIZE_KEY]).toBe(TOTAL_SHAPE_BYTES_LIMIT - 5);
  });

  it("não instala dois ouvintes na mesma página", async () => {
    await loadCollector();
    postFromPage({ source: "fakedata-endpoint-recorder", request: rawRequest() });
    await settle();
    expect(storedRequests()).toHaveLength(1);
  });
});
