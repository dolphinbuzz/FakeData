// "Conferir documento" na aba Gerar dados: interação real com o popup.html.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM } from "./fixtures/dom-factory.js";
import { advanceTimers, loadApp, nextTick } from "./helpers/app-loader.js";
import { click, selectOption, type } from "./helpers/interaction.js";
import { qa } from "./helpers/qa-selector.js";

let chromeMock;
let appUtils;

const message = () => qa("generator-text-document-check-message").textContent;
const detail = () => qa("generator-text-document-check-detail").textContent;
const result = () => qa("generator-text-document-check-result");
const input = () => qa("generator-input-document-check");
const typeSelect = () => qa("generator-select-document-check-type");
const copyMasked = () => qa("generator-button-document-check-copy-masked");
const copyRaw = () => qa("generator-button-document-check-copy-raw");

function check(value) {
  type("#document-check-input", value);
}

beforeEach(async () => {
  createPopupDOM();
  chromeMock = createChromeMock();
  appUtils = await loadApp(chromeMock);
  click("#generator-tab");
});

afterEach(() => {
  appUtils.cleanup();
});

describe("Conferir documento - estrutura", () => {
  it("é um recolhível fechado, abaixo do botão Gerar e fora de Opções de CPF", () => {
    const details = qa("generator-summary-document-check").closest("details");
    expect(details.open).toBe(false);
    expect(qa("generator-summary-document-check").textContent.trim()).toBe("Conferir documento");
    expect(details.closest("#person-options")).toBeNull();
    const generate = document.querySelector("#generate-button");
    expect(generate.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(details.closest("#generator-panel")).not.toBeNull();
  });

  it("o campo não sugere nem lembra valores e o resultado é anunciado como status", () => {
    expect(input().getAttribute("autocomplete")).toBe("off");
    expect(input().getAttribute("spellcheck")).toBe("false");
    expect(document.querySelector("label[for='document-check-input']")).not.toBeNull();
    expect(result().getAttribute("role")).toBe("status");
  });

  it("o seletor Conferir como começa no automático e oferece todos os tipos", () => {
    const labels = [...typeSelect().options].map((option) => option.textContent);
    expect(typeSelect().value).toBe("auto");
    expect(labels).toEqual([
      "Detectar automaticamente", "CPF", "CNPJ", "CNH", "PIS", "Título de eleitor", "Renavam",
      "Chassi", "Placa", "Cartão de crédito", "RG", "Inscrição estadual"
    ]);
  });

  it("sem documento, não mostra resultado e os botões de cópia ficam desabilitados", () => {
    expect(message()).toBe("");
    expect(result().dataset.tone).toBe("idle");
    expect(copyMasked().disabled).toBe(true);
    expect(copyRaw().disabled).toBe(true);
  });
});

describe("Conferir documento - resultado", () => {
  it("'529.982.247-25' e '52998224725' dão 'Válido como CPF'", () => {
    for (const value of ["529.982.247-25", "52998224725"]) {
      check(value);
      expect(message()).toBe("Válido como CPF");
      expect(result().dataset.tone).toBe("valid");
    }
  });

  it("com o último dígito trocado, mostra o dígito esperado", () => {
    check("529.982.247-24");
    expect(message()).toBe("Inválido como CPF: dígito verificador esperado 5");
    expect(result().dataset.tone).toBe("invalid");
  });

  it("na entrada ambígua, lista todos os tipos válidos e deixa conferir como um deles", () => {
    check("00639884962");
    expect(message()).toBe("Válido como CPF, PIS e Renavam");
    expect(detail()).toContain("Conferir como");

    selectOption("#document-check-type", "renavam");
    expect(message()).toBe("Válido como Renavam");
  });

  it("forçar um tipo em que o dígito não fecha mostra o motivo", () => {
    check("52998224725");
    selectOption("#document-check-type", "pis");
    expect(message()).toMatch(/^Inválido como PIS: dígito verificador esperado \d$/);
  });

  it("RG e inscrição estadual dizem 'sem validação de dígito', nunca 'válido'", () => {
    check("12.345.678-9");
    selectOption("#document-check-type", "rg");
    expect(message()).toBe("RG sem validação de dígito");
    expect(result().dataset.tone).toBe("neutral");
    selectOption("#document-check-type", "inscricao-estadual");
    expect(message()).toBe("Inscrição estadual sem validação de dígito");
  });

  it("o valor colado nunca vira HTML", () => {
    check("<img src=x onerror=alert(1)>");
    expect(document.querySelector("img[src='x']")).toBeNull();
    expect(result().querySelector("img")).toBeNull();
    expect(message()).toBe("Tipo não reconhecido");
  });
});

describe("Conferir documento - cópia", () => {
  it("CNPJ alfanumérico: copia com máscara e sem máscara, sem pontuação", async () => {
    check("12abc34501de35");
    expect(message()).toBe("Válido como CNPJ");

    click("#document-check-copy-masked");
    await nextTick();
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("12.ABC.345/01DE-35");

    click("#document-check-copy-raw");
    await nextTick();
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("12ABC34501DE35");
  });

  it("sem tipo reconhecido, só a cópia sem máscara fica disponível", () => {
    check("12-345");
    expect(copyMasked().disabled).toBe(true);
    expect(copyRaw().disabled).toBe(false);
  });

  it("copiar de novo durante o aviso '✓' não deixa o botão preso no '✓'", async () => {
    check("12abc34501de35");
    click("#document-check-copy-masked");
    await nextTick();
    click("#document-check-copy-masked");
    await nextTick();
    expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(2);
    await advanceTimers(1500);
    expect(copyMasked().textContent).toBe("Copiar com máscara");
  });

  it("a máscara segue o tipo escolhido em Conferir como", async () => {
    check("00639884962");
    selectOption("#document-check-type", "pis");
    click("#document-check-copy-masked");
    await nextTick();
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("006.39884.96-2");
  });
});

describe("Conferir documento - privacidade", () => {
  it("não chama storage, fetch nem console ao conferir e copiar", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy;
    window.fetch = fetchSpy;
    const storageCalls = () => [
      chromeMock.storage.local.get, chromeMock.storage.local.set,
      chromeMock.storage.session?.get, chromeMock.storage.session?.set
    ].filter(Boolean).reduce((total, fn) => total + fn.mock.calls.length, 0);
    const before = storageCalls();
    const localStorageSpy = vi.spyOn(window.localStorage.__proto__, "setItem");
    const consoleSpies = ["log", "info", "warn", "error", "debug"].map((method) => vi.spyOn(console, method));

    check("529.982.247-25");
    selectOption("#document-check-type", "cnpj");
    selectOption("#document-check-type", "auto");
    click("#document-check-copy-masked");
    click("#document-check-copy-raw");
    await nextTick();

    expect(storageCalls()).toBe(before);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorageSpy).not.toHaveBeenCalled();
    consoleSpies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    delete globalThis.fetch;
  });

  it("limpa o documento ao trocar de painel", async () => {
    check("529.982.247-25");
    selectOption("#document-check-type", "cpf");
    click("#mapping-tab");
    await nextTick();

    expect(input().value).toBe("");
    expect(typeSelect().value).toBe("auto");
    expect(message()).toBe("");
    expect(copyRaw().disabled).toBe(true);
  });
});
