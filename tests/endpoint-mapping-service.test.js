import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { ENDPOINT_COUNT_KEY, ENDPOINT_REQUEST_PREFIX, ENDPOINT_SESSION_KEY } from "../src/scripts/domain/endpoint-capture.js";
import { ENDPOINT_EDIT_PREFIX } from "../src/scripts/domain/endpoint-edit.js";
import {
  checkTabExists,
  clearEndpointMapping,
  isEndpointMappingSupported,
  originMatchPattern,
  readEndpointMapping,
  removeEndpointGroup,
  removeEndpointEdit,
  removeEndpointRequests,
  saveEndpointEdit,
  startEndpointMapping,
  stopEndpointMapping
} from "../src/scripts/services/endpoint-mapping-service.js";

const tab = { id: 10, url: "http://localhost:8080/app?x=1" };
let chromeMock;

const promisify = (fn, ...args) => new Promise((resolve) => fn(...args, (...result) => resolve(result)));

beforeEach(() => {
  chromeMock = createChromeMock({ activeTab: tab });
  globalThis.chrome = chromeMock;
});

afterEach(() => {
  delete globalThis.chrome;
  vi.restoreAllMocks();
});

describe("endpoint-mapping-service", () => {
  it("detecta suporte às APIs necessárias", () => {
    expect(isEndpointMappingSupported()).toBe(true);
    delete chromeMock.storage.session;
    expect(isEndpointMappingSupported()).toBe(false);
  });

  it("monta o padrão de correspondência sem porta", () => {
    expect(originMatchPattern("http://localhost:8080")).toBe("http://localhost/*");
    expect(originMatchPattern("https://app.example.test")).toBe("https://app.example.test/*");
  });

  it("inicia: libera o storage.session ao content script, registra os scripts e injeta na aba", async () => {
    const [error] = await promisify(startEndpointMapping, tab);
    expect(error).toBeNull();
    expect(chromeMock.__testUtils.getSessionAccessLevel()).toBe("TRUSTED_AND_UNTRUSTED_CONTEXTS");
    expect(chromeMock.__testUtils.getSessionData()[ENDPOINT_SESSION_KEY]).toMatchObject({
      active: true,
      tabId: 10,
      origin: "http://localhost:8080"
    });
    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([
      { id: "fakedata-endpoint-recorder", js: ["src/scripts/endpoint-recorder.js"], matches: ["http://localhost/*"], runAt: "document_start", world: "MAIN", persistAcrossSessions: false },
      { id: "fakedata-endpoint-collector", js: ["src/scripts/endpoint-collector.js"], matches: ["http://localhost/*"], runAt: "document_start", persistAcrossSessions: false }
    ]);
    expect(chromeMock.scripting.executeScript.mock.calls.map(([details]) => details)).toEqual([
      { target: { tabId: 10 }, files: ["src/scripts/endpoint-collector.js"] },
      { target: { tabId: 10 }, files: ["src/scripts/endpoint-recorder.js"], world: "MAIN" }
    ]);
  });

  it("iniciar de novo substitui os scripts registrados em vez de falhar por id duplicado", async () => {
    await promisify(startEndpointMapping, tab);
    const [error] = await promisify(startEndpointMapping, tab);
    expect(error).toBeNull();
    expect(chromeMock.__testUtils.getRegisteredScripts()).toHaveLength(2);
  });

  it("desfaz tudo se não conseguir injetar na aba", async () => {
    chromeMock = createChromeMock({ activeTab: tab, scriptingExecuteScript: false });
    globalThis.chrome = chromeMock;
    const [error] = await promisify(startEndpointMapping, tab);
    expect(error.message).toBe("Cannot access contents");
    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([]);
    expect(chromeMock.__testUtils.getSessionAccessLevel()).toBe("TRUSTED_CONTEXTS");
    expect(chromeMock.__testUtils.getSessionData()[ENDPOINT_SESSION_KEY].active).toBe(false);
  });

  it("devolve o erro quando uma API lança de forma síncrona", async () => {
    chromeMock.storage.session.setAccessLevel.mockImplementationOnce(() => {
      throw new Error("Extension context invalidated.");
    });
    const [error] = await promisify(startEndpointMapping, tab);
    expect(error.message).toBe("Extension context invalidated.");
  });

  it("finalizar para a captura, mantém os dados e marca aba fechada quando pedido", async () => {
    await promisify(startEndpointMapping, tab);
    chromeMock.__testUtils.setSessionData({ [`${ENDPOINT_REQUEST_PREFIX}a`]: { id: "a", capturedAt: 2 } });
    await promisify(stopEndpointMapping, { tabClosed: true });
    const data = chromeMock.__testUtils.getSessionData();
    expect(data[ENDPOINT_SESSION_KEY]).toMatchObject({ active: false, tabClosed: true, origin: "http://localhost:8080" });
    expect(data[`${ENDPOINT_REQUEST_PREFIX}a`]).toBeDefined();
    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([]);
    expect(chromeMock.__testUtils.getSessionAccessLevel()).toBe("TRUSTED_CONTEXTS");
  });

  it("lê as requisições em ordem de captura", async () => {
    chromeMock.__testUtils.setSessionData({
      [ENDPOINT_SESSION_KEY]: { active: true },
      [`${ENDPOINT_REQUEST_PREFIX}b`]: { id: "b", capturedAt: 5 },
      [`${ENDPOINT_REQUEST_PREFIX}a`]: { id: "a", capturedAt: 1 },
      [ENDPOINT_COUNT_KEY]: 7,
      outra: { id: "x" }
    });
    const [data, error] = await promisify(readEndpointMapping);
    expect(error).toBeNull();
    expect(data.session).toEqual({ active: true });
    expect(data.total).toBe(7);
    expect(data.requests.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("informa erro de leitura sem quebrar", async () => {
    chromeMock.storage.session.get.mockImplementationOnce((keys, callback) => {
      chromeMock.runtime.lastError = { message: "falhou" };
      callback();
      chromeMock.runtime.lastError = null;
    });
    const [data, error] = await promisify(readEndpointMapping);
    expect(data).toEqual({ session: null, requests: [], total: 0, edits: {} });
    expect(error.message).toBe("falhou");
  });

  it("descartar apaga a sessão, as requisições e as edições de cURL, mas não outras chaves", async () => {
    await promisify(startEndpointMapping, tab);
    chromeMock.__testUtils.setSessionData({ [`${ENDPOINT_REQUEST_PREFIX}a`]: { id: "a" }, [`${ENDPOINT_EDIT_PREFIX}GET x`]: { request: {} }, [ENDPOINT_COUNT_KEY]: 1, outra: 1 });
    const [error] = await promisify(clearEndpointMapping);
    expect(error).toBeNull();
    expect(chromeMock.__testUtils.getSessionData()).toEqual({ outra: 1 });
    expect(chromeMock.__testUtils.getRegisteredScripts()).toEqual([]);
  });

  it("remove requisições pelos ids", async () => {
    chromeMock.__testUtils.setSessionData({ [`${ENDPOINT_REQUEST_PREFIX}a`]: { id: "a" }, [`${ENDPOINT_REQUEST_PREFIX}b`]: { id: "b" } });
    await promisify(removeEndpointRequests, ["a"]);
    await promisify(removeEndpointRequests, []);
    expect(Object.keys(chromeMock.__testUtils.getSessionData())).toEqual([`${ENDPOINT_REQUEST_PREFIX}b`]);
  });

  it("lê, grava e apaga a edição do cURL de um grupo", async () => {
    const edit = { request: { method: "PUT", url: "https://a.test/x" }, editedAt: 1 };
    expect(await promisify(saveEndpointEdit, "PUT https://a.test/x", edit)).toEqual([null]);
    let [data] = await promisify(readEndpointMapping);
    expect(data.edits).toEqual({ "PUT https://a.test/x": edit });
    expect(chromeMock.__testUtils.getSessionData()[`${ENDPOINT_EDIT_PREFIX}PUT https://a.test/x`]).toEqual(edit);
    expect(await promisify(removeEndpointEdit, "PUT https://a.test/x")).toEqual([null]);
    [data] = await promisify(readEndpointMapping);
    expect(data.edits).toEqual({});
  });

  it("remover um grupo apaga as requisições e a edição dele", async () => {
    chromeMock.__testUtils.setSessionData({
      [`${ENDPOINT_REQUEST_PREFIX}a`]: { id: "a" },
      [`${ENDPOINT_REQUEST_PREFIX}b`]: { id: "b" },
      [`${ENDPOINT_EDIT_PREFIX}G`]: { request: {} },
      [`${ENDPOINT_EDIT_PREFIX}H`]: { request: {} }
    });
    await promisify(removeEndpointGroup, ["a"], "G");
    expect(Object.keys(chromeMock.__testUtils.getSessionData())).toEqual([`${ENDPOINT_REQUEST_PREFIX}b`, `${ENDPOINT_EDIT_PREFIX}H`]);
  });

  it("informa erro ao gravar a edição", async () => {
    chromeMock.storage.session.set.mockImplementationOnce((items, callback) => {
      chromeMock.runtime.lastError = { message: "cota" };
      callback();
      chromeMock.runtime.lastError = null;
    });
    const [error] = await promisify(saveEndpointEdit, "K", { request: {} });
    expect(error.message).toBe("cota");
  });

  it("confere se a aba ainda existe", async () => {
    expect(await promisify(checkTabExists, 10)).toEqual([true]);
    expect(await promisify(checkTabExists, 99)).toEqual([false]);
    expect(await promisify(checkTabExists, null)).toEqual([false]);
  });
});
