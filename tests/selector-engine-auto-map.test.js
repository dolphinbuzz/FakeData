import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JSDOM } from "jsdom";

let dom;
let engine;

async function load(html) {
  dom = new JSDOM(`<!doctype html><body>${html}</body>`, { url: "https://example.test/cadastro" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.Element = dom.window.Element;
  globalThis.Node = dom.window.Node;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.history = dom.window.history;
  globalThis.MutationObserver = dom.window.MutationObserver;
  globalThis.chrome = { runtime: { sendMessage: vi.fn() } };
  dom.window.HTMLElement.prototype.getClientRects = function () {
    return this.hasAttribute("data-invisivel") ? [] : [{ width: 10, height: 10 }];
  };
  vi.resetModules();
  engine = await import("../src/scripts/selector-engine.js");
}

afterEach(() => {
  dom.window.close();
  delete globalThis.chrome;
});

describe("scanAutoMapElements", () => {
  beforeEach(async () => {
    await load(`
      <form>
        <label for="nome">Nome</label><input id="nome" name="nome">
        <label for="senha">Senha</label><input name="senha" type="password" value="segredo-123">
        <input name="aceite" type="checkbox" value="sim">
        <button id="enviar" type="submit">Enviar cadastro</button>
        <input type="button" value="Limpar formulário" name="limpar">
        <div role="button" aria-label="Abrir ajuda" data-cy="ajuda">?</div>
        <button disabled data-testid="proximo">Próximo</button>
        <button data-invisivel id="escondido">Escondido</button>
        <input type="hidden" name="token" value="abc">
      </form>
      <div data-fakedata-control="true"><button id="controle-extensao">Preencher</button></div>
    `);
  });

  it("captura campos e botões visíveis, inclusive botões desabilitados", () => {
    const selectors = engine.scanAutoMapElements().map((item) => item.selector);
    expect(selectors).toEqual(expect.arrayContaining([
      "#nome",
      "#enviar",
      '[data-cy="ajuda"]',
      '[data-testid="proximo"]'
    ]));
    expect(selectors).not.toContain("#escondido");
    expect(selectors).not.toContain("#controle-extensao");
    expect(selectors.some((selector) => selector.includes("token"))).toBe(false);
  });

  it("marca botões com kind button e usa o texto visível como rótulo", () => {
    const items = engine.scanAutoMapElements();
    const enviar = items.find((item) => item.selector === "#enviar");
    expect(enviar).toMatchObject({ kind: "button", inferredType: "button", tagName: "button", label: "Enviar cadastro" });
    const limpar = items.find((item) => item.label === "Limpar formulário");
    expect(limpar).toMatchObject({ kind: "button", tagName: "input" });
    expect(items.find((item) => item.selector === '[data-cy="ajuda"]').label).toBe("Abrir ajuda");
    expect(items.find((item) => item.selector === "#nome").kind).toBe("field");
  });

  it("não devolve o valor digitado nem usa o valor de campos de texto no seletor", () => {
    const senha = dom.window.document.querySelector("input[type=password]");
    senha.value = "digitado-agora";
    const items = engine.scanAutoMapElements();
    const json = JSON.stringify(items);
    expect(json).not.toContain("segredo-123");
    expect(json).not.toContain("digitado-agora");
    items.forEach((item) => expect(item).not.toHaveProperty("value"));
    const senhaItem = items.find((item) => item.inputType === "password");
    expect(senhaItem.selector).toBe('input[name="senha"][type="password"]');
  });

  it("mantém o value em checkbox, onde ele identifica a opção e não é digitado", () => {
    const aceite = engine.scanAutoMapElements().find((item) => item.inputType === "checkbox");
    expect(aceite.selector).toBe('input[name="aceite"][type="checkbox"][value="sim"]');
  });

  it("não altera o seletor do escaneamento normal", () => {
    const senha = engine.scan().find((field) => field.inputType === "password");
    expect(senha.selector).toBe('input[name="senha"][type="password"][value="segredo-123"]');
  });
});

describe("scanAutoMapElements sem rótulo", () => {
  it("usa title, value ou o nome da tag quando o botão não tem texto", async () => {
    await load(`
      <button id="icone" title="Fechar janela"></button>
      <input type="submit" id="ok" value="">
    `);
    const items = engine.scanAutoMapElements();
    expect(items.find((item) => item.selector === "#icone").label).toBe("Fechar janela");
    expect(items.find((item) => item.selector === "#ok").label).toBe("input");
  });
});

describe("scanAutoMapElements com role=button", () => {
  it("descarta elementos não nativos com role=button sem seletor estável (ex.: cabeçalhos de grade)", async () => {
    await load(`
      <div><div><div role="button">Email</div></div></div>
      <div><div><div role="button">Nome</div></div></div>
      <div role="button" aria-label="Abrir menu">≡</div>
      <section><button>Sem atributos</button></section>
    `);
    const items = engine.scanAutoMapElements();
    expect(items.map((item) => item.label)).toEqual(["Abrir menu", "Sem atributos"]);
    // Botão nativo entra mesmo com seletor frágil: a lista sinaliza para o usuário ajustar.
    expect(items.find((item) => item.label === "Sem atributos").selectorStatus).toBe("fragile");
  });
});

describe("scanAutoMapElements com referência dinâmica", () => {
  it("não usa aria-labelledby com ID gerado (muda a cada carregamento) no seletor", async () => {
    await load(`
      <span id="1797882499584-items-label">Itens por página</span>
      <select aria-labelledby="1797882499584-items-label" role="listbox" name="itens"><option>10</option></select>
    `);
    const [item] = engine.scanAutoMapElements();
    expect(item.selector).toBe('select[role="listbox"]');
    expect(item.selector).not.toContain("aria-labelledby");
    // O escaneamento normal continua como antes.
    expect(engine.scan()[0].selector).toBe('select[aria-labelledby="1797882499584-items-label"][role="listbox"]');
  });
});
