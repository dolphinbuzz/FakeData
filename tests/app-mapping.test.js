import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";
import { mergeVehicleCatalogs } from "../src/scripts/data/vehicle-catalog.js";
import { REAL_CEPS } from "../src/scripts/data/real-ceps.js";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, pressShortcut, expectSentAction, getLastSentMessage, getPageFieldsStatus, getMappedFields, getResultFieldValues } from "./helpers/interaction.js";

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

describe("popup app - mapeamento de campos", () => {
  it("ordena os tipos e filtra cada seletor sem alterar o valor atual", () => {
    const rows = document.querySelectorAll(".page-field");
    const firstSearch = rows[0].querySelector(".page-field-type-search");
    const firstType = rows[0].querySelector(".page-field-type");
    const originalType = firstType.value;
    const firstMenu = firstType.parentElement.querySelector(".page-field-type-menu");
    const secondOptions = rows[1].querySelectorAll(".page-field-type-option");
    const labels = [...rows[0].querySelectorAll(".page-field-type-option")].map((option) => option.textContent);

    expect(labels).toEqual([...labels].sort((first, second) =>
      first.localeCompare(second, "pt-BR", { sensitivity: "base" })
    ));
    expect(labels).toEqual(expect.arrayContaining([
      "Cor",
      "Data de abertura",
      "Inscrição Estadual",
      "Segmento"
    ]));
    expect(firstMenu.hidden).toBe(true);

    firstType.click();
    expect(firstMenu.hidden).toBe(false);
    expect(firstMenu.contains(firstSearch)).toBe(true);

    firstSearch.value = "sem-correspondencia";
    firstSearch.dispatchEvent(new Event("input", { bubbles: true }));
    expect(rows[0].querySelectorAll(".page-field-type-option")).toHaveLength(0);
    expect(rows[0].querySelector(".page-field-type-no-results").hidden).toBe(false);
    expect(firstType.value).toBe(originalType);

    firstSearch.value = "ENDERECO";
    firstSearch.dispatchEvent(new Event("input", { bubbles: true }));

    expect([...rows[0].querySelectorAll(".page-field-type-option")].map((option) => option.value))
      .toEqual(["ip", "mac", "address"]);
    expect(firstType.value).toBe(originalType);
    expect(rows[1].querySelectorAll(".page-field-type-option")).toHaveLength(secondOptions.length);

    rows[0].querySelector('.page-field-type-option[value="address"]').click();
    expect(getMappedFields()[0].type).toBe("address");
    expect(firstType.querySelector(".page-field-type-value").textContent).toBe("Rua");
    expect(firstMenu.hidden).toBe(true);

    firstType.focus();
    firstType.dispatchEvent(new KeyboardEvent("keydown", {
      key: "ArrowDown",
      bubbles: true,
      cancelable: true,
    }));
    expect(firstMenu.hidden).toBe(false);
    expect(document.activeElement).toBe(firstSearch);

    firstSearch.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    }));
    expect(firstMenu.hidden).toBe(true);
    expect(document.activeElement).toBe(firstType);
  });

  it("navega pelo menu pesquisável com teclado e fecha ao sair do controle", () => {
    const row = document.querySelector(".page-field");
    const trigger = row.querySelector(".page-field-type");
    const control = row.querySelector(".page-field-type-control");
    const menu = row.querySelector(".page-field-type-menu");
    const search = row.querySelector(".page-field-type-search");

    trigger.dispatchEvent(new KeyboardEvent("keydown", {
      key: "ArrowDown",
      bubbles: true,
      cancelable: true,
    }));
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(search);

    search.value = "a";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    const options = () => [...control.querySelectorAll(".page-field-type-option")];
    expect(options().length).toBeGreaterThan(1);

    search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(options()[0]);
    options()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(options()[1]);
    options()[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(options()[0]);
    options()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(options().at(-1));
    options().at(-1).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(options()[0]);
    options()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(options().at(-1));
    options().at(-1).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);

    trigger.click();
    search.value = "phone";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    control.querySelector('.page-field-type-option[value="phone"]').click();
    expect(trigger.value).toBe("phone");
    expect(menu.hidden).toBe(true);

    trigger.click();
    expect(menu.hidden).toBe(false);
    row.querySelector(".page-field-selector").click();
    expect(menu.hidden).toBe(true);
  });

  it("escaneia campos da aba ativa e renderiza os mapeamentos encontrados", async () => {
    expect(chromeMock.tabs.sendMessage).toHaveBeenCalledWith(
      10, // tabId da aba ativa
      { action: ACTIONS.SCAN_FIELDS },
      expect.any(Function)
    );
    expect(getPageFieldsStatus()).toBe(
      "2 campo(s) encontrado(s). Selecione o tipo e ajuste o seletor se necessário."
    );
    expect(getMappedFields().map((f) => f.label)).toEqual(["E-mail", "CPF"]);
    expect(getMappedFields().map((f) => f.selector)).toEqual(["#email", "#cpf"]);
    expect(getMappedFields().map((f) => f.type)).toEqual(["email", "cpf"]);
  });

  it("carrega o catálogo salvo e gera marca e modelo vinculados", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({
      scanFields: scannedFields,
      vehicleCatalog: [{ marca: "Ford", modelos: ["Ka", "Ranger"] }],
    });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    // Sorteia a Ford no catálogo combinado (padrão + personalizado) e o último modelo dela.
    const fordIndex = mergeVehicleCatalogs([{ marca: "Ford", modelos: ["Ka"] }]).findIndex((entry) => entry.marca === "Ford");
    const brandCount = mergeVehicleCatalogs([]).length;
    // Um valor fixo no meio da faixa da Ford também cai no último modelo dela (Ka).
    vi.spyOn(Math, "random").mockReturnValue((fordIndex + 0.5) / brandCount);
    click("[data-type='vehicle']");
    vi.restoreAllMocks();

    expect(document.querySelector("#vehicle-catalog-list").textContent).toContain("Ford");
    expect(document.querySelector("#vehicle-catalog-list").textContent).toContain("Ka");
    expect(document.querySelector("#vehicle-catalog-list").textContent).toContain("Ranger");
    const values = getResultFieldValues();
    expect(values).toContain("Ford");
    // O modelo personalizado (Ka) entra junto do modelo padrão da Ford (Ranger).
    expect(values[1]).toBe("Ka");
  });

  it("sinaliza campos obrigatórios detectados no escaneamento", () => {
    const cpfRow = [...document.querySelectorAll(".page-field")]
      .find((row) => row.querySelector(".page-field-label").textContent === "CPF");

    expect(cpfRow.querySelector(".field-required").textContent).toBe("obrigatório");
  });

  it("abre e preenche mapeamento salvo com campo vindo do antigo template de formulário", async () => {
    // Formato gravado pela funcionalidade removida (buildTemplateFields + persistPageMapping):
    // selectorStatus "template", chave "<template>-<índice>-<timestamp>" e seletor informado depois.
    appUtils.cleanup();
    chromeMock = createChromeMock({
      scanFields: scannedFields,
      profiles: [{
        id: "profile-template",
        name: "Checkout antigo",
        pageUrl: "https://sistema.example.test/cadastro",
        fields: [
          { ...scannedFields[0], dataType: "email" },
          {
            key: "checkout-11-1700000000000",
            selector: "#cvv",
            label: "CVV",
            dataType: "cardCvv",
            fixed: false,
            fixedValue: "",
            selectorRule: "",
            selectorStatus: "template",
            selectorSuggestion: "",
            locatorName: ""
          },
          {
            key: "checkout-0-1700000000000",
            selector: "",
            label: "Nome completo",
            dataType: "name",
            fixed: false,
            fixedValue: "",
            selectorRule: "",
            selectorStatus: "template",
            selectorSuggestion: "",
            locatorName: ""
          }
        ],
      }],
    });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    const profileSelect = document.querySelector("#saved-mappings-select");
    profileSelect.value = "profile-template";
    profileSelect.dispatchEvent(new Event("change", { bubbles: true }));

    expect(getMappedFields().map((field) => field.selector)).toEqual(["#email", "#cvv", ""]);
    expect(document.querySelector("#page-fields").textContent).not.toMatch(/template/i);
    const cvvRow = document.querySelectorAll(".page-field")[1];
    // O seletor digitado à mão nunca foi verificado: passa a ser tratado como frágil.
    expect(cvvRow.querySelector(".field-warning").textContent).toBe("Seletor frágil");
    expect(document.querySelectorAll(".page-field")[2].querySelector(".field-warning")).toBeNull();

    appUtils.clearSentMessages();
    click("#fill-all-button");
    const fillAllMessage = getLastSentMessage(chromeMock, ACTIONS.FILL_ALL);
    expect(fillAllMessage.fields.map((field) => field.selector)).toEqual(["#email", "#cvv", ""]);
    expect(fillAllMessage.fields[1].value).toMatch(/^\d{3,4}$/);
    expect(getPageFieldsStatus()).toBe("3 de 3 campo(s) preenchido(s).");
  });

  it("mantém coerência entre UF, cidade e DDD do telefone", () => {
    const ufSelect = document.querySelector("#uf-select");
    ufSelect.value = "SP";
    ufSelect.dispatchEvent(new Event("change"));

    for (let i = 0; i < 5; i++) {
      click("#generate-button");
      const values = Object.fromEntries(
        [...document.querySelectorAll("#result-fields .result-field")].map((row) => [
          row.querySelector(".field-label").textContent,
          row.querySelector(".field-value").textContent
        ])
      );
      expect(["São Paulo", "Campinas", "Santos", "Ribeirão Preto"]).toContain(values.Cidade);
      expect(values.Telefone).toMatch(/^\(1[1-9]\) 9\d{4}-\d{4}$/);
    }
  });

  it("respeita a UF selecionada", async () => {
    const ufSelect = document.querySelector("#uf-select");
    ufSelect.value = "SP";
    ufSelect.dispatchEvent(new Event("change"));

    for (let i = 0; i < 3; i++) {
      click("#generate-button");
      const estadoField = [...document.querySelectorAll("#result-fields .result-field")]
        .find((row) => row.querySelector(".field-label").textContent === "Estado");
      expect(estadoField.querySelector(".field-value").textContent).toBe("SP - São Paulo");
    }
  });

  it("exibe o cadastro de veículos em modal somente no tipo Veículo", async () => {
    const trigger = document.querySelector("#open-vehicle-catalog-button");
    expect(trigger.hidden).toBe(true);

    click("[data-type='vehicle']");
    expect(trigger.hidden).toBe(false);

    click("#open-vehicle-catalog-button");
    expect(document.querySelector("#vehicle-catalog-modal").hidden).toBe(false);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.querySelector("#vehicle-catalog-modal").hidden).toBe(true);

    click("[data-type='person']");
    expect(trigger.hidden).toBe(true);
  });
});

describe("popup app - preenchimento", () => {
  it("envia todos os campos mapeados para preenchimento", async () => {
    appUtils.clearSentMessages();
    click("#fill-all-button");

    const fillAllMessage = getLastSentMessage(chromeMock, ACTIONS.FILL_ALL);
    expect(fillAllMessage).toBeTruthy();
    expect(fillAllMessage.fields).toHaveLength(2);
    expect(fillAllMessage.fields.map((f) => f.selector)).toEqual(["#email", "#cpf"]);
    expect(fillAllMessage.fields.every((f) => typeof f.value === "string" && f.value.length > 0)).toBe(true);
    expect(getPageFieldsStatus()).toBe("2 de 2 campo(s) preenchido(s).");
  });

  it("envia o delay configurado entre preenchimentos", async () => {
    appUtils.clearSentMessages();
    document.querySelector("#fill-delay").value = "150";
    click("#fill-all-button");

    expect(getLastSentMessage(chromeMock, ACTIONS.FILL_ALL).delay).toBe(150);
  });

  it("Preencher todos envia o valor fixado e o gerado, mesmo com perfil antigo que tinha regras condicionais", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({
      scanFields: scannedFields,
      profiles: [{
        id: "profile-1",
        name: "Cadastro antigo",
        pageUrl: "https://sistema.example.test/cadastro",
        // Chave de uma versão antiga: o preenchimento condicional foi removido e ela deve ser ignorada.
        conditionalRules: [{ when: { field: "E-mail", operator: "notEmpty" }, then: [{ field: "CPF", value: "99999999999" }] }],
        fields: [
          { ...scannedFields[0], dataType: "email", fixed: true, fixedValue: "fixo@example.test" },
          { ...scannedFields[1], dataType: "cpf", fixed: false, fixedValue: "" }
        ],
      }],
    });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);
    expect(document.querySelector("#saved-mappings-select").value).toBe("profile-1");

    appUtils.clearSentMessages();
    click("#fill-all-button");

    const fillAllMessage = getLastSentMessage(chromeMock, ACTIONS.FILL_ALL);
    expect(fillAllMessage.fields.map((field) => field.selector)).toEqual(["#email", "#cpf"]);
    expect(fillAllMessage.fields[0].value).toBe("fixo@example.test");
    expect(fillAllMessage.fields[1].value).toMatch(/^\d{3}\.\d{3}\.\d{3}-\d{2}$|^\d{11}$/);
    expect(fillAllMessage.fields[1].value).not.toBe("99999999999");
    expect(getPageFieldsStatus()).toBe("2 de 2 campo(s) preenchido(s).");
  });

  it("mapeamento salvo com o tipo address continua abrindo como Rua e preenchendo o logradouro", async () => {
    appUtils.cleanup();
    // Formato gravado antes da troca do rótulo: o perfil guarda só o identificador do tipo.
    chromeMock = createChromeMock({
      scanFields: scannedFields,
      profiles: [{
        id: "profile-rua",
        name: "Cadastro com endereço",
        pageUrl: "https://sistema.example.test/cadastro",
        fields: [{ ...scannedFields[0], dataType: "address", fixed: false, fixedValue: "" }]
      }]
    });
    const originalFetch = globalThis.fetch;
    // Sem rede: o preenchimento usa a lista local de CEPs.
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline"));
    try {
      createPopupDOM();
      appUtils = await loadApp(chromeMock);
      expect(document.querySelector("#saved-mappings-select").value).toBe("profile-rua");

      const row = document.querySelector(".page-field");
      expect(row.querySelector(".page-field-type-value").textContent).toBe("Rua");
      expect(getMappedFields()[0].type).toBe("address");

      appUtils.clearSentMessages();
      click("#fill-all-button");
      for (let i = 0; i < 5; i += 1) await nextTick();

      const fillAllMessage = getLastSentMessage(chromeMock, ACTIONS.FILL_ALL);
      const addressField = fillAllMessage.fields.find((field) => field.selector === scannedFields[0].selector);
      // Rua da lista local ou, para CEP geral sem logradouro, uma rua genérica ("Rua …"/"Avenida …").
      const localStreets = REAL_CEPS.map((cep) => cep.street).filter(Boolean);
      expect(localStreets.includes(addressField.value) || /^(Rua|Avenida) /.test(addressField.value)).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("não oferece preenchimento condicional na interface", () => {
    expect(document.querySelector("#conditional-rules")).toBeNull();
    expect(document.querySelector("#conditional-rules-menu-button")).toBeNull();
    expect(document.querySelector("#more-actions-menu").textContent).not.toMatch(/condicional/i);
    expect(document.querySelector("#fill-options-panel").textContent).not.toMatch(/condicional/i);
  });

  it("envia o desfazer do último preenchimento", async () => {
    appUtils.clearSentMessages();
    click("#undo-fill-button");

    expect(expectSentAction(chromeMock, ACTIONS.UNDO_FILL)).toBe(true);
    expect(getPageFieldsStatus()).toContain("2 de 2 campo(s) restaurado(s)");
  });

  it("preenche um campo individual pelo ícone de colar", async () => {
    appUtils.clearSentMessages();
    click(".page-field [data-action='fill']");

    const fillMessage = getLastSentMessage(chromeMock, ACTIONS.FILL_FIELD);
    expect(fillMessage).toBeTruthy();
    expect(fillMessage.selector).toBe("#email");
    expect(fillMessage.value).toEqual(expect.any(String));
    expect(document.querySelector(".page-field-fixed-value").value).toBe(fillMessage.value);
  });
});

describe("popup app - salvamento de mapeamentos", () => {
  it("salva um novo mapeamento no storage por origem e URL normalizada", async () => {
    click("#save-mappings-button");
    document.querySelector("#mapping-name-input").value = "Cadastro principal";
    click("#mapping-modal-confirm");
    await nextTick();

    const stored = appUtils.getStorageData()["fakedata-field-mappings"];
    const application = stored["https://sistema.example.test"];
    expect(application.pages).toHaveLength(1);
    expect(application.pages[0]).toMatchObject({
      name: "Cadastro principal",
      pageUrl: "https://sistema.example.test/cadastro",
      fields: [
        expect.objectContaining({
          key: "#email::0",
          selector: "#email",
          dataType: "email",
          fixed: false,
          fixedValue: "",
          locatorName: "cadastro-e-mail-email",
        }),
        expect.objectContaining({
          key: "#cpf::1",
          selector: "#cpf",
          dataType: "cpf",
          fixed: false,
          fixedValue: "",
          locatorName: "cadastro-cpf-text",
        }),
      ],
    });
    expect(application.pages[0].audit).toEqual([
      expect.objectContaining({ elemento: "E-mail", seletorGerado: "#email", status: "estável" }),
      expect.objectContaining({ elemento: "CPF", seletorGerado: "#cpf", status: "estável" }),
    ]);
    expect(getPageFieldsStatus()).toBe('Mapeamento "Cadastro principal" salvo.');
  });

  it("guarda o elemento e o tipo inferido de cada campo (para o Exportar como Page Object), nunca o valor", async () => {
    click("#save-mappings-button");
    document.querySelector("#mapping-name-input").value = "Cadastro principal";
    click("#mapping-modal-confirm");
    await nextTick();

    const [email, cpf] = appUtils.getStorageData()["fakedata-field-mappings"]["https://sistema.example.test"].pages[0].fields;
    expect(email).toMatchObject({ tagName: "input", inputType: "email", inferredType: "email" });
    expect(cpf).toMatchObject({ tagName: "input", inputType: "text", inferredType: "cpf" });
    expect(email).not.toHaveProperty("value");
  });

  it("exporta os mapeamentos salvos em arquivo JSON", async () => {
    click("#save-mappings-button");
    document.querySelector("#mapping-name-input").value = "Cadastro principal";
    click("#mapping-modal-confirm");
    await nextTick();

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const createObjectURL = vi.fn(() => "blob:perfis");
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const downloads = [];
    const createElement = document.createElement.bind(document);
    const spy = vi.spyOn(document, "createElement").mockImplementation((tagName, options) => {
      const element = createElement(tagName, options);
      if (tagName === "a") vi.spyOn(element, "click").mockImplementation(() => downloads.push(element.download));
      return element;
    });

    try {
      click("#export-profiles-button");
      await nextTick();

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(downloads[0]).toMatch(/^fakedata-perfis-.*\.json$/);
      expect(getPageFieldsStatus()).toContain("perfil(is) exportado(s)");
    } finally {
      spy.mockRestore();
      if (originalCreateObjectURL) Object.defineProperty(URL, "createObjectURL", { configurable: true, value: originalCreateObjectURL });
      else delete URL.createObjectURL;
      if (originalRevokeObjectURL) Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: originalRevokeObjectURL });
      else delete URL.revokeObjectURL;
    }
  });

  it("importa perfis pelo seletor de arquivo, grava no storage e lista no popup", async () => {
    const arquivo = new File([JSON.stringify({
      version: 1,
      profiles: [{
        id: "importado-1",
        name: "Perfil importado",
        pageUrl: "https://sistema.example.test/cadastro",
        fields: [{ label: "E-mail", selector: "#email", dataType: "email" }]
      }]
    })], "perfis.json", { type: "application/json" });
    const input = document.querySelector("#import-profiles-input");
    Object.defineProperty(input, "files", { configurable: true, value: [arquivo] });

    input.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(getPageFieldsStatus()).toBe("1 perfil(is) importado(s)."));

    const salvos = chromeMock.__testUtils.getStorageData()["fakedata-field-mappings"]["https://sistema.example.test"].pages;
    expect(salvos.map((perfil) => perfil.name)).toContain("Perfil importado");
    const opcoes = [...document.querySelectorAll("#saved-mappings-select option")].map((opcao) => opcao.textContent);
    expect(opcoes.some((texto) => texto.includes("Perfil importado"))).toBe(true);
  });

  it("mostra o erro do arquivo inválido no status do popup sem gravar", async () => {
    const antes = chromeMock.__testUtils.getStorageData()["fakedata-field-mappings"];
    const input = document.querySelector("#import-profiles-input");
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["{ quebrado"], "perfis.json")] });

    input.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(getPageFieldsStatus()).toBe("Arquivo de perfis inválido: JSON malformado."));

    expect(chromeMock.__testUtils.getStorageData()["fakedata-field-mappings"]).toEqual(antes);
  });

  it("carrega automaticamente o único perfil da URL e preserva valor fixo", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({
      scanFields: scannedFields,
      profiles: [{
        id: "profile-1",
        name: "Cadastro salvo",
        pageUrl: "https://sistema.example.test/cadastro",
        fields: [{ ...scannedFields[0], dataType: "email", fixed: true, fixedValue: "fixo@example.test" }],
      }],
    });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    expect(document.querySelector("#saved-mappings-select").value).toBe("profile-1");
    expect(document.querySelector(".page-field-fixed-toggle").checked).toBe(true);
    expect(document.querySelector(".page-field-fixed-value").value).toBe("fixo@example.test");
  });

  it("preserva o nome editado ao salvar e selecionar novamente o perfil", async () => {
    click(".page-field-edit-label");
    const editor = document.querySelector(".page-field-label-editor");
    editor.value = "Nome principal";
    editor.dispatchEvent(new Event("blur", { bubbles: true }));

    click("#save-mappings-button");
    document.querySelector("#mapping-name-input").value = "Cadastro com nome editado";
    click("#mapping-modal-confirm");
    await nextTick();

    const storedProfile = appUtils.getStorageData()["fakedata-field-mappings"]["https://sistema.example.test"].pages[0];
    expect(storedProfile.fields[0].label).toBe("Nome principal");

    const profileSelect = document.querySelector("#saved-mappings-select");
    profileSelect.value = "";
    profileSelect.dispatchEvent(new Event("change", { bubbles: true }));
    // Quando nenhum perfil selecionado, mostra os campos escaneados (2)
    expect(document.querySelectorAll(".page-field").length).toBe(2);

    profileSelect.value = storedProfile.id;
    profileSelect.dispatchEvent(new Event("change", { bubbles: true }));
    expect(document.querySelector(".page-field-label").textContent).toBe("Nome principal");
  });

  it("envia valor fixo no preenchimento individual", async () => {
    appUtils.cleanup();
    chromeMock = createChromeMock({
      scanFields: scannedFields,
      profiles: [{
        id: "profile-1",
        name: "Cadastro salvo",
        pageUrl: "https://sistema.example.test/cadastro",
        fields: [{ ...scannedFields[0], dataType: "email", fixed: true, fixedValue: "fixo@example.test" }],
      }],
    });
    createPopupDOM();
    appUtils = await loadApp(chromeMock);

    appUtils.clearSentMessages();
    click(".page-field [data-action='fill']");

    const fillMessage = getLastSentMessage(chromeMock, ACTIONS.FILL_FIELD);
    expect(fillMessage).toMatchObject({
      selector: "#email",
      value: "fixo@example.test",
    });
  });

  it("exibe e salva os valores do preenchimento em lote sem marcá-los como fixos", async () => {
    appUtils.clearSentMessages();
    click("#fill-all-button");

    const fillAllMessage = getLastSentMessage(chromeMock, ACTIONS.FILL_ALL);
    const fixedValues = [...document.querySelectorAll(".page-field-fixed-value")].map((input) => input.value);
    expect(fixedValues).toEqual(fillAllMessage.fields.map((f) => f.value));

    click("#save-mappings-button");
    document.querySelector("#mapping-name-input").value = "Com valores";
    click("#mapping-modal-confirm");
    await nextTick();

    const savedFields = appUtils.getStorageData()["fakedata-field-mappings"]["https://sistema.example.test"].pages[0].fields;
    fillAllMessage.fields.forEach((sentField) => {
      expect(savedFields).toEqual(expect.arrayContaining([
        expect.objectContaining({ selector: sentField.selector, fixedValue: "", fixed: false }),
      ]));
    });
  });

  it("fixa o valor atual do campo e salva a configuração", async () => {
    click(".page-field [data-action='fill']");
    const valueInput = document.querySelector(".page-field-fixed-value");
    const generatedValue = valueInput.value;
    expect(valueInput.disabled).toBe(true);

    click(".page-field-fixed-toggle");
    expect(valueInput.disabled).toBe(false);
    expect(valueInput.value).toBe(generatedValue);

    click("#save-mappings-button");
    document.querySelector("#mapping-name-input").value = "Valor fixo";
    click("#mapping-modal-confirm");
    await nextTick();

    expect(appUtils.getStorageData()["fakedata-field-mappings"]["https://sistema.example.test"].pages[0].fields[0])
      .toMatchObject({ fixed: true, fixedValue: generatedValue });
  });
});

describe("popup app - localização e marcação", () => {
  it("localiza o campo pelo seletor e atualiza o status", async () => {
    appUtils.clearSentMessages();
    click(".page-field [data-action='locate']");

    expect(expectSentAction(chromeMock, ACTIONS.HIGHLIGHT_FIELD)).toBe(true);
    const highlightMsg = getLastSentMessage(chromeMock, ACTIONS.HIGHLIGHT_FIELD);
    expect(highlightMsg.selector).toBe("#email");
    expect(getPageFieldsStatus()).toBe("E-mail localizado na página.");
  });
});

describe("popup app - atalhos de teclado", () => {
  it("executa as ações de mapeamento pelos atalhos de teclado", async () => {
    appUtils.clearSentMessages();
    pressShortcut("s");
    pressShortcut("p");
    pressShortcut("l");
    pressShortcut("h");
    pressShortcut("f");
    await nextTick();

    expect(expectSentAction(chromeMock, ACTIONS.SCAN_FIELDS)).toBe(true);
    expect(expectSentAction(chromeMock, ACTIONS.FILL_ALL)).toBe(true);
    expect(expectSentAction(chromeMock, ACTIONS.MARK_ALL_FIELDS)).toBe(true);
    expect(expectSentAction(chromeMock, ACTIONS.UPDATE_PAGE_FIELD_CONTROLS)).toBe(true);
    const floatingMsg = getLastSentMessage(chromeMock, ACTIONS.UPDATE_PAGE_FIELD_CONTROLS);
    expect(floatingMsg.visible).toBe(false);
    expect(appUtils.getStorageData()["fakedata-floating-controls"]).toBe(false);
    expect(document.querySelector("#mapping-name-input").hidden).toBe(false);
  });

  it("exibe a descrição e os tooltips dos atalhos", async () => {
    expect(document.querySelector("#scan-fields-button").title).toContain("Alt+Shift+S");
    expect(document.querySelector("#fill-all-button").title).toContain("Alt+Shift+P");
    expect(document.querySelector("#floating-controls-toggle").getAttribute("aria-label")).toContain("Alt+Shift+F");
    expect(document.querySelector("#save-mappings-button").title).toContain("Alt+Shift+L");
    expect(document.querySelector("#mark-all-button").title).toContain("Alt+Shift+H");
  });

  it("não executa atalhos enquanto o foco está em campo editável", async () => {
    appUtils.clearSentMessages();
    const input = document.querySelector("#mapping-name-input");
    input.focus();

    pressShortcut("s", input);
    pressShortcut("p", input);
    await nextTick();

    expect(chromeMock.__testUtils.getSentMessages()).toHaveLength(0);
  });
});