import { afterEach, describe, expect, it } from "vitest";
import { initActionMenu } from "../src/scripts/ui/action-menu.js";

function mount() {
  document.body.innerHTML = `
    <button id="abrir" aria-expanded="false">Exportar como</button>
    <div id="menu" role="menu" hidden>
      <button role="menuitem" data-format="json">JSON</button>
      <button role="menuitem" data-format="playwright-ts">Playwright</button>
    </div>`;
  return { button: document.querySelector("#abrir"), menu: document.querySelector("#menu") };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("initActionMenu - opções", () => {
  it("initialFocus leva o foco ao item pedido; sem ele, ao primeiro", () => {
    const { button, menu } = mount();
    let preferred = null;
    initActionMenu(button, menu, { initialFocus: () => preferred });
    button.click();
    expect(document.activeElement.dataset.format).toBe("json");
    button.click();
    preferred = menu.querySelector('[data-format="playwright-ts"]');
    button.click();
    expect(document.activeElement).toBe(preferred);
  });

  it("keepInViewport abre para a esquerda quando o menu passaria da borda da janela", () => {
    const { button, menu } = mount();
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 390 });
    let right = 421;
    menu.getBoundingClientRect = () => ({ left: right - 220, right, top: 0, bottom: 100, width: 220, height: 100 });
    initActionMenu(button, menu, { keepInViewport: true });
    button.click();
    expect(menu.classList.contains("opens-left")).toBe(true);
    button.click();
    right = 300;
    button.click();
    expect(menu.classList.contains("opens-left")).toBe(false);
  });

  it("sem keepInViewport, não mexe na posição", () => {
    const { button, menu } = mount();
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 390 });
    menu.getBoundingClientRect = () => ({ left: 200, right: 500, top: 0, bottom: 100, width: 300, height: 100 });
    initActionMenu(button, menu);
    button.click();
    expect(menu.classList.contains("opens-left")).toBe(false);
  });
});
