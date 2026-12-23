// Aviso "✓" dos botões de copiar: volta sempre ao conteúdo original, mesmo com vários cliques.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM } from "./fixtures/dom-factory.js";
import { loadApp } from "./helpers/app-loader.js";
import { click, type } from "./helpers/interaction.js";

let appUtils;

// O tempo avança com os microtasks, então a cópia (Promise) termina antes da verificação.
const wait = (ms) => vi.advanceTimersByTimeAsync(ms);
const writes = () => navigator.clipboard.writeText.mock.calls.map(([value]) => value);

function snapshot(button) {
  return {
    html: button.innerHTML,
    label: button.getAttribute("aria-label"),
    title: button.getAttribute("title")
  };
}

function expectNotice(button) {
  expect(button.textContent).toBe("✓");
  expect(button.classList.contains("copied")).toBe(true);
}

function expectRestored(button, original) {
  expect(snapshot(button)).toEqual(original);
  expect(button.classList.contains("copied")).toBe(false);
}

beforeEach(async () => {
  createPopupDOM();
  appUtils = await loadApp(createChromeMock());
  click("#generator-tab");
  click("[data-type='company']");
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  appUtils.cleanup();
});

describe("aviso de cópia com cliques seguidos", () => {
  it.each([
    ["campo do resultado", ".copy-field-button"],
    ["Copiar JSON do resultado", "#copy-json-button"],
    ["Copiar JSON de Mapear campos (ícone e rótulo)", "#copy-audit-button"]
  ])("%s: copia nas duas vezes e volta ao original 1,2 s depois do último clique", async (_name, selector) => {
    const button = document.querySelector(selector);
    const original = snapshot(button);

    button.click();
    await wait(800);
    expectNotice(button);
    button.click();
    await wait(1100);

    // 1,9 s depois do primeiro clique, mas só 1,1 s depois do último.
    expect(writes()).toHaveLength(2);
    expect(writes()[1]).toBe(writes()[0]);
    expectNotice(button);

    await wait(100);
    expectRestored(button, original);
  });

  it("Conferir documento: o segundo clique também reinicia o aviso", async () => {
    type("#document-check-input", "52998224725");
    const button = document.querySelector("#document-check-copy-masked");
    const original = snapshot(button);

    button.click();
    await wait(800);
    button.click();
    await wait(1100);
    expect(writes()).toEqual(["529.982.247-25", "529.982.247-25"]);
    expectNotice(button);

    await wait(100);
    expectRestored(button, original);
  });

  it("cliques no mesmo instante e depois da volta continuam restaurando o original", async () => {
    const button = document.querySelector("#copy-audit-button");
    const original = snapshot(button);

    button.click();
    button.click();
    button.click();
    await wait(1200);
    expectRestored(button, original);

    button.click();
    await wait(0);
    expectNotice(button);
    await wait(1200);
    expectRestored(button, original);
  });

  it("botões diferentes têm avisos independentes", async () => {
    const [first, second] = document.querySelectorAll(".copy-field-button");
    const originals = [snapshot(first), snapshot(second)];

    first.click();
    await wait(800);
    second.click();
    await wait(400);
    expectRestored(first, originals[0]);
    expectNotice(second);

    await wait(800);
    expectRestored(second, originals[1]);
  });
});

describe("aviso de cópia quando o botão muda ou a cópia falha", () => {
  it("resultado gerado de novo durante o aviso: os botões novos não são afetados", async () => {
    const oldButton = document.querySelector(".copy-field-button");
    const original = snapshot(oldButton);
    oldButton.click();
    await wait(300);

    click("[data-type='vehicle']");
    click("[data-type='company']");
    const newButton = document.querySelector(".copy-field-button");
    expect(oldButton.isConnected).toBe(false);
    expect(newButton).not.toBe(oldButton);

    newButton.click();
    await wait(1000);
    expectNotice(newButton);
    await wait(200);
    expectRestored(newButton, original);
  });

  it("conteúdo trocado durante o aviso não é sobrescrito pelo antigo", async () => {
    const button = document.querySelector("#copy-json-button");
    button.click();
    await wait(300);

    button.textContent = "Copiar 3 registros";
    await wait(1200);
    expect(button.textContent).toBe("Copiar 3 registros");
    expect(button.classList.contains("copied")).toBe(false);
  });

  it("clique depois de trocar o conteúdo volta para o conteúdo novo", async () => {
    const button = document.querySelector("#copy-json-button");
    button.click();
    await wait(300);

    button.textContent = "Copiar 3 registros";
    button.click();
    await wait(1100);
    expectNotice(button);
    await wait(100);
    expect(button.textContent).toBe("Copiar 3 registros");
  });

  it("falha na segunda cópia tira o '✓' na hora e não deixa o botão preso", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const button = document.querySelector("#copy-audit-button");
    const original = snapshot(button);

    button.click();
    await wait(300);
    expectNotice(button);
    navigator.clipboard.writeText.mockRejectedValueOnce(new Error("clipboard indisponível"));
    button.click();
    await wait(0);

    expect(errorSpy).toHaveBeenCalledWith("Não foi possível copiar o dado.", expect.any(Error));
    expectRestored(button, original);

    // A cópia seguinte funciona, e o tempo do primeiro aviso não encurta o dela.
    button.click();
    await wait(1100);
    expectNotice(button);
    await wait(100);
    expectRestored(button, original);
  });
});
