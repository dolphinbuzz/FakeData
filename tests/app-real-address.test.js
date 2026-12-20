import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, getResultFieldValues } from "./helpers/interaction.js";
import { clearAddressApiCache } from "../src/scripts/domain/address-api.js";
import { REAL_CEPS } from "../src/scripts/data/real-ceps.js";

const addressFields = [
  { key: "#cep::0", selector: "#cep", label: "CEP", inferredType: "cep", tagName: "input", inputType: "text", selectorRule: "id", selectorStatus: "stable" },
  { key: "#rua::1", selector: "#rua", label: "Rua", inferredType: "address", tagName: "input", inputType: "text", selectorRule: "id", selectorStatus: "stable" },
  { key: "#cidade::2", selector: "#cidade", label: "Cidade", inferredType: "city", tagName: "input", inputType: "text", selectorRule: "id", selectorStatus: "stable" },
  { key: "#uf::3", selector: "#uf", label: "UF", inferredType: "state", tagName: "input", inputType: "text", selectorRule: "id", selectorStatus: "stable" },
  { key: "#lat::4", selector: "#lat", label: "Latitude", inferredType: "latitude", tagName: "input", inputType: "text", selectorRule: "id", selectorStatus: "stable" }
];

let chromeMock;
let appUtils;

// Resposta simulada da BrasilAPI: dados da lista com a rua marcada "(API)".
function apiFetch() {
  return vi.fn((url) => {
    const cep = String(url).split("/").pop();
    const entry = REAL_CEPS.find((item) => item.cep === cep);
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({
        cep,
        state: entry.state,
        city: entry.city,
        neighborhood: entry.neighborhood || null,
        street: `${entry.street || "Rua"} (API)`,
        location: { type: "Point", coordinates: { latitude: "-10.5", longitude: "-50.5" } }
      })
    });
  });
}

function valueFor(label) {
  const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
  return getResultFieldValues()[labels.indexOf(label)];
}

function cepCalls(fetchMock) {
  return fetchMock.mock.calls.filter(([url]) => String(url).includes("/api/cep/v2/"));
}

async function setup(scanFields = []) {
  createPopupDOM();
  chromeMock = createChromeMock({ scanFields });
  appUtils = await loadApp(chromeMock);
}

afterEach(() => {
  appUtils.cleanup();
  clearAddressApiCache();
  globalThis.fetch = undefined;
});

describe("popup app - endereços reais com a BrasilAPI", () => {
  beforeEach(() => setup());

  it("Gerar sem CEP consulta a BrasilAPI uma vez, com estado de carregando", async () => {
    const fetchMock = apiFetch();
    globalThis.fetch = fetchMock;
    click("#generator-tab");
    click("[data-type='person']");
    document.querySelector("#city-input").value = "Santos";

    click("#generate-button");

    const button = document.querySelector("#generate-button");
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.disabled).toBe(false);
    expect(document.querySelector("#batch-status").textContent).toBe("Buscando endereço real na BrasilAPI...");

    await vi.waitFor(() => expect(button.hasAttribute("aria-busy")).toBe(false));
    expect(cepCalls(fetchMock)).toHaveLength(1);
    expect(cepCalls(fetchMock)[0][0]).toBe("https://brasilapi.com.br/api/cep/v2/11010010");
    expect(valueFor("CEP")).toBe("11010-010");
    expect(valueFor("Endereço")).toBe("Rua Cidade de Toledo (API)");
    expect(valueFor("Bairro")).toBe("Centro");
    expect(valueFor("Cidade")).toBe("Santos");
    expect(valueFor("Estado")).toBe("SP - São Paulo");
    expect(valueFor("Latitude")).toBe("-10.500000");
    expect(valueFor("Longitude")).toBe("-50.500000");
    expect(document.querySelector("#batch-status").textContent).toBe("1 registro gerado.");
  });

  it("gerações automáticas (troca de tipo) não consultam a API", () => {
    const fetchMock = apiFetch();
    globalThis.fetch = fetchMock;
    click("#generator-tab");
    click("[data-type='company']");
    click("[data-type='person']");
    expect(cepCalls(fetchMock)).toHaveLength(0);
    // Mesmo sem a API, o endereço exibido já é real e coerente.
    const entry = REAL_CEPS.find((item) => item.cep === valueFor("CEP").replace("-", ""));
    expect(valueFor("Cidade")).toBe(entry.city);
  });

  it("sem rede usa os dados da lista local e avisa", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    globalThis.fetch = fetchMock;
    click("#generator-tab");
    click("[data-type='person']");
    document.querySelector("#city-input").value = "Santos";

    click("#generate-button");
    await vi.waitFor(() => expect(document.querySelector("#batch-status").textContent)
      .toBe("1 registro gerado. BrasilAPI indisponível; endereços da lista local usados."));
    expect(valueFor("Endereço")).toBe("Rua Cidade de Toledo");
    expect(valueFor("Latitude")).toBe("-23.960830");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("com seed não chama a rede e repete o mesmo endereço", () => {
    const fetchMock = apiFetch();
    globalThis.fetch = fetchMock;
    click("#generator-tab");
    click("[data-type='company']");
    document.querySelector("#seed-value").value = "qa-seed";

    click("#generate-button");
    const primeiro = getResultFieldValues();
    click("#generate-button");

    expect(getResultFieldValues()).toEqual(primeiro);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("empresa em lote: uma chamada por CEP distinto, todas espaçadas", async () => {
    const fetchMock = apiFetch();
    globalThis.fetch = fetchMock;
    click("#generator-tab");
    click("[data-type='company']");
    const ufSelect = document.querySelector("#uf-select");
    ufSelect.value = "RJ";
    document.querySelector("#batch-size").value = "2";

    click("#generate-button");
    await vi.waitFor(() => expect(document.querySelector("#batch-status").textContent).toBe("2 registros gerados."), { timeout: 3000 });

    expect(cepCalls(fetchMock)).toHaveLength(2);
    expect(valueFor("Estado")).toBe("RJ - Rio de Janeiro");
    expect(valueFor("Endereço")).toMatch(/\(API\)$/);
  });

  it("lote inválido mostra o erro sem consultar a API", () => {
    const fetchMock = apiFetch();
    globalThis.fetch = fetchMock;
    click("#generator-tab");
    click("[data-type='person']");
    document.querySelector("#batch-size").value = "0";
    click("#generate-button");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.querySelector("#generate-button").hasAttribute("aria-busy")).toBe(false);
    expect(document.querySelector("#batch-status").textContent).not.toBe("");
  });

  it("um clique novo descarta a resposta da geração anterior", async () => {
    const fetchMock = apiFetch();
    globalThis.fetch = fetchMock;
    click("#generator-tab");
    click("[data-type='person']");
    document.querySelector("#city-input").value = "Santos";
    click("#generate-button");
    document.querySelector("#city-input").value = "Blumenau";
    click("#generate-button");

    await vi.waitFor(() => expect(valueFor("Cidade")).toBe("Blumenau"), { timeout: 3000 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(valueFor("Cidade")).toBe("Blumenau");
  });
});

describe("popup app - Preencher todos com endereço real", () => {
  function respondFillAll() {
    const sent = [];
    const original = chromeMock.tabs.sendMessage.getMockImplementation();
    chromeMock.tabs.sendMessage.mockImplementation((tabId, message, callback) => {
      if (message.action === ACTIONS.FILL_ALL) {
        sent.push(message);
        callback({ filled: message.fields.length, total: message.fields.length, failed: [] });
      } else original(tabId, message, callback);
    });
    return sent;
  }

  it("CEP, rua, cidade, UF e latitude mapeados saem do mesmo endereço da API", async () => {
    await setup(addressFields);
    const fetchMock = apiFetch();
    globalThis.fetch = fetchMock;
    const sent = respondFillAll();

    click("#fill-all-button");
    expect(document.querySelector("#page-fields-status").textContent).toBe("Buscando endereço real na BrasilAPI...");
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    const [cep, rua, cidade, uf, latitude] = sent[0].fields.map((field) => field.value);
    const entry = REAL_CEPS.find((item) => item.cep === cep.replace("-", ""));
    expect(cepCalls(fetchMock)).toHaveLength(1);
    expect(rua).toBe(`${entry.street || "Rua"} (API)`);
    expect(cidade).toBe(entry.city);
    expect(uf.startsWith(`${entry.state} - `)).toBe(true);
    expect(latitude).toBe("-10.500000");
  });

  it("sem campos de endereço preenche na hora, sem chamar a API", async () => {
    await setup([addressFields[0]].map((field) => ({ ...field, inferredType: "email", inputType: "email" })));
    const fetchMock = apiFetch();
    globalThis.fetch = fetchMock;
    const sent = respondFillAll();

    click("#fill-all-button");

    expect(sent).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sem fetch no ambiente preenche na hora com a lista local", async () => {
    await setup(addressFields);
    const sent = respondFillAll();
    await nextTick();

    click("#fill-all-button");

    expect(sent).toHaveLength(1);
    const [cep, rua, cidade] = sent[0].fields.map((field) => field.value);
    const entry = REAL_CEPS.find((item) => item.cep === cep.replace("-", ""));
    expect(cidade).toBe(entry.city);
    expect(entry.street ? rua : "").toBe(entry.street);
  });
});
