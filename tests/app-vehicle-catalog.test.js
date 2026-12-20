import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click } from "./helpers/interaction.js";

let chromeMock;
let appUtils;

beforeEach(async () => {
  createPopupDOM();
  chromeMock = createChromeMock({ scanFields: scannedFields });
  appUtils = await loadApp(chromeMock);
});

afterEach(() => {
  appUtils.cleanup();
});

describe("popup app - catálogo de veículos", () => {
  it("adiciona, edita e remove itens do catálogo de veículos", async () => {
    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");

    document.querySelector("#vehicle-brand-input").value = "Troller";
    document.querySelector("#vehicle-model-input").value = "T4";
    click("#vehicle-add-button");
    await nextTick();
    expect(appUtils.getStorageData()["fakedata-vehicle-catalog"]).toEqual([{ marca: "Troller", modelos: ["T4"] }]);
    expect(document.querySelector("#vehicle-catalog-status").textContent).toBe("Veículo cadastrado.");

    click("[data-edit-brand='Troller']");
    await nextTick();
    expect(document.querySelector("#mapping-modal").hidden).toBe(false);
    expect(document.querySelector("#mapping-modal-title").textContent).toBe("Renomear marca");
    document.querySelector("#mapping-name-input").value = "Lexus";
    click("#mapping-modal-confirm");
    await nextTick();
    await nextTick();
    expect(appUtils.getStorageData()["fakedata-vehicle-catalog"][0].marca).toBe("Lexus");

    click("[data-edit-model][data-model='T4']");
    expect(document.querySelector("#mapping-modal").hidden).toBe(true);
    await nextTick();
    expect(document.querySelector("#vehicle-brand-input").value).toBe("Lexus");
    expect(document.querySelector("#vehicle-model-input").value).toBe("T4");
    click("#vehicle-add-button");
    await nextTick();
    expect(appUtils.getStorageData()["fakedata-vehicle-catalog"][0].modelos).toEqual(["T4"]);

    click("[data-remove-brand='Lexus']");
    await nextTick();
    expect(appUtils.getStorageData()["fakedata-vehicle-catalog"]).toEqual([]);
  });

  it("remove apenas o modelo selecionado", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({
      scanFields: scannedFields,
      vehicleCatalog: [{ marca: "Troller", modelos: ["T4", "Pantanal"] }],
    });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");

    click("[data-remove-model='Troller'][data-model='T4']");
    await nextTick();

    expect(appUtils.getStorageData()["fakedata-vehicle-catalog"]).toEqual([{ marca: "Troller", modelos: ["Pantanal"] }]);
    expect(document.querySelector("#vehicle-catalog-list").textContent).not.toContain("T4");
  });

  it("cancelar renomeação de marca não exibe erro", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({
      scanFields: scannedFields,
      vehicleCatalog: [{ marca: "Troller", modelos: ["T4"] }],
    });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");

    click("[data-edit-brand='Troller']");
    click("#mapping-modal-cancel");
    await nextTick();

    expect(document.querySelector("#vehicle-catalog-status").textContent).not.toContain("Informe uma marca.");
    expect(appUtils.getStorageData()["fakedata-vehicle-catalog"][0].marca).toBe("Troller");
  });

  it("informa falha ao salvar o catálogo de veículos", async () => {
    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");
    document.querySelector("#vehicle-brand-input").value = "Troller";
    document.querySelector("#vehicle-model-input").value = "T4";
    chromeMock.storage.local.set.mockImplementation((items, callback = () => {}) => {
      chromeMock.runtime.lastError = { message: "quota excedida" };
      callback();
      chromeMock.runtime.lastError = null;
    });

    click("#vehicle-add-button");

    expect(document.querySelector("#vehicle-catalog-status").textContent).toBe("Não foi possível salvar o catálogo.");
  });

  it("informa conflito ao renomear marca para um nome já cadastrado", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({
      scanFields: scannedFields,
      vehicleCatalog: [
        { marca: "Troller", modelos: ["T4"] },
        { marca: "Agrale", modelos: ["Marruá"] },
      ],
    });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");
    click("[data-edit-brand='Troller']");
    await nextTick();

    document.querySelector("#mapping-name-input").value = "Agrale";
    click("#mapping-modal-confirm");
    await nextTick();
    await nextTick();

    expect(document.querySelector("#vehicle-catalog-status").textContent).toBe("Essa marca já está cadastrada.");
    expect(appUtils.getStorageData()["fakedata-vehicle-catalog"].map((entry) => entry.marca)).toEqual(["Troller", "Agrale"]);
  });

  it("valida modelo ausente ao cadastrar veículo", () => {
    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");
    document.querySelector("#vehicle-brand-input").value = "Troller";

    click("#vehicle-add-button");

    expect(document.querySelector("#vehicle-catalog-status").textContent).toBe("Informe um modelo.");
  });

  it("valida nome vazio ao renomear marca e permite cancelar", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({
      scanFields: scannedFields,
      vehicleCatalog: [{ marca: "Troller", modelos: ["T4"] }],
    });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");
    click("[data-edit-brand='Troller']");
    await nextTick();

    document.querySelector("#mapping-name-input").value = "";
    click("#mapping-modal-confirm");
    expect(document.querySelector("#mapping-modal-error").textContent).toBe("Informe um nome para continuar.");

    click("#mapping-modal-cancel");
    await nextTick();
    expect(appUtils.getStorageData()["fakedata-vehicle-catalog"][0].marca).toBe("Troller");
  });
});

describe("popup app - catálogo de veículos: marcas padrão e personalizadas", () => {
  async function reloadWith(vehicleCatalog) {
    appUtils.cleanup();
    chromeMock = createChromeMock({ scanFields: scannedFields, vehicleCatalog });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);
    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");
  }

  function brandEntries() {
    return [...document.querySelectorAll("#vehicle-catalog-list details.vehicle-brand-row")];
  }

  function brandEntry(name) {
    return brandEntries().find((entry) => entry.querySelector(".vehicle-brand-name").textContent === name);
  }

  it("sem marcas personalizadas mostra as marcas padrão recolhidas, só leitura", () => {
    click("[data-type='vehicle']");
    click("#open-vehicle-catalog-button");

    const list = document.querySelector("#vehicle-catalog-list");
    expect(list.textContent).not.toContain("Nenhum veículo personalizado cadastrado.");
    const entries = brandEntries();
    expect(entries.map((entry) => entry.querySelector(".vehicle-brand-name").textContent)).toEqual([
      "BYD", "Chevrolet", "Fiat", "Ford", "Honda", "Hyundai", "Jeep", "Kia", "Nissan", "Renault", "Toyota", "Volkswagen"
    ]);
    expect(entries.every((entry) => !entry.open)).toBe(true);
    const toyota = brandEntry("Toyota");
    expect(toyota.querySelector("summary .vehicle-origin-badge").textContent).toBe("Padrão");
    expect(toyota.querySelector(".vehicle-models").textContent).toContain("Corolla");
    expect(list.querySelector("[data-edit-brand], [data-remove-brand], [data-edit-model], [data-remove-model]")).toBeNull();
  });

  it("marca personalizada entra na ordem alfabética com etiqueta e ações de edição", async () => {
    await reloadWith([{ marca: "Agrale", modelos: ["Marruá"] }]);

    const entries = brandEntries();
    expect(entries[0].querySelector(".vehicle-brand-name").textContent).toBe("Agrale");
    expect(entries).toHaveLength(13);
    const agrale = brandEntry("Agrale");
    expect(agrale.querySelector("summary .vehicle-origin-badge").textContent).toBe("Personalizada");
    expect(agrale.querySelector("[data-edit-brand='Agrale']")).not.toBeNull();
    expect(agrale.querySelector("[data-remove-brand='Agrale']")).not.toBeNull();
    expect(agrale.querySelector("[data-remove-model='Agrale'][data-model='Marruá']")).not.toBeNull();
  });

  it("modelo do usuário numa marca padrão aparece junto dela e só ele pode ser editado ou excluído", async () => {
    await reloadWith([{ marca: "toyota", modelos: ["Etios"] }]);

    expect(brandEntries().filter((entry) => /toyota/i.test(entry.querySelector(".vehicle-brand-name").textContent))).toHaveLength(1);
    const toyota = brandEntry("Toyota");
    expect(toyota.querySelector("summary .vehicle-origin-badge").textContent).toBe("Padrão");
    expect(toyota.querySelector("[data-edit-brand], [data-remove-brand]")).toBeNull();
    expect(toyota.querySelector("[data-model='Corolla']")).toBeNull();
    expect(toyota.querySelector("[data-edit-model][data-model='Etios']")).not.toBeNull();

    toyota.open = true;
    click("[data-remove-model='Toyota'][data-model='Etios']");
    await nextTick();

    expect(appUtils.getStorageData()["fakedata-vehicle-catalog"]).toEqual([]);
    const after = brandEntry("Toyota");
    expect(after.querySelector(".vehicle-models").textContent).not.toContain("Etios");
    expect(after.querySelector(".vehicle-models").textContent).toContain("Corolla");
    // A marca aberta continua aberta depois de salvar.
    expect(after.open).toBe(true);
  });

  it("escapa marca e modelo personalizados", async () => {
    await reloadWith([{ marca: "<img src=x onerror=alert(1)>", modelos: ["<b>M</b>"] }]);

    const list = document.querySelector("#vehicle-catalog-list");
    expect(list.querySelector("img, b")).toBeNull();
    expect(list.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(list.textContent).toContain("<b>M</b>");
  });
});
