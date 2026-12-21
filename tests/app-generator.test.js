import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, getResultFieldValues, type } from "./helpers/interaction.js";
import { validarCPF } from "../src/scripts/generators.js";
import { clearAddressApiCache } from "../src/scripts/domain/address-api.js";
let chromeMock;
let appUtils;

beforeEach(async () => {
  createPopupDOM();
  chromeMock = createChromeMock({ scanFields: scannedFields });
  appUtils = await loadApp(chromeMock);
});

afterEach(() => {
  appUtils.cleanup();
  clearAddressApiCache();
});

describe("popup app - gerador de dados", () => {
  it("agrupa as opções de pessoa num bloco recolhível, fechado por padrão", () => {
    const details = document.querySelector("#person-options > details");
    expect(details).not.toBeNull();
    expect(details.open).toBe(false);
    expect(details.querySelector(":scope > summary").textContent.trim()).toBe("Opções de CPF");
    // Todas as opções ficam dentro do bloco, para serem escondidas juntas.
    for (const id of ["cpf-formatted", "age-range", "gender-select", "city-input", "cep-input",
      "lookup-cep-button", "custom-mask", "pix-type", "password-length", "password-symbols"]) {
      expect(details.querySelector(`#${id}`), id).not.toBeNull();
    }
  });

  it("agrupa as opções de empresa num bloco recolhível, fechado por padrão", () => {
    const details = document.querySelector("#company-options > details");
    expect(details).not.toBeNull();
    expect(details.open).toBe(false);
    expect(details.querySelector(":scope > summary").textContent.trim()).toBe("Opções de CNPJ");
    expect(details.querySelector("#cnpj-alphanumeric")).not.toBeNull();
    expect(details.querySelector("#cnpj-formatted")).not.toBeNull();
  });

  it("respeita as opções de CNPJ mesmo com o bloco recolhido", () => {
    click("#generator-tab");
    click("[data-type='company']");
    expect(document.querySelector("#company-options > details").open).toBe(false);
    const cnpjValue = () => {
      const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
      return getResultFieldValues()[labels.indexOf("CNPJ")];
    };

    document.querySelector("#cnpj-formatted").checked = false;
    click("#generate-button");
    expect(cnpjValue()).toMatch(/^\d{14}$/);

    document.querySelector("#cnpj-formatted").checked = true;
    click("#generate-button");
    expect(cnpjValue()).toMatch(/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/);
  });

  it("respeita as opções de CPF mesmo com o bloco recolhido", () => {
    click("#generator-tab");
    click("[data-type='person']");
    expect(document.querySelector("#person-options > details").open).toBe(false);
    document.querySelector("#cpf-formatted").checked = false;
    click("#generate-button");

    const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
    expect(getResultFieldValues()[labels.indexOf("CPF")]).toMatch(/^\d{11}$/);
  });

  it("gera dados de pessoa", async () => {
    click("#generator-tab");
    click("[data-type='person']");
    expect(document.querySelector("#result-title").textContent).toBe("Pessoa gerada");
    const values = getResultFieldValues();
    expect(values.length).toBeGreaterThan(0);
    // Verifica campos esperados
    const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
    expect(labels).toContain("Nome");
    expect(labels).toContain("CPF");
    expect(labels).toContain("E-mail");
  });

  it("aplica as regras de senha e o tipo de chave Pix configurados", () => {
    click("#generator-tab");
    click("[data-type='person']");
    document.querySelector("#password-length").value = "8";
    document.querySelector("#password-upper").checked = false;
    document.querySelector("#password-digits").checked = false;
    document.querySelector("#password-symbols").checked = false;
    document.querySelector("#pix-type").value = "cpf";
    document.querySelector("#age-range").value = "60-80";
    click("#generate-button");

    const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
    const values = getResultFieldValues();
    const valueFor = (label) => values[labels.indexOf(label)];

    expect(valueFor("Senha")).toMatch(/^[a-z]{8}$/);
    expect(validarCPF(valueFor("Chave Pix"))).toBe(true);
    const [dia, mes, ano] = valueFor("Data nasc.").split("/").map(Number);
    const hoje = new Date();
    let idade = hoje.getFullYear() - ano;
    if (hoje.getMonth() + 1 < mes || (hoje.getMonth() + 1 === mes && hoje.getDate() < dia)) idade -= 1;
    expect(idade).toBeGreaterThanOrEqual(60);
    expect(idade).toBeLessThanOrEqual(80);
  });

  it("respeita sexo, cidade e máscara customizada", () => {
    click("#generator-tab");
    click("[data-type='person']");
    const ufSelect = document.querySelector("#uf-select");
    ufSelect.value = "SP";
    ufSelect.dispatchEvent(new Event("change"));
    document.querySelector("#gender-select").value = "Feminino";
    document.querySelector("#city-input").value = "Campinas";
    document.querySelector("#custom-mask").value = "##.##-###";
    document.querySelector("#cpf-formatted").checked = false;
    click("#generate-button");

    const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
    const values = getResultFieldValues();
    const valueFor = (label) => values[labels.indexOf(label)];

    expect(valueFor("Sexo")).toBe("Feminino");
    expect(valueFor("Cidade")).toBe("Campinas");
    expect(valueFor("Valor com máscara")).toMatch(/^\d{2}\.\d{2}-\d{3}$/);
    expect(valueFor("CPF")).toMatch(/^\d{11}$/);
    expect(valueFor("CPF inválido")).toMatch(/^\d{11}$/);
  });

  it("consulta um CEP e sincroniza UF e cidade", async () => {
    const originalFetch = globalThis.fetch;
    const fetchMock = vi.fn((url) => Promise.resolve({
      ok: true,
      status: 200,
      json: async () => String(url).includes("/api/ibge/")
        ? [{ nome: "Blumenau", codigo_ibge: "4202404" }]
        : ({
        cep: "89010025",
        state: "SC",
        city: "Blumenau",
        neighborhood: "Centro",
        street: "Rua Doutor Luiz de Freitas Melro",
        location: { coordinates: { latitude: "-26.9244749", longitude: "-49.0629788" } }
      })
    }));
    globalThis.fetch = fetchMock;

    try {
      click("#generator-tab");
      click("[data-type='person']");
      document.querySelector("#cep-input").value = "89010-025";
      click("#lookup-cep-button");
      await nextTick();

      expect(document.querySelector("#uf-select").value).toBe("SC");
      expect(document.querySelector("#city-input").value).toBe("Blumenau");
      expect(document.querySelector("#batch-status").textContent).toBe("Endereço localizado pela API.");
      expect(fetchMock).toHaveBeenCalledWith(
        "https://brasilapi.com.br/api/cep/v2/89010025",
        expect.objectContaining({ method: "GET", signal: expect.any(AbortSignal) })
      );
      expect(fetchMock).toHaveBeenCalledWith(
        "https://brasilapi.com.br/api/ibge/municipios/v1/SC",
        expect.objectContaining({ method: "GET", signal: expect.any(AbortSignal) })
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("gera endereço da consulta de CEP informada", async () => {
    const originalFetch = globalThis.fetch;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        cep: "89010025",
        state: "SC",
        city: "Blumenau",
        neighborhood: "Centro",
        street: "Rua Doutor Luiz de Freitas Melro",
        location: { coordinates: { latitude: "-26.9244749", longitude: "-49.0629788" } }
      })
    });
    globalThis.fetch = fetchMock;

    try {
      click("#generator-tab");
      click("[data-type='person']");
      document.querySelector("#cep-input").value = "89010025";
      click("#generate-button");
      await nextTick();
      await nextTick();

      const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
      const values = getResultFieldValues();
      const valueFor = (label) => values[labels.indexOf(label)];
      expect(valueFor("CEP")).toBe("89010025");
      expect(valueFor("Cidade")).toBe("Blumenau");
      expect(valueFor("Estado")).toBe("SC - Santa Catarina");
      expect(valueFor("Bairro")).toBe("Centro");
      expect(valueFor("Rua")).toBe("Rua Doutor Luiz de Freitas Melro");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        "https://brasilapi.com.br/api/cep/v2/89010025",
        expect.objectContaining({ method: "GET", signal: expect.any(AbortSignal) })
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("usa endereço local e informa fallback quando a consulta de CEP falha", async () => {
    const originalFetch = globalThis.fetch;
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("rede indisponível"));
    globalThis.fetch = fetchMock;

    try {
      click("#generator-tab");
      click("[data-type='person']");
      document.querySelector("#cep-input").value = "01310930";
      click("#generate-button");
      await nextTick();
      await nextTick();

      const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
      const values = getResultFieldValues();
      const generatedCep = values[labels.indexOf("CEP")];
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(generatedCep).not.toBe("01310930");
      expect(document.querySelector("#batch-status").textContent)
        .toContain("API de CEP indisponível; dados locais usados.");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("não repete a consulta de CEP após consulta manual antes da geração", async () => {
    const originalFetch = globalThis.fetch;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        cep: "89010025",
        state: "SC",
        city: "Blumenau",
        neighborhood: "Centro",
        street: "Rua Doutor Luiz de Freitas Melro"
      })
    });
    globalThis.fetch = fetchMock;

    try {
      click("#generator-tab");
      click("[data-type='person']");
      document.querySelector("#cep-input").value = "89010-025";
      click("#lookup-cep-button");
      await nextTick();
      click("#generate-button");

      expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/api/cep/v2/"))).toHaveLength(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("reproduz os mesmos dados com a mesma seed", () => {
    click("#generator-tab");
    document.querySelector("#seed-value").value = "qa-2026";
    click("#generate-button");
    const primeira = getResultFieldValues();

    click("#generate-button");
    expect(getResultFieldValues()).toEqual(primeira);

    document.querySelector("#seed-value").value = "outra-seed";
    click("#generate-button");
    expect(getResultFieldValues()).not.toEqual(primeira);
  });

  it("registra o histórico e restaura uma geração anterior", () => {
    click("#generator-tab");
    click("#generate-button");
    const primeiraGeracao = getResultFieldValues();
    const select = document.querySelector("#generation-history");
    const idPrimeira = select.options[1].value;

    click("#generate-button");
    const segundaGeracao = getResultFieldValues();

    select.value = idPrimeira;
    click("#restore-history-button");

    expect(getResultFieldValues()).toEqual(primeiraGeracao);
    expect(getResultFieldValues()).not.toEqual(segundaGeracao);
  });

  it("exclui do histórico a geração selecionada", () => {
    click("#generator-tab");
    click("#generate-button");
    click("#generate-button");
    const select = document.querySelector("#generation-history");
    const ids = [...select.options].slice(1).map((option) => option.value);
    const total = ids.length;
    expect(select.options[0].textContent).toBe(`Histórico (${total})`);

    // ids[0] é a geração que está na tela; exclui uma anterior.
    select.value = ids[1];
    click("#delete-history-button");

    const restantes = [...select.options].slice(1).map((option) => option.value);
    expect(restantes).toEqual([ids[0], ...ids.slice(2)]);
    expect(select.options[0].textContent).toBe(`Histórico (${total - 1})`);
    expect(document.querySelector("#batch-status").textContent).toBe("Geração excluída do histórico.");

    // Excluída, não pode mais ser restaurada.
    select.value = ids[1];
    click("#restore-history-button");
    expect(document.querySelector("#batch-status").textContent).toBe("Selecione uma geração do histórico.");
  });

  // Card reaberto (2ª vez): ao reabrir a extensão apareciam dois "históricos de Pessoa" que o
  // usuário não gerou, vindos das gerações automáticas da abertura.
  const historyIds = () => [...document.querySelector("#generation-history").options].slice(1).map((o) => o.value);

  it("abre a extensão com o histórico vazio, mesmo mostrando um resultado", () => {
    expect(getResultFieldValues().length).toBeGreaterThan(0);
    expect(historyIds()).toEqual([]);
    expect(document.querySelector("#generation-history").options[0].textContent).toBe("Histórico");
  });

  it("não guarda no histórico as gerações automáticas ao trocar o tipo", () => {
    click("#generator-tab");
    click('.type-button[data-type="vehicle"]');
    click('.type-button[data-type="company"]');
    click('.type-button[data-type="person"]');
    expect(historyIds()).toEqual([]);
  });

  it("guarda no histórico uma entrada por clique em Gerar", () => {
    click("#generator-tab");
    click("#generate-button");
    expect(historyIds()).toHaveLength(1);
    click('.type-button[data-type="vehicle"]');
    click("#generate-button");
    expect(historyIds()).toHaveLength(2);
  });

  // Card reaberto: excluir a geração exibida deixava os dados na tela, parecendo que nada mudou.
  it("excluir a geração exibida também limpa o resultado da tela", () => {
    click("#generator-tab");
    click("#generate-button");
    const select = document.querySelector("#generation-history");
    const exibida = select.options[1].value; // a mais recente é a que está na tela
    expect(getResultFieldValues().length).toBeGreaterThan(0);

    select.value = exibida;
    click("#delete-history-button");

    expect(getResultFieldValues()).toEqual([]);
    expect(document.querySelector("#result-title").textContent).toBe("Nenhum resultado na tela");
    expect(document.querySelector("#copy-json-button").disabled).toBe(true);
    expect(document.querySelector("#download-menu-button").disabled).toBe(true);
    expect(document.querySelector("#batch-status").textContent)
      .toBe("Geração excluída do histórico. Gere novos dados ou restaure outra geração.");
    expect([...select.options].map((option) => option.value)).not.toContain(exibida);
  });

  it("excluir outra geração mantém o resultado que está na tela", () => {
    click("#generator-tab");
    click("#generate-button");
    click("#generate-button");
    const select = document.querySelector("#generation-history");
    const naTela = getResultFieldValues();
    select.value = select.options[2].value; // uma geração antiga

    click("#delete-history-button");

    expect(getResultFieldValues()).toEqual(naTela);
    expect(document.querySelector("#copy-json-button").disabled).toBe(false);
  });

  it("mostra o botão Excluir com texto, ao lado de Restaurar", () => {
    const button = document.querySelector("#delete-history-button");
    expect(button.textContent.trim()).toBe("Excluir");
    expect(document.querySelector("#restore-history-button").nextElementSibling).toBe(button);
  });

  it("pede para selecionar uma geração antes de excluir", () => {
    click("#generator-tab");
    click("#generate-button");
    const select = document.querySelector("#generation-history");
    const antes = select.options.length;
    select.value = "";
    click("#delete-history-button");
    expect(select.options.length).toBe(antes);
    expect(document.querySelector("#batch-status").textContent).toBe("Selecione uma geração do histórico para excluir.");
  });

  it("gera um lote e copia todos os registros como JSON", async () => {
    click("#generator-tab");
    document.querySelector("#batch-size").value = "3";
    click("#generate-button");

    expect(document.querySelector("#batch-status").textContent).toBe("3 registros gerados.");
    expect(document.querySelector("#result-title").textContent).toBe("Pessoa: 3 registros");
    click("#copy-json-button");
    await nextTick();

    const copied = JSON.parse(navigator.clipboard.writeText.mock.calls.at(-1)[0]);
    expect(copied).toHaveLength(3);
    expect(copied[0]).toHaveProperty("CPF");
  });

  it("mostra Chave de API e User-Agent na tela sem mudar as chaves do JSON copiado", async () => {
    click("#generator-tab");
    click("#generate-button");

    const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
    expect(labels).toContain("Chave de API");
    expect(labels).toContain("User-Agent");
    expect(labels).not.toContain("API key");
    expect(document.querySelector("[aria-label='Copiar Chave de API']")).not.toBeNull();

    click("#copy-json-button");
    await nextTick();
    const copied = JSON.parse(navigator.clipboard.writeText.mock.calls.at(-1)[0]);
    expect(copied).toHaveProperty("API key");
    expect(copied).toHaveProperty("User agent");
  });

  it("mostra o logradouro como Rua em Pessoa, dentro da seção Endereço, sem mudar a chave do JSON", async () => {
    click("#generator-tab");
    click("[data-type='person']");
    click("#generate-button");

    const enderecoGroup = document.querySelector('.result-group[data-group="Endereço"]');
    const groupLabels = [...enderecoGroup.querySelectorAll(".field-label")].map((el) => el.textContent);
    expect(groupLabels).toEqual(["CEP", "Rua", "Número", "Bairro", "Cidade", "Estado", "Latitude", "Longitude"]);
    expect(document.querySelector("[aria-label='Copiar Rua']")).not.toBeNull();

    click("#copy-json-button");
    await nextTick();
    const copied = JSON.parse(navigator.clipboard.writeText.mock.calls.at(-1)[0]);
    expect(copied).toHaveProperty("Endereço");
    expect(copied).not.toHaveProperty("Rua");
  });

  it("mostra o logradouro como Rua em Empresa, sem campo chamado Endereço", () => {
    click("#generator-tab");
    click("[data-type='company']");
    click("#generate-button");

    const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
    expect(labels).toContain("Rua");
    expect(labels).not.toContain("Endereço");
  });

  it("impede exportar quando a quantidade do lote é inválida", () => {
    click("#generator-tab");
    document.querySelector("#batch-size").value = "101";
    click("#generate-button");

    expect(document.querySelector("#batch-status").textContent).toContain("entre 1 e 100");
    expect(document.querySelector("#export-json-button").disabled).toBe(true);
    expect(document.querySelector("#export-csv-button").disabled).toBe(true);
    expect(document.querySelector("#export-sql-button").disabled).toBe(true);
    expect(document.querySelector("#export-xml-button").disabled).toBe(true);
    expect(document.querySelector("#copy-json-button").disabled).toBe(true);
  });

  it("desativa o menu Baixar sem registros válidos e reativa depois de gerar", () => {
    click("#generator-tab");
    document.querySelector("#batch-size").value = "101";
    click("#generate-button");
    expect(document.querySelector("#download-menu-button").disabled).toBe(true);

    document.querySelector("#batch-size").value = "1";
    click("#generate-button");
    expect(document.querySelector("#download-menu-button").disabled).toBe(false);
  });

  it("junta os quatro formatos num único menu Baixar", () => {
    click("#generator-tab");
    click("#generate-button");
    const menu = document.querySelector("#download-menu");
    expect(menu.hidden).toBe(true);
    click("#download-menu-button");
    expect(menu.hidden).toBe(false);
    expect([...menu.querySelectorAll("[role='menuitem']")].map((item) => item.textContent)).toEqual(["JSON", "CSV", "SQL", "XML"]);
  });

  it("pede quantidade e seed antes do botão Gerar", () => {
    const generate = document.querySelector("#generate-button");
    for (const id of ["#batch-size", "#seed-value"]) {
      const position = document.querySelector(id).compareDocumentPosition(generate);
      expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("agrupa os campos de Pessoa por assunto, com todos os grupos fechados", () => {
    click("#generator-tab");
    click("#generate-button");
    const groups = [...document.querySelectorAll("#result-fields .result-group")];
    expect(groups.map((group) => group.dataset.group))
      .toEqual(["Identificação", "Contato", "Endereço", "Documentos", "Financeiro", "Digital e técnico"]);
    expect(groups.filter((group) => group.open).map((group) => group.dataset.group)).toEqual([]);
    const contato = groups[1];
    expect([...contato.querySelectorAll(".field-label")].map((el) => el.textContent))
      .toEqual(["E-mail", "Telefone", "Telefone fixo", "WhatsApp", "Segundo e-mail"]);
    expect(contato.querySelector(".result-group-count").textContent).toBe("5 campos");
  });

  it("mantém aberto na próxima geração o grupo que o usuário abriu", () => {
    click("#generator-tab");
    click("#generate-button");
    const financeiro = document.querySelector('.result-group[data-group="Financeiro"]');
    financeiro.open = true;
    financeiro.dispatchEvent(new Event("toggle"));
    click("#generate-button");
    expect(document.querySelector('.result-group[data-group="Financeiro"]').open).toBe(true);
  });

  it("não reabre grupos ao gerar de novo nem ao trocar de tipo, mas mantém o que o usuário abriu", () => {
    click("#generator-tab");
    click("#generate-button");
    const identificacao = document.querySelector('.result-group[data-group="Identificação"]');
    identificacao.open = true;
    identificacao.dispatchEvent(new Event("toggle"));
    click('.type-button[data-type="company"]');
    click('.type-button[data-type="person"]');
    click("#generate-button");
    const openGroups = [...document.querySelectorAll("#result-fields .result-group")]
      .filter((group) => group.open).map((group) => group.dataset.group);
    expect(openGroups).toEqual(["Identificação"]);
  });

  it("mostra Veículo numa lista única, sem grupos", () => {
    click("#generator-tab");
    click('.type-button[data-type="vehicle"]');
    click("#generate-button");
    expect(document.querySelector("#result-fields .result-group")).toBeNull();
    expect(document.querySelectorAll("#result-fields > .result-field").length).toBeGreaterThan(5);
  });

  it("exporta o lote atual como arquivos JSON, CSV, SQL e XML", () => {
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const createObjectURL = vi.fn(() => "blob:fakedata-test");
    const revokeObjectURL = vi.fn();
    const downloads = [];
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const createElement = document.createElement.bind(document);
    const createElementSpy = vi.spyOn(document, "createElement").mockImplementation((tagName, options) => {
      const element = createElement(tagName, options);
      if (tagName === "a") {
        vi.spyOn(element, "click").mockImplementation(() => downloads.push(element.download));
      }
      return element;
    });

    try {
      click("#generator-tab");
      document.querySelector("#batch-size").value = "2";
      click("#generate-button");
      click("#export-json-button");
      click("#export-csv-button");
      click("#export-sql-button");
      click("#export-xml-button");

      expect(createObjectURL).toHaveBeenCalledTimes(4);
      expect(createObjectURL.mock.calls[0][0].type).toContain("application/json");
      expect(createObjectURL.mock.calls[1][0].type).toContain("text/csv");
      expect(createObjectURL.mock.calls[2][0].type).toContain("application/sql");
      expect(createObjectURL.mock.calls[3][0].type).toContain("application/xml");
      expect(downloads).toEqual([
        "fakedata-person-2.json",
        "fakedata-person-2.csv",
        "fakedata-person-2.sql",
        "fakedata-person-2.xml"
      ]);
    } finally {
      createElementSpy.mockRestore();
      if (originalCreateObjectURL) {
        Object.defineProperty(URL, "createObjectURL", { configurable: true, value: originalCreateObjectURL });
      } else {
        delete URL.createObjectURL;
      }
      if (originalRevokeObjectURL) {
        Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: originalRevokeObjectURL });
      } else {
        delete URL.revokeObjectURL;
      }
    }
  });

  it("gera dados de empresa", async () => {
    click("#generator-tab");
    click("[data-type='company']");
    expect(document.querySelector("#result-title").textContent).toBe("Empresa gerada");
    const values = getResultFieldValues();
    expect(values.length).toBeGreaterThan(0);
    const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
    expect(labels).toContain("Razão social");
    expect(labels).toContain("CNPJ");
  });

  it("gera dados de veículo", async () => {
    click("#generator-tab");
    click("[data-type='vehicle']");
    expect(document.querySelector("#result-title").textContent).toBe("Veículo gerado");
    const values = getResultFieldValues();
    expect(values.length).toBeGreaterThan(0);
    const labels = [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
    expect(labels).toContain("Marca");
    expect(labels).toContain("Modelo");
    expect(labels).toContain("Placa");
    expect(labels).toContain("Chassi");
    expect(labels).toContain("Renavam");
  });

  it("trata falha ao copiar", async () => {
    click("#generator-tab");
    click("[data-type='company']");
    const copyButton = document.querySelector(".copy-field-button");
    const originalText = copyButton.textContent;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    navigator.clipboard.writeText.mockRejectedValueOnce(new Error("clipboard indisponível"));
    copyButton.click();
    await nextTick();

    expect(navigator.clipboard.writeText).toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(
      "Não foi possível copiar o dado.",
      expect.objectContaining({ message: "clipboard indisponível" })
    );
    expect(copyButton.textContent).toBe(originalText);
    expect(copyButton.classList.contains("copied")).toBe(false);
  });

  it("reporta falha ao criar o arquivo de exportação", () => {
    const originalCreateObjectURL = URL.createObjectURL;
    const createObjectURL = vi.fn(() => {
      throw new Error("blob indisponível");
    });
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      click("#generator-tab");
      document.querySelector("#batch-size").value = "2";
      click("#generate-button");
      click("#export-json-button");

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(document.querySelector("#batch-status").textContent).toBe("Não foi possível exportar os registros.");
      expect(errorSpy).toHaveBeenCalledWith(
        "Não foi possível exportar os registros.",
        expect.objectContaining({ message: "blob indisponível" })
      );
    } finally {
      if (originalCreateObjectURL) {
        Object.defineProperty(URL, "createObjectURL", { configurable: true, value: originalCreateObjectURL });
      } else {
        delete URL.createObjectURL;
      }
    }
  });

  it("conclui a captura de campo e restaura o botão após copiar", async () => {
    vi.useFakeTimers();
    const copyButton = document.querySelector(".copy-field-button");
    const originalText = copyButton.textContent;
    copyButton.click();
    await Promise.resolve();
    expect(copyButton.textContent).toBe("✓");
    vi.advanceTimersByTime(1200);
    expect(copyButton.textContent).toBe(originalText);
    vi.useRealTimers();
  });
});
describe("popup app - feedback da geração", () => {
  function stubViewport(innerHeight) {
    const original = Object.getOwnPropertyDescriptor(window, "innerHeight");
    Object.defineProperty(window, "innerHeight", { configurable: true, value: innerHeight });
    return () => {
      if (original) Object.defineProperty(window, "innerHeight", original);
      else delete window.innerHeight;
    };
  }

  function stubResultRect(resultSection, rect) {
    resultSection.getBoundingClientRect = () => ({
      top: rect.top,
      bottom: rect.bottom,
      height: rect.bottom - rect.top,
      left: 0,
      right: 400,
      width: 400,
      x: 0,
      y: rect.top,
      toJSON: () => rect
    });
  }

  it("não rola a tela ao escolher Pessoa, Veículo ou Empresa nem ao gerar de novo", () => {
    const restoreViewport = stubViewport(600);
    const resultSection = document.querySelector("#result-section");
    // Resultado abaixo da dobra: antes, este era o caso em que a tela rolava sozinha.
    stubResultRect(resultSection, { top: 630, bottom: 1430 });
    const scrollSpies = [vi.spyOn(window, "scrollTo"), vi.spyOn(window, "scrollBy")];
    const scrollIntoViewSpy = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoViewSpy;

    try {
      click("#generator-tab");
      for (const [type, title] of [["person", "Pessoa gerada"], ["vehicle", "Veículo gerado"], ["company", "Empresa gerada"]]) {
        click(`[data-type='${type}']`);
        expect(document.querySelector("#result-title").textContent).toBe(title);
      }
      click("#generate-button");

      expect(resultSection.classList.contains("is-hidden")).toBe(false);
      expect(scrollIntoViewSpy).not.toHaveBeenCalled();
      scrollSpies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    } finally {
      delete window.HTMLElement.prototype.scrollIntoView;
      restoreViewport();
    }
  });

  it("mostra o erro da geração em vez de deixar o botão sem efeito", () => {
    const randomSpy = vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("falha simulada no gerador");
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      click("#generator-tab");
      click("[data-type='vehicle']");

      const status = document.querySelector("#batch-status").textContent;
      expect(status).toContain("Não foi possível gerar os dados");
      expect(status).toContain("falha simulada no gerador");
      expect(errorSpy).toHaveBeenCalledWith(
        "[FakeData] Falha ao gerar dados",
        expect.objectContaining({ message: "falha simulada no gerador" })
      );
      expect(document.querySelector("#result-section").classList.contains("is-hidden")).toBe(false);
    } finally {
      randomSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});

describe("popup app - busca no resultado de Gerar dados", () => {
  const searchInput = () => document.querySelector("#result-search");
  const emptyMessage = () => document.querySelector("#result-search-empty");
  const isShown = (element) => !element.closest(".is-hidden") && !element.closest("[hidden]");
  const visibleLabels = () => [...document.querySelectorAll("#result-fields .field-label")]
    .filter(isShown).map((el) => el.textContent);
  const allLabels = () => [...document.querySelectorAll("#result-fields .field-label")].map((el) => el.textContent);
  const groupState = () => [...document.querySelectorAll("#result-fields .result-group")]
    .map((group) => ({ group: group.dataset.group, shown: isShown(group), open: group.open }));
  const strip = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  it("tem um campo de busca com o texto interno Buscar dado no resultado", () => {
    const input = searchInput();
    expect(input).not.toBeNull();
    expect(input.getAttribute("placeholder")).toBe("Buscar dado");
    expect(input.type).toBe("search");
    expect(input.closest("#result-section")).not.toBeNull();
    expect(input.getAttribute("aria-label") || document.querySelector(`label[for="${input.id}"]`)).toBeTruthy();
  });

  it("em Pessoa mostra só os campos cujo nome contém o texto, abrindo as seções com resultado", () => {
    click("#generator-tab");
    click("#generate-button");
    const labels = allLabels();
    type("#result-search", "ome");
    const expected = labels.filter((label) => strip(label).includes("ome"));
    expect(expected).toContain("Nome");
    expect(visibleLabels()).toEqual(expected);
    const state = groupState();
    const withMatches = state.filter((group) => group.shown).map((group) => group.group);
    expect(withMatches).toEqual(["Identificação"]);
    expect(state.filter((group) => group.shown).every((group) => group.open)).toBe(true);
    expect(emptyMessage().hidden).toBe(true);
  });

  it("ignora maiúsculas e acentos", () => {
    click("#generator-tab");
    click("#generate-button");
    type("#result-search", "AGENCIA");
    expect(visibleLabels()).toEqual(["Agência"]);
    type("#result-search", "mae");
    expect(visibleLabels()).toEqual(["Mãe"]);
  });

  it("busca pelo nome exibido, não pela chave exportada", () => {
    click("#generator-tab");
    click("#generate-button");
    type("#result-search", "chave de api");
    expect(visibleLabels()).toEqual(["Chave de API"]);
    type("#result-search", "api key");
    expect(visibleLabels()).toEqual([]);
  });

  it("encontra a Rua buscando por rua e também por endereço ou logradouro", () => {
    click("#generator-tab");
    click("#generate-button");
    type("#result-search", "rua");
    expect(visibleLabels()).toEqual(["Rua"]);
    type("#result-search", "endereco");
    expect(visibleLabels()).toEqual(["Rua"]);
    type("#result-search", "Logradouro");
    expect(visibleLabels()).toEqual(["Rua"]);
  });

  it("ao limpar a busca volta ao estado anterior das seções, sem guardar as que a busca abriu", () => {
    click("#generator-tab");
    click("#generate-button");
    const financeiro = document.querySelector('.result-group[data-group="Financeiro"]');
    financeiro.open = true;
    financeiro.dispatchEvent(new Event("toggle"));
    const total = allLabels().length;

    type("#result-search", "cpf");
    // O navegador dispara toggle nas seções que a busca abriu; isso não pode virar escolha do usuário.
    document.querySelectorAll("#result-fields .result-group").forEach((group) => group.dispatchEvent(new Event("toggle")));
    expect(groupState().find((group) => group.group === "Identificação")).toMatchObject({ shown: true, open: true });
    expect(groupState().find((group) => group.group === "Financeiro").shown).toBe(false);

    type("#result-search", "");
    document.querySelectorAll("#result-fields .result-group").forEach((group) => group.dispatchEvent(new Event("toggle")));
    expect(visibleLabels()).toHaveLength(total);
    expect(groupState().filter((group) => group.open).map((group) => group.group)).toEqual(["Financeiro"]);
    expect(groupState().every((group) => group.shown)).toBe(true);

    // Gerar de novo confirma que a seção aberta pela busca não ficou guardada como aberta.
    click("#generate-button");
    expect(groupState().filter((group) => group.open).map((group) => group.group)).toEqual(["Financeiro"]);
  });

  it("mostra mensagem quando nada corresponde, com o texto escapado", () => {
    click("#generator-tab");
    click("#generate-button");
    type("#result-search", "<img src=x>");
    expect(visibleLabels()).toEqual([]);
    expect(emptyMessage().hidden).toBe(false);
    expect(emptyMessage().textContent).toBe('Nenhum dado encontrado para "<img src=x>".');
    expect(emptyMessage().querySelector("img")).toBeNull();
    expect(groupState().every((group) => !group.shown)).toBe(true);

    type("#result-search", "");
    expect(emptyMessage().hidden).toBe(true);
  });

  it("filtra Empresa e Veículo, que não têm seções", () => {
    click("#generator-tab");
    click('.type-button[data-type="company"]');
    type("#result-search", "ome");
    expect(visibleLabels()).toEqual(allLabels().filter((label) => strip(label).includes("ome")));
    expect(visibleLabels()).toContain("Nome fantasia");
    expect(visibleLabels()).not.toContain("CNPJ");

    click('.type-button[data-type="vehicle"]');
    type("#result-search", "placa");
    expect(visibleLabels()).toEqual(allLabels().filter((label) => strip(label).includes("placa")));
    expect(visibleLabels().length).toBeGreaterThan(0);
  });

  it("mantém o texto ao gerar de novo e ao trocar de tipo, reaplicando o filtro ao novo resultado", () => {
    click("#generator-tab");
    click("#generate-button");
    type("#result-search", "cnh");
    click("#generate-button");
    expect(searchInput().value).toBe("cnh");
    expect(visibleLabels()).toEqual(["CNH", "Categoria CNH", "Emissão CNH", "Validade CNH"]);

    click('.type-button[data-type="company"]');
    expect(searchInput().value).toBe("cnh");
    expect(visibleLabels()).toEqual([]);
    expect(emptyMessage().hidden).toBe(false);
  });

  it("reaplica o filtro ao restaurar uma geração do histórico", () => {
    click("#generator-tab");
    click("#generate-button");
    type("#result-search", "cvv");
    const select = document.querySelector("#generation-history");
    select.value = select.options[1].value;
    click("#restore-history-button");
    expect(visibleLabels()).toEqual(["CVV"]);
  });
});
