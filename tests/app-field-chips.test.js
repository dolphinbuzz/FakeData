import { afterEach, describe, expect, it } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click } from "./helpers/interaction.js";

let appUtils;

async function start(fields) {
  createPopupDOM();
  appUtils = await loadApp(createChromeMock({ scanFields: fields }));
}

afterEach(() => appUtils.cleanup());

// Estado nunca só por cor: cada etiqueta tem ícone e texto, em todos os temas.
describe("etiquetas de estado do campo", () => {
  it("Marcado na página ganha o ícone do marca-texto", async () => {
    await start(scannedFields);
    click(".page-field [data-action='highlight']");
    await nextTick();
    const chip = document.querySelector(".page-field .chip-marked");
    expect(chip.hidden).toBe(false);
    expect(chip.textContent.trim()).toBe("Marcado na página");
    expect(chip.querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });

  it("Seletor frágil ganha o triângulo de alerta e o cartão a classe is-fragile (forma em Sinais e alto contraste)", async () => {
    await start([{ ...scannedFields[0], selector: "form > input:nth-of-type(1)", selectorStatus: "fragile", selectorSuggestion: "Use um id." }]);
    const card = document.querySelector(".page-field");
    const chip = card.querySelector(".chip-warning");
    expect(chip.textContent.trim()).toBe("Seletor frágil");
    expect(chip.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    expect(card.classList.contains("is-fragile")).toBe(true);
  });

  it("seletor estável não marca o cartão como frágil", async () => {
    await start(scannedFields);
    expect(document.querySelector(".page-field").classList.contains("is-fragile")).toBe(false);
  });
});
