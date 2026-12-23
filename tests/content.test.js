import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../src/scripts/messages.js";
import { ESTADOS } from "../src/scripts/data/estados.js";

let dom;
let messageListener;

function setupPage() {
  dom = new JSDOM(`<!doctype html><body>
    <form>
      <label for="email">E-mail</label>
      <input id="email" type="email" autocomplete="email">
      <label for="cpf">CPF</label>
      <input id="cpf" name="cpf">
      <label for="uf">Estado</label>
      <select id="uf"><option value="">Selecione</option><option value="CE">CE</option><option value="SP">SP</option></select>
    </form>
  </body>`, {
    url: "https://sistema.example.test/cadastro",
    pretendToBeVisual: true
  });

  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.Element = dom.window.Element;
  globalThis.Node = dom.window.Node;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.HTMLInputElement = dom.window.HTMLInputElement;
  globalThis.HTMLSelectElement = dom.window.HTMLSelectElement;
  globalThis.HTMLTextAreaElement = dom.window.HTMLTextAreaElement;
  globalThis.Event = dom.window.Event;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent;
  globalThis.MutationObserver = dom.window.MutationObserver;
  globalThis.history = dom.window.history;
  dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 10, height: 10 }];
  dom.window.HTMLElement.prototype.scrollIntoView = vi.fn();
}

function setupChromeMock() {
  messageListener = null;
  globalThis.chrome = {
    runtime: {
      id: "test-extension-id",
      getURL: vi.fn((filePath) => pathToFileURL(resolve(filePath)).href),
      sendMessage: vi.fn((message, callback) => {
        if (typeof callback === "function") callback({ filled: false });
      }),
      onMessage: {
        addListener: vi.fn((listener) => {
          messageListener = listener;
        }),
        removeListener: vi.fn((listener) => {
          if (messageListener === listener) messageListener = null;
        })
      }
    }
  };
}

async function loadContentScript() {
  vi.resetModules();
  await import("../src/scripts/content.js");
  // Espera os import() dinâmicos do content script em vez de um atraso fixo,
  // que falhava com a máquina carregada.
  await window.__fakedataContentInstalled?.ready;
  await new Promise((resolveTick) => setTimeout(resolveTick, 0));
}

function sendContentMessage(message) {
  return new Promise((resolveMessage) => {
    messageListener(message, {}, resolveMessage);
  });
}

beforeEach(async () => {
  setupPage();
  setupChromeMock();
  await loadContentScript();
});

afterEach(() => {
  vi.restoreAllMocks();
  dom.window.close();
  delete globalThis.chrome;
});

describe("content script", () => {
  it("responde ao escaneamento com campos editáveis da página", async () => {
    const response = await sendContentMessage({ action: ACTIONS.SCAN_FIELDS });

    expect(response.fields.map((field) => field.selector)).toEqual(["#email", "#cpf", "#uf"]);
    expect(response.fields.map((field) => field.inferredType)).toEqual(["email", "cpf", "state"]);
  });

  it("preenche todos os campos mapeados e dispara eventos de formulário", async () => {
    const email = document.querySelector("#email");
    const cpf = document.querySelector("#cpf");
    const uf = document.querySelector("#uf");
    const emailInput = vi.fn();
    const cpfInput = vi.fn();
    const ufInput = vi.fn();
    const emailChange = vi.fn();
    const cpfChange = vi.fn();
    const ufChange = vi.fn();
    email.addEventListener("input", emailInput);
    cpf.addEventListener("input", cpfInput);
    uf.addEventListener("input", ufInput);
    email.addEventListener("change", emailChange);
    cpf.addEventListener("change", cpfChange);
    uf.addEventListener("change", ufChange);

    const response = await sendContentMessage({
      action: ACTIONS.FILL_ALL,
      fields: [
        { selector: "#email", value: "qa@example.test" },
        { selector: "#cpf", value: "123.456.789-09" },
        { selector: "#uf", value: "CE" }
      ]
    });

    expect(response).toEqual({ filled: 3, total: 3, failed: [] });
    expect(email.value).toBe("qa@example.test");
    expect(cpf.value).toBe("123.456.789-09");
    expect(uf.value).toBe("CE");
    expect(emailInput).toHaveBeenCalledTimes("qa@example.test".length);
    expect(cpfInput).toHaveBeenCalledTimes("123.456.789-09".length);
    expect(ufInput).toHaveBeenCalledTimes(1);
    expect(emailChange).toHaveBeenCalledTimes(1);
    expect(cpfChange).toHaveBeenCalledTimes(1);
    expect(ufChange).toHaveBeenCalledTimes(1);
  });

  it("insere texto caractere por caractere e substitui valores existentes", async () => {
    document.body.insertAdjacentHTML("beforeend", `
      <input id="typing" value="antigo">
      <textarea id="notes">antigo</textarea>
    `);
    const fields = ["#typing", "#notes"].map((selector) => document.querySelector(selector));
    const inputEvents = fields.map((field) => {
      const events = [];
      field.addEventListener("input", (event) => {
        events.push({
          value: field.value,
          data: event.data,
          inputType: event.inputType
        });
      });
      return events;
    });
    const changeEvents = fields.map((field) => {
      const listener = vi.fn();
      field.addEventListener("change", listener);
      return listener;
    });

    const response = await sendContentMessage({
      action: ACTIONS.FILL_ALL,
      fields: [
        { selector: "#typing", value: "A🙂" },
        { selector: "#notes", value: "A🙂" }
      ]
    });

    expect(response).toEqual({ filled: 2, total: 2, failed: [] });
    expect(fields.map((field) => field.value)).toEqual(["A🙂", "A🙂"]);
    inputEvents.forEach((events) => {
      expect(events).toEqual([
        { value: "", data: null, inputType: "deleteContentBackward" },
        { value: "A", data: "A", inputType: "insertText" },
        { value: "A🙂", data: "🙂", inputType: "insertText" }
      ]);
    });
    changeEvents.forEach((listener) => expect(listener).toHaveBeenCalledTimes(1));
  });

  it("exibe um botão de preenchimento junto aos campos sincronizados", async () => {
    const response = await sendContentMessage({
      action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS,
      fields: [{ key: "email-field", selector: "#email", label: "E-mail" }]
    });

    expect(response).toEqual({ updated: true, count: 1 });
    const button = document.querySelector(".fakedata-page-fill");
    expect(button).not.toBeNull();
    expect(button.getAttribute("aria-label")).toBe("Preencher E-mail");
  });

  it("preenche checkbox e radio conforme o valor booleano", async () => {
    document.body.insertAdjacentHTML("beforeend", `
      <input id="check" type="checkbox">
      <input id="radio" type="radio">
    `);
    expect((await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#check", value: true })).filled).toBe(true);
    expect(document.querySelector("#check").checked).toBe(true);
    expect((await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#radio", value: false })).filled).toBe(true);
    expect(document.querySelector("#radio").checked).toBe(false);
  });

  it("retorna falha para seletor inválido ou elemento inexistente", async () => {
    expect(await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#missing", value: "x" })).toEqual({ filled: false });
    expect(await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "[", value: "x" })).toEqual({ filled: false });
    expect(await sendContentMessage({ action: ACTIONS.MARK_FIELD, selector: "#missing" })).toEqual({ marked: false });
    expect(await sendContentMessage({ action: ACTIONS.COUNT_SELECTOR_MATCHES, selector: "[" })).toEqual({ invalid: true, count: 0 });
  });

  it("preenche, marca e limpa campos por XPath, como os adicionados no Selector Edition", async () => {
    expect(await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "//input[@name='cpf']", value: "12345678909" }))
      .toEqual({ filled: true });
    expect(document.querySelector("#cpf").value).toBe("12345678909");
    expect(await sendContentMessage({ action: ACTIONS.MARK_FIELD, selector: "(//input)[1]" })).toEqual({ marked: true });
    expect(document.querySelector("#email").style.outline).toContain("#f2d531");
    expect(await sendContentMessage({ action: ACTIONS.UNMARK_FIELD, selector: "(//input)[1]" })).toEqual({ unmarked: true });
    const cleared = await sendContentMessage({ action: ACTIONS.CLEAR_PAGE_FIELDS, selectors: ["//input[@name='cpf']"] });
    expect(cleared.failed).toEqual([]);
    expect(document.querySelector("#cpf").value).toBe("");
    // XPath que não encontra nada ou com sintaxe quebrada falha sem lançar.
    expect(await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "//input[@name='nada']", value: "x" })).toEqual({ filled: false });
    expect(await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "//input[", value: "x" })).toEqual({ filled: false });
  });

  it("marca, desmarca e destaca um campo", async () => {
    expect(await sendContentMessage({ action: ACTIONS.MARK_FIELD, selector: "#email" })).toEqual({ marked: true });
    expect(document.querySelector("#email").style.outline).toContain("#f2d531");
    expect(await sendContentMessage({ action: ACTIONS.UNMARK_FIELD, selector: "#email" })).toEqual({ unmarked: true });
    expect(await sendContentMessage({ action: ACTIONS.HIGHLIGHT_FIELD, selector: "#email" })).toEqual({ highlighted: true });
    expect(document.querySelector("#email").scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
  });

  describe("Localizar (destaque temporário)", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const email = () => document.querySelector("#email");
    const highlightEmail = () => sendContentMessage({ action: ACTIONS.HIGHLIGHT_FIELD, selector: "#email" });

    it("usa !important para vencer páginas com outline: none !important", async () => {
      // demo.automationtesting.in tem `.form-control { outline: none !important }`.
      expect(await highlightEmail()).toEqual({ highlighted: true });
      expect(email().style.getPropertyValue("outline")).toContain("#f2d531");
      expect(email().style.getPropertyPriority("outline")).toBe("important");
    });

    it("reinicia o tempo a cada clique e some no fim, mesmo com cliques seguidos", async () => {
      await highlightEmail();
      vi.advanceTimersByTime(700);
      await highlightEmail();
      // 700 ms depois do segundo clique o primeiro tempo já teria acabado: continua destacado.
      vi.advanceTimersByTime(1000);
      expect(email().style.getPropertyValue("outline")).toContain("#f2d531");
      vi.advanceTimersByTime(500);
      expect(email().style.getPropertyValue("outline")).toBe("");
      expect(email().style.getPropertyPriority("outline")).toBe("");
    });

    it("devolve o estilo original do campo, inclusive a prioridade", async () => {
      email().style.setProperty("outline", "1px dashed blue", "important");
      await highlightEmail();
      await highlightEmail();
      vi.advanceTimersByTime(1500);
      expect(email().style.getPropertyValue("outline")).toBe("1px dashed blue");
      expect(email().style.getPropertyPriority("outline")).toBe("important");
    });

    it("não apaga a marcação de um campo marcado durante o destaque", async () => {
      await highlightEmail();
      await sendContentMessage({ action: ACTIONS.MARK_FIELD, selector: "#email" });
      vi.advanceTimersByTime(1500);
      expect(email().style.getPropertyValue("outline")).toContain("#f2d531");
      // Ao desmarcar, volta ao estilo de antes de tudo, não ao amarelo do destaque.
      await sendContentMessage({ action: ACTIONS.UNMARK_FIELD, selector: "#email" });
      expect(email().style.getPropertyValue("outline")).toBe("");
    });
  });

  it("remove controles antigos ao sincronizar uma lista vazia", async () => {
    await sendContentMessage({
      action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS,
      fields: [{ key: "email-field", selector: "#email", label: "E-mail" }]
    });
    expect(document.querySelectorAll(".fakedata-page-fill")).toHaveLength(1);
    expect(await sendContentMessage({ action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS, fields: [] }))
      .toEqual({ updated: true, count: 0 });
    expect(document.querySelectorAll(".fakedata-page-fill")).toHaveLength(0);
  });

  it("oculta e reexibe controles flutuantes sem alterar o preenchimento", async () => {
    await sendContentMessage({
      action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS,
      fields: [{ key: "email-field", selector: "#email", label: "E-mail" }]
    });
    expect(document.querySelectorAll(".fakedata-page-fill")).toHaveLength(1);

    expect(await sendContentMessage({
      action: ACTIONS.SET_PAGE_FIELD_CONTROLS_VISIBILITY,
      visible: false
    })).toEqual({ updated: true, count: 0 });
    expect(document.querySelectorAll(".fakedata-page-fill")).toHaveLength(0);

    expect(await sendContentMessage({
      action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS,
      visible: true,
      fields: [{ key: "email-field", selector: "#email", label: "E-mail" }]
    })).toEqual({ updated: true, count: 1 });
  });

  it("marca todos os seletores e informa falhas sem interromper o lote", async () => {
    const response = await sendContentMessage({
      action: ACTIONS.MARK_ALL_FIELDS,
      selectors: ["#email", "#missing"]
    });
    expect(response.marked).toBe(1);
    expect(response.total).toBe(2);
    expect(response.failed).toEqual(["#missing"]);
    expect((await sendContentMessage({
      action: ACTIONS.UNMARK_ALL_FIELDS,
      selectors: ["#email", "#missing"]
    })).unmarked).toBeGreaterThanOrEqual(1);
  });

  it("conta e marca correspondências do playground", async () => {
    expect(await sendContentMessage({ action: ACTIONS.COUNT_SELECTOR_MATCHES, selector: "input" }))
      .toEqual({ count: 2 });
    expect(await sendContentMessage({ action: ACTIONS.MARK_SELECTOR_MATCHES, selector: "input" }))
      .toEqual({ count: 2 });
    expect(await sendContentMessage({ action: ACTIONS.UNMARK_SELECTOR_MATCHES, selector: "input" }))
      .toEqual({ count: 2 });
  });

  it("preenche datas, meses e números normalizando formatos brasileiros", async () => {
    document.body.insertAdjacentHTML("beforeend", `
      <input id="date" type="date">
      <input id="month" type="month">
      <input id="number" type="number">
    `);
    await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#date", value: "03/04/2025" });
    await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#month", value: "03/04/2025" });
    await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#number", value: "R$ 1.234,56" });
    expect(document.querySelector("#date").value).toBe("2025-04-03");
    expect(document.querySelector("#month").value).toBe("2025-04");
    expect(document.querySelector("#number").value).toBe("1234.56");
  });

  it("preenche selects por valor, texto ou escolha aleatória e trata select vazio", async () => {
    document.querySelector("#uf").innerHTML = "<option value='CE'>Ceará</option><option value='SP'>São Paulo</option>";
    await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#uf", value: "São Paulo" });
    expect(document.querySelector("#uf").value).toBe("SP");
    document.querySelector("#uf").innerHTML = "<option value=''>Selecione</option>";
    expect(await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#uf", value: "SP" })).toEqual({ filled: false });
  });

  it("select sem opção correspondente usa a escolha enviada pelo popup, sem Math.random", async () => {
    const randomSpy = vi.spyOn(Math, "random");
    const select = document.querySelector("#uf");
    select.innerHTML = "<option value=''>Selecione</option><option value='CE'>Ceará</option>" +
      "<option value='SP'>São Paulo</option><option value='RJ'>Rio de Janeiro</option>";
    const fillWithPick = async (optionPick) => {
      select.value = "";
      await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#uf", value: "Valor inexistente", optionPick });
      return select.value;
    };

    // Índice = floor(optionPick × opções válidas); a mesma escolha repete a mesma opção.
    expect(await fillWithPick(0.5)).toBe("SP");
    expect(await fillWithPick(0.5)).toBe("SP");
    expect(await fillWithPick(0.99)).toBe("RJ");
    // Sem o campo (ou com valor inválido) cai na primeira opção válida, sempre a mesma.
    expect(await fillWithPick(undefined)).toBe("CE");
    expect(await fillWithPick(7)).toBe("CE");

    await sendContentMessage({
      action: ACTIONS.FILL_ALL,
      fields: [{ selector: "#uf", value: "Outro inexistente", optionPick: 0.4 }]
    });
    expect(select.value).toBe("SP");
    expect(randomSpy).not.toHaveBeenCalled();
  });

  // Bug: option.disabled continua false quando quem está desabilitado é o <optgroup>.
  describe("select com <optgroup disabled>", () => {
    const fillPlan = (value, optionPick) =>
      sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#uf", value, optionPick });

    beforeEach(() => {
      document.querySelector("#uf").innerHTML = `<option value="">Selecione</option>
        <optgroup label="Esgotados" disabled><option value="ouro">Ouro</option><option value="prata">Prata</option></optgroup>
        <optgroup label="Disponíveis"><option value="bronze">Bronze</option><option value="cobre" disabled>Cobre</option></optgroup>
        <option value="ferro">Ferro</option>`;
    });

    it("não escolhe a opção do grupo desabilitado nem quando ela corresponde ao valor", async () => {
      expect(await fillPlan("Ouro", 0)).toEqual({ filled: true });
      expect(document.querySelector("#uf").value).toBe("bronze");
    });

    it.each([[0, "bronze"], [0.49, "bronze"], [0.5, "ferro"], [0.99, "ferro"]])("sorteio %s escolhe só entre as habilitadas", async (pick, expected) => {
      await fillPlan("Valor inexistente", pick);
      expect(document.querySelector("#uf").value).toBe(expected);
    });

    it("não preenche quando todas as opções estão em grupo desabilitado", async () => {
      document.querySelector("#uf").innerHTML = `<option value="">Selecione</option>
        <optgroup label="Esgotados" disabled><option value="ouro">Ouro</option></optgroup>`;
      expect(await fillPlan("Ouro", 0)).toEqual({ filled: false });
      expect(document.querySelector("#uf").value).toBe("");
    });

    it.each(["prata", "cobre"])("desfazer devolve a opção desabilitada que já vinha escolhida (%s)", async (initial) => {
      const select = document.querySelector("#uf");
      select.value = initial;
      await sendContentMessage({ action: ACTIONS.FILL_ALL, fields: [{ selector: "#uf", value: "Ferro", optionPick: 0 }] });
      expect(select.value).toBe("ferro");
      await sendContentMessage({ action: ACTIONS.UNDO_FILL });
      expect(select.value).toBe(initial);
    });
  });

  it("select customizado sem opção correspondente usa a escolha enviada pelo popup", async () => {
    const randomSpy = vi.spyOn(Math, "random");
    document.body.insertAdjacentHTML("beforeend", `
      <multi-select id="pais"><input role="combobox"><div><ul class="ui-autocomplete">
        <li list-select>Argentina</li><li list-select>Brasil</li><li list-select>Chile</li>
      </ul></div></multi-select>
    `);
    const clicked = [];
    document.querySelectorAll("#pais li").forEach((item) => item.addEventListener("click", () => clicked.push(item.textContent)));

    await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#pais", value: "Uruguai", optionPick: 0.7 });
    await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#pais", value: "Uruguai" });

    expect(clicked).toEqual(["Chile", "Argentina"]);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  // Bug: com o valor gerado "SP - São Paulo", a primeira sigla contida no texto vencia
  // ("PA" está em "paulo") e o select ficava com outra UF.
  describe("escolha da opção de UF", () => {
    const FORMATS = [
      ["só sigla", ({ sigla }) => ({ value: sigla, text: sigla })],
      ["só nome, value com a sigla", ({ sigla, nome }) => ({ value: sigla, text: nome })],
      ["só nome, value numérico", ({ nome }, index) => ({ value: String(index + 11), text: nome })],
      ["só sigla, value numérico", ({ sigla }, index) => ({ value: String(index + 11), text: sigla })],
      ["SP - São Paulo", ({ sigla, nome }, index) => ({ value: String(index + 11), text: `${sigla} - ${nome}` })],
      ["SP-São Paulo", ({ sigla, nome }, index) => ({ value: String(index + 11), text: `${sigla}-${nome}` })],
      ["São Paulo (SP)", ({ sigla, nome }, index) => ({ value: String(index + 11), text: `${nome} (${sigla})` })],
      ["São Paulo/SP", ({ sigla, nome }, index) => ({ value: String(index + 11), text: `${nome}/${sigla}` })],
      ["35 - São Paulo", ({ nome }, index) => ({ value: `id${index}`, text: `${index + 11} - ${nome}` })],
      ["Estado: São Paulo", ({ nome }, index) => ({ value: `id${index}`, text: `Estado: ${nome}` })],
      ["texto sem a UF, value BR-SP", ({ sigla }, index) => ({ value: `BR-${sigla}`, text: `Unidade ${index}` })]
    ];
    // As duas ordens: nenhum acerto pode depender de a opção certa vir antes da parecida.
    const ORDERS = [["ordem alfabética", (list) => list], ["ordem inversa", (list) => [...list].reverse()]];

    const CASES = FORMATS.flatMap(([format, toOption]) =>
      ORDERS.map(([order, sort]) => [format, order, sort(ESTADOS.map((estado, index) => ({ ...estado, ...toOption(estado, index) })))]));
    const expected = Object.fromEntries(ESTADOS.map(({ sigla }) => [sigla, sigla]));

    it.each(CASES)("select nativo: as 27 UFs com opções \"%s\" (%s)", async (_format, _order, options) => {
      const select = document.querySelector("#uf");
      select.innerHTML = "<option value=''>Selecione</option>";
      options.forEach(({ value, text }) => select.add(new window.Option(text, value)));

      const chosen = {};
      for (const { sigla, nome } of ESTADOS) {
        select.value = "";
        await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#uf", value: `${sigla} - ${nome}`, optionPick: 0 });
        chosen[sigla] = options.find(({ value }) => value === select.value)?.sigla;
      }
      expect(chosen).toEqual(expected);
    });

    it.each(CASES.filter(([format]) => !format.includes("BR-SP")))("select customizado: as 27 UFs com opções \"%s\" (%s)", async (_format, _order, options) => {
      document.body.insertAdjacentHTML("beforeend", `
        <multi-select id="ufs"><input role="combobox"><div><ul class="ui-autocomplete">
          ${options.map(({ sigla, text }) => `<li list-select data-uf="${sigla}">${text}</li>`).join("")}
        </ul></div></multi-select>
      `);
      let clicked;
      document.querySelector("#ufs ul").addEventListener("click", (event) => { clicked = event.target.dataset.uf; });

      const chosen = {};
      for (const { sigla, nome } of ESTADOS) {
        clicked = undefined;
        await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#ufs", value: `${sigla} - ${nome}`, optionPick: 0 });
        chosen[sigla] = clicked;
      }
      expect(chosen).toEqual(expected);
    });

    it("usa optionPick quando a UF gerada não está na lista", async () => {
      const select = document.querySelector("#uf");
      select.innerHTML = "<option>PA</option><option>MA</option><option>RJ</option>";
      await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#uf", value: "SP - São Paulo", optionPick: 0.9 });
      expect(select.value).toBe("RJ");
    });
  });

  it("desfazer volta para o value anterior mesmo quando outra opção tem esse número no texto", async () => {
    const select = document.querySelector("#uf");
    select.innerHTML = "<option value='1'>2</option><option value='2'>3</option><option value='3'>4</option>";
    select.value = "2";
    await sendContentMessage({ action: ACTIONS.FILL_ALL, fields: [{ selector: "#uf", value: "4" }] });
    expect(select.value).toBe("3");
    await sendContentMessage({ action: ACTIONS.UNDO_FILL });
    expect(select.value).toBe("2");
  });

  it("tipo sanguíneo por extenso: o Rh certo no select nativo e no customizado, sem sorteio", async () => {
    const texts = ["A positivo", "A negativo", "O positivo", "O negativo"];
    document.querySelector("#uf").innerHTML = texts.map((text, index) => `<option value="${index}">${text}</option>`).join("");
    document.body.insertAdjacentHTML("beforeend", `<multi-select id="sangue"><input role="combobox"><div><ul class="ui-autocomplete">${
      texts.map((text) => `<li list-select>${text}</li>`).join("")}</ul></div></multi-select>`);
    const clicked = [];
    document.querySelector("#sangue ul").addEventListener("click", (event) => clicked.push(event.target.textContent));

    for (const [value, expected] of [["A-", "A negativo"], ["A+", "A positivo"], ["O-", "O negativo"], ["O+", "O positivo"]]) {
      await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#uf", value, optionPick: 0.3 });
      await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#sangue", value, optionPick: 0.3 });
      expect([document.querySelector("#uf").selectedOptions[0].textContent, clicked.at(-1)]).toEqual([expected, expected]);
    }
  });

  // Bug: o select customizado clicava em opções desabilitadas; o nativo já as ignorava.
  describe("opções desabilitadas do select customizado", () => {
    const fillPlan = async (itemsHtml, value, optionPick) => {
      document.querySelector("#plano")?.remove();
      document.body.insertAdjacentHTML("beforeend",
        `<multi-select id="plano"><input role="combobox"><div><ul class="ui-autocomplete">${itemsHtml}</ul></div></multi-select>`);
      const clicked = [];
      document.querySelector("#plano ul").addEventListener("click", (event) => clicked.push(event.target.textContent.trim()));
      const { filled } = await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#plano", value, optionPick });
      return { filled, clicked };
    };

    it.each([
      ["aria-disabled", '<li list-select aria-disabled="true">Ouro</li>'],
      ["grupo com aria-disabled", '<div role="group" aria-disabled="true"><li list-select>Ouro</li></div>'],
      ["botão disabled", '<button role="option" disabled>Ouro</button>'],
      ["disabled", '<li list-select class="disabled">Ouro</li>'],
      ["ui-state-disabled", '<li class="ui-menu-item ui-state-disabled">Ouro</li>'],
      ["select2-results__option--disabled", '<li class="select2-results__option select2-results__option--disabled">Ouro</li>'],
      ["Mui-disabled", '<li role="option" class="Mui-disabled">Ouro</li>']
    ])("%s: não é escolhida pela correspondência nem pelo optionPick", async (_kind, disabledItem) => {
      const items = `${disabledItem}<li list-select>Prata</li><li list-select>Bronze</li>`;

      expect(await fillPlan(items, "Ouro", 0)).toEqual({ filled: true, clicked: ["Prata"] });
      // O índice conta só as opções habilitadas: floor(0,5 × 2) = 1.
      expect(await fillPlan(items, "Inexistente", 0.5)).toEqual({ filled: true, clicked: ["Bronze"] });
    });

    it("escolhe a habilitada quando há outra igual desabilitada", async () => {
      const items = '<li list-select aria-disabled="true">Ouro</li><li list-select>Prata</li><li list-select>Plano Ouro</li>';
      expect(await fillPlan(items, "Ouro", 0)).toEqual({ filled: true, clicked: ["Plano Ouro"] });
    });

    it("aria-disabled=\"false\" e classes que só citam disabled continuam valendo", async () => {
      const items = '<li list-select>Prata</li><li list-select aria-disabled="false" class="disabled:opacity-50 not-disabled">Ouro</li>';
      expect(await fillPlan(items, "Ouro", 0)).toEqual({ filled: true, clicked: ["Ouro"] });
    });

    it("não clica em nada e retorna falha quando todas estão desabilitadas", async () => {
      const items = '<li list-select aria-disabled="true">Ouro</li><li list-select class="is-disabled">Prata</li>';
      expect(await fillPlan(items, "Ouro", 0)).toEqual({ filled: false, clicked: [] });
    });
  });

  it("retorna falha para campo desabilitado e aceita mensagem desconhecida", async () => {
    document.querySelector("#email").disabled = true;
    expect(await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#email", value: "x" })).toEqual({ filled: false });
    sendContentMessage({ action: "UNKNOWN_ACTION" });
    sendContentMessage(null);
  });

  it("captura o próximo clique e atualiza controles inválidos", async () => {
    const pending = sendContentMessage({ action: ACTIONS.CAPTURE_NEXT_CLICK });
    await new Promise((resolveTick) => setTimeout(resolveTick, 0));
    document.querySelector("#email").click();
    const capture = await pending;
    expect(capture.captured).toBe(true);

    expect(await sendContentMessage({
      action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS,
      fields: [{ key: "missing", selector: "#missing", label: "Ausente" }, null, {}]
    })).toEqual({ updated: true, count: 0 });
  });

  it("preenche e marca componentes customizados e evita menus sem opções", async () => {
    document.body.insertAdjacentHTML("beforeend", `
      <multi-select id="custom"><input role="combobox"><div><ul class="ui-autocomplete"><li list-select>Brasil</li></ul></div></multi-select>
      <multi-select id="empty"><input role="combobox"></multi-select>
    `);
    const option = document.querySelector("#custom li");
    option.addEventListener("click", vi.fn());
    expect((await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#custom", value: "Brasil" })).filled).toBe(true);
    expect((await sendContentMessage({ action: ACTIONS.MARK_FIELD, selector: "#custom" })).marked).toBe(true);
    document.querySelector("#custom").remove();
    expect((await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#empty", value: "Brasil" })).filled).toBe(false);
    expect((await sendContentMessage({ action: ACTIONS.UNMARK_FIELD, selector: "#custom" })).unmarked).toBe(true);
  });

  it("preenche select2 usando o campo nativo associado ao combobox", async () => {
    document.body.insertAdjacentHTML("beforeend", `
      <select id="country" class="select2-hidden-accessible"><option value="BR">Brasil</option></select>
      <span id="select2-country-container" class="select2-selection"></span>
    `);
    expect((await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#country", value: "Brasil" })).filled).toBe(true);
    expect(document.querySelector("#country").value).toBe("BR");
  });

  it("mantém um único destaque quando seletores compartilham o mesmo alvo", async () => {
    expect((await sendContentMessage({ action: ACTIONS.MARK_FIELD, selector: "#email" })).marked).toBe(true);
    expect((await sendContentMessage({ action: ACTIONS.MARK_FIELD, selector: "input[type='email']" })).marked).toBe(true);
    expect((await sendContentMessage({ action: ACTIONS.UNMARK_FIELD, selector: "#email" })).unmarked).toBe(true);
    expect(await sendContentMessage({ action: ACTIONS.UNMARK_FIELD, selector: "#missing" })).toEqual({ unmarked: true });
  });

  it("retorna resultados parciais no preenchimento em lote", async () => {
    const response = await sendContentMessage({
      action: ACTIONS.FILL_ALL,
      fields: [
        { selector: "#email", value: "ok@example.test" },
        { selector: "#missing", value: "falha" }
      ]
    });
    expect(response.filled).toBe(1);
    expect(response.total).toBe(2);
    expect(response.failed).toEqual([
      { selector: "#missing", error: expect.stringContaining("não encontrado") }
    ]);
  });

  it("desfaz o último preenchimento restaurando os valores anteriores", async () => {
    document.querySelector("#email").value = "antes@example.test";
    document.querySelector("#cpf").value = "00000000000";

    const preenchido = await sendContentMessage({
      action: ACTIONS.FILL_ALL,
      fields: [
        { selector: "#email", value: "depois@example.test" },
        { selector: "#cpf", value: "12345678900" },
        { selector: "#uf", value: "SP" }
      ]
    });
    expect(preenchido.filled).toBe(3);
    expect(document.querySelector("#email").value).toBe("depois@example.test");
    expect(document.querySelector("#uf").value).toBe("SP");

    const desfeito = await sendContentMessage({ action: ACTIONS.UNDO_FILL });
    expect(desfeito.restored).toBe(3);
    expect(desfeito.failed).toEqual([]);
    expect(document.querySelector("#email").value).toBe("antes@example.test");
    expect(document.querySelector("#cpf").value).toBe("00000000000");
    expect(document.querySelector("#uf").value).toBe("");

    expect(await sendContentMessage({ action: ACTIONS.UNDO_FILL })).toMatchObject({
      restored: 0,
      total: 0,
      error: expect.stringContaining("Nenhum preenchimento")
    });
  });

  // Bug: o select customizado não tem value, o snapshot guardava "" e o Desfazer clicava na
  // primeira opção. Desfazer nunca sorteia nem chuta: ou volta ao que era, ou diz que não voltou.
  describe("desfazer em select", () => {
    const fillAll = (selector, value, optionPick = 0) =>
      sendContentMessage({ action: ACTIONS.FILL_ALL, fields: [{ selector, value, optionPick }] });
    const undo = () => sendContentMessage({ action: ACTIONS.UNDO_FILL });
    const RESTORED = { restored: 1, total: 1, failed: [] };
    const notRestored = (selector) => ({
      restored: 0, total: 1, failed: [{ selector, error: "O valor anterior não pôde ser restaurado." }]
    });

    // Combobox ARIA (div com o texto escolhido e lista à parte), como o de sistemas reais.
    function addCombobox({ options = ["Acre", "Bahia", "Ceará"], shown = "Escolha", aria = true, multiple = false } = {}) {
      document.body.insertAdjacentHTML("beforeend", `
        <div id="cb" role="combobox" tabindex="0" aria-controls="cb-list" aria-expanded="false">${shown}</div>
        <ul id="cb-list" role="listbox" ${multiple ? 'aria-multiselectable="true"' : ""} hidden>
          ${options.map((text) => `<li role="option"${aria ? ` aria-selected="${text === shown}"` : ""}>${text}</li>`).join("")}</ul>`);
      const box = document.querySelector("#cb");
      const list = document.querySelector("#cb-list");
      const clicks = [];
      box.addEventListener("click", () => { list.hidden = false; });
      list.addEventListener("click", (event) => {
        const option = event.target.closest("li");
        clicks.push(option.textContent);
        if (multiple) option.setAttribute("aria-selected", String(option.getAttribute("aria-selected") !== "true"));
        else if (aria) list.querySelectorAll("li").forEach((item) => item.setAttribute("aria-selected", String(item === option)));
        box.textContent = multiple
          ? [...list.querySelectorAll("[aria-selected=true]")].map((item) => item.textContent).join(", ") || "Escolha"
          : option.textContent;
        if (!multiple) list.hidden = true;
      });
      return { box, list, clicks };
    }

    // <multi-select> com a escolha no input interno.
    function addMultiSelect(value = "") {
      document.body.insertAdjacentHTML("beforeend", `<multi-select id="ms"><input role="combobox"><div><ul class="ui-autocomplete">
        <li list-select>Ouro</li><li list-select>Prata</li><li list-select>Bronze</li></ul></div></multi-select>`);
      const input = document.querySelector("#ms input");
      input.value = value;
      const clicks = [];
      document.querySelector("#ms ul").addEventListener("click", (event) => { clicks.push(event.target.textContent); input.value = event.target.textContent; });
      return { input, clicks };
    }

    it.each([true, false])("combobox volta à opção anterior (aria-selected: %s)", async (aria) => {
      const { box, clicks } = addCombobox({ shown: "Bahia", aria });
      await fillAll("#cb", "Ceará");
      expect(box.textContent).toBe("Ceará");
      expect(await undo()).toEqual(RESTORED);
      expect(box.textContent).toBe("Bahia");
      expect(clicks).toEqual(["Ceará", "Bahia"]);
    });

    it("combobox com texto mostrado diferente do texto da opção volta pelo aria-selected", async () => {
      const { box, list, clicks } = addCombobox({ options: ["AC - Acre", "BA - Bahia", "CE - Ceará"], shown: "BA" });
      list.children[1].setAttribute("aria-selected", "true");
      list.addEventListener("click", (event) => { box.textContent = event.target.textContent.slice(0, 2); });
      await fillAll("#cb", "Ceará");
      expect(await undo()).toEqual(RESTORED);
      expect(box.textContent).toBe("BA");
      expect(clicks.at(-1)).toBe("BA - Bahia");
    });

    it("combobox sem escolha antes: não clica em opção nenhuma e conta como não restaurado", async () => {
      const { box, clicks } = addCombobox();
      await fillAll("#cb", "Ceará");
      expect(await undo()).toEqual(notRestored("#cb"));
      expect(clicks).toEqual(["Ceará"]);
      expect(box.textContent).toBe("Ceará");
    });

    it("combobox em que a opção anterior sumiu ou foi desabilitada: não clica em nada", async () => {
      const { list, clicks } = addCombobox({ shown: "Bahia" });
      await fillAll("#cb", "Ceará");
      list.children[1].setAttribute("aria-disabled", "true");
      expect(await undo()).toEqual(notRestored("#cb"));
      expect(clicks).toEqual(["Ceará"]);

      await fillAll("#cb", "Acre");
      list.children[2].remove();
      expect(await undo()).toEqual(notRestored("#cb"));
      expect(clicks).toEqual(["Ceará", "Acre"]);
    });

    it("lista com o texto do placeholder como opção volta para ela", async () => {
      const { box } = addCombobox({ options: ["Escolha", "Bahia", "Ceará"] });
      await fillAll("#cb", "Ceará");
      expect(await undo()).toEqual(RESTORED);
      expect(box.textContent).toBe("Escolha");
    });

    it("combobox que já tinha a opção escolhida pelo preenchimento conta como restaurado sem clicar de novo", async () => {
      const { clicks } = addCombobox({ shown: "Ceará" });
      await fillAll("#cb", "Ceará");
      expect(await undo()).toEqual(RESTORED);
      expect(clicks).toEqual(["Ceará"]);
    });

    it("componente que não mostra a escolha em lugar nenhum conta como não restaurado", async () => {
      document.body.insertAdjacentHTML("beforeend", `<multi-select id="ms"><input role="combobox"><div><ul class="ui-autocomplete">
        <li list-select>Ouro</li><li list-select>Prata</li></ul></div></multi-select>`);
      const clicks = [];
      document.querySelector("#ms ul").addEventListener("click", (event) => clicks.push(event.target.textContent));
      await fillAll("#ms", "Prata");
      expect(await undo()).toEqual(notRestored("#ms"));
      expect(clicks).toEqual(["Prata"]);
    });

    it("multi-select volta ao value anterior do input interno", async () => {
      const { input, clicks } = addMultiSelect("Prata");
      await fillAll("#ms", "Bronze");
      expect(await undo()).toEqual(RESTORED);
      expect(input.value).toBe("Prata");
      expect(clicks).toEqual(["Bronze", "Prata"]);
    });

    it("multi-select vazio antes: limpa o input interno sem clicar em opção", async () => {
      const { input, clicks } = addMultiSelect("");
      const events = [];
      input.addEventListener("change", () => events.push(input.value));
      await fillAll("#ms", "Bronze");
      expect(await undo()).toEqual(RESTORED);
      expect(input.value).toBe("");
      expect(events).toEqual([""]);
      expect(clicks).toEqual(["Bronze"]);
    });

    it("não limpa o texto quando a escolha também fica em outro lugar do componente", async () => {
      const { input } = addMultiSelect("");
      document.querySelector("#ms").insertAdjacentHTML("beforeend", '<input type="hidden" value="">');
      document.querySelector("#ms ul").addEventListener("click", () => { document.querySelector("#ms input[type=hidden]").value = "3"; });
      await fillAll("#ms", "Bronze");
      expect(await undo()).toEqual(notRestored("#ms"));
      expect(input.value).toBe("Bronze");
    });

    it("lista de seleção múltipla desmarca só o que o preenchimento marcou", async () => {
      const { box, clicks } = addCombobox({ shown: "Bahia", multiple: true });
      await fillAll("#cb", "Ceará");
      expect(box.textContent).toBe("Bahia, Ceará");
      expect(await undo()).toEqual(RESTORED);
      expect(box.textContent).toBe("Bahia");
      expect(clicks).toEqual(["Ceará", "Ceará"]);
    });

    it.each([
      ["placeholder vazio e desabilitado", "<option value='' disabled selected>Selecione</option><option value='CE'>Ceará</option><option value='SP'>São Paulo</option>"],
      ["placeholder sem value", "<option selected>Selecione</option><option value='CE'>Ceará</option><option value='SP'>São Paulo</option>"],
      ["placeholder com value 0", "<option value='CE'>Ceará</option><option value='0' selected>Selecione</option><option value='SP'>São Paulo</option>"],
      ["value repetido", "<option value='x'>Ceará</option><option value='x' selected>Bahia</option><option value='SP'>São Paulo</option>"],
      ["texto vazio", "<option value='CE'>Ceará</option><option value='n' selected></option><option value='SP'>São Paulo</option>"]
    ])("select nativo no %s volta para a mesma opção", async (_name, options) => {
      const select = document.querySelector("#uf");
      select.innerHTML = options;
      const before = select.selectedIndex;
      await fillAll("#uf", "SP");
      expect(select.value).toBe("SP");
      expect(await undo()).toEqual(RESTORED);
      expect(select.selectedIndex).toBe(before);
    });

    it("select nativo sem nada escolhido volta a ficar sem nada", async () => {
      const select = document.querySelector("#uf");
      select.innerHTML = "<option value='CE'>Ceará</option><option value='SP'>São Paulo</option>";
      select.selectedIndex = -1;
      await fillAll("#uf", "SP");
      expect(await undo()).toEqual(RESTORED);
      expect(select.selectedIndex).toBe(-1);
    });

    it("select nativo múltiplo volta com todas as opções de antes", async () => {
      const select = document.querySelector("#uf");
      select.multiple = true;
      select.innerHTML = "<option value='CE' selected>Ceará</option><option value='BA' selected>Bahia</option><option value='SP'>São Paulo</option>";
      await fillAll("#uf", "SP");
      expect(await undo()).toEqual(RESTORED);
      expect([...select.selectedOptions].map((option) => option.value)).toEqual(["CE", "BA"]);
    });

    it("select nativo em que a opção anterior sumiu não escolhe outra", async () => {
      const select = document.querySelector("#uf");
      select.value = "CE";
      const changes = [];
      await fillAll("#uf", "SP");
      select.querySelector("[value=CE]").remove();
      select.addEventListener("change", () => changes.push(select.value));
      expect(await undo()).toEqual(notRestored("#uf"));
      expect(select.value).toBe("SP");
      expect(changes).toEqual([]);
    });

    it("select nativo espera as opções voltarem (listas em cascata)", async () => {
      const select = document.querySelector("#uf");
      select.value = "CE";
      const options = select.innerHTML;
      await fillAll("#uf", "SP");
      select.innerHTML = "";
      setTimeout(() => { select.innerHTML = options; }, 50);
      expect(await undo()).toEqual(RESTORED);
      expect(select.value).toBe("CE");
    });

    it("Select2 volta à opção do select nativo que ele esconde", async () => {
      document.body.insertAdjacentHTML("beforeend", `
        <select id="s2" class="select2-hidden-accessible"><option value="1">Ouro</option><option value="2" selected>Prata</option><option value="3">Bronze</option></select>
        <span class="select2-container"><span id="s2-box" role="combobox" aria-labelledby="select2-s2-container"><span id="select2-s2-container">Prata</span></span></span>`);
      await fillAll("#s2-box", "Bronze");
      expect(document.querySelector("#s2").value).toBe("3");
      expect(await undo()).toEqual(RESTORED);
      expect(document.querySelector("#s2").value).toBe("2");
    });
  });

  it("aplica o delay configurado entre preenchimentos", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");

    await sendContentMessage({
      action: ACTIONS.FILL_ALL,
      delay: 120,
      fields: [
        { selector: "#email", value: "a@example.test" },
        { selector: "#cpf", value: "123" }
      ]
    });

    expect(setTimeoutSpy.mock.calls.some(([, ms]) => ms === 120)).toBe(true);
    setTimeoutSpy.mockRestore();
  });

  // Bug: Limpar durante o Preencher todos deixava os campos seguintes serem preenchidos
  // depois da limpeza (e a etiqueta Preenchido voltava no popup).
  it("Limpar interrompe um Preencher todos em andamento", async () => {
    const preenchimento = sendContentMessage({
      action: ACTIONS.FILL_ALL,
      delay: 30,
      fields: [
        { selector: "#email", value: "a@example.test" },
        { selector: "#cpf", value: "12345678900" },
        { selector: "#uf", value: "SP" }
      ]
    });
    await new Promise((resolveTick) => setTimeout(resolveTick, 10));
    expect(document.querySelector("#email").value).toBe("a@example.test");

    const limpeza = await sendContentMessage({ action: ACTIONS.CLEAR_PAGE_FIELDS, selectors: ["#email", "#cpf", "#uf"] });
    expect(limpeza).toEqual({ cleared: 3, total: 3, failed: [] });

    expect(await preenchimento).toEqual({ filled: 0, total: 3, failed: [], cancelled: true });
    expect(document.querySelector("#email").value).toBe("");
    expect(document.querySelector("#cpf").value).toBe("");
    expect(document.querySelector("#uf").value).toBe("");
    // O preenchimento interrompido não deixa nada para desfazer.
    expect(await sendContentMessage({ action: ACTIONS.UNDO_FILL })).toMatchObject({ restored: 0 });
  });

  it("apaga o campo que terminou de ser preenchido depois do Limpar", async () => {
    const uf = document.querySelector("#uf");
    // Select sem opções: o preenchimento fica esperando as opções carregarem.
    uf.innerHTML = "";
    const preenchimento = sendContentMessage({ action: ACTIONS.FILL_ALL, fields: [{ selector: "#uf", value: "SP" }] });
    await new Promise((resolveTick) => setTimeout(resolveTick, 20));
    await sendContentMessage({ action: ACTIONS.CLEAR_PAGE_FIELDS, selectors: ["#uf"] });
    uf.innerHTML = '<option value="">Selecione</option><option value="SP">SP</option>';

    expect(await preenchimento).toMatchObject({ cancelled: true });
    expect(uf.value).toBe("");
  });

  it("atualiza o título do botão de campo quando o preenchimento falha", async () => {
    await sendContentMessage({
      action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS,
      fields: [{ key: "missing", selector: "#email", label: "E-mail" }]
    });
    chrome.runtime.lastError = { message: "Receiver unavailable" };
    document.querySelector(".fakedata-page-fill").click();
    await new Promise((resolveTick) => setTimeout(resolveTick, 0));
    chrome.runtime.lastError = null;
    expect(document.querySelector(".fakedata-page-fill").title).toBe("Não foi possível preencher este campo");
  });

  it("não duplica listeners nem estilo quando o script é injetado duas vezes na mesma página", async () => {
    // O beforeEach já executou content.js uma vez nesta página.
    expect(document.querySelectorAll("#fakedata-page-control-style")).toHaveLength(1);

    await loadContentScript();

    expect(document.querySelectorAll("#fakedata-page-control-style")).toHaveLength(1);
    // A instância original continua ativa e respondendo normalmente.
    const response = await sendContentMessage({ action: ACTIONS.SCAN_FIELDS });
    expect(response.fields.map((field) => field.selector)).toEqual(["#email", "#cpf", "#uf"]);
  });

  it("presume viva a instalação anterior com guarda booleana (formato antigo)", async () => {
    window.__fakedataContentInstalled = true;

    await loadContentScript();

    expect(chrome.runtime.onMessage.addListener).toHaveBeenCalledTimes(1);
  });

  it("desmonta a instalação anterior antes de reinstalar após contexto invalidado", async () => {
    const originalPushState = history.pushState;
    const previousInstall = window.__fakedataContentInstalled;
    chrome.runtime.id = undefined;

    await loadContentScript();

    expect(chrome.runtime.onMessage.addListener).toHaveBeenCalledTimes(2);
    expect(chrome.runtime.onMessage.removeListener).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll("#fakedata-page-control-style")).toHaveLength(1);
    expect(history.pushState).not.toBe(originalPushState);
    expect(previousInstall()).toBe(false);
    // A nova instalação responde normalmente (reparo efetivo da página).
    const response = await sendContentMessage({ action: ACTIONS.SCAN_FIELDS });
    expect(response.fields.map((field) => field.selector)).toEqual(["#email", "#cpf", "#uf"]);
  });

  it("reinstala quando o probe da instalação anterior responde falso (runtime sem id)", async () => {
    chrome.runtime.id = undefined;

    await loadContentScript();

    expect(chrome.runtime.onMessage.addListener).toHaveBeenCalledTimes(2);
  });

  it("reinstala quando o probe lança e o dispose da instalação anterior também falha", async () => {
    const previousInstall = () => {
      throw new Error("contexto invalidado");
    };
    previousInstall.dispose = () => {
      throw new Error("limpeza impossível");
    };
    window.__fakedataContentInstalled = previousInstall;

    await loadContentScript();

    expect(chrome.runtime.onMessage.addListener).toHaveBeenCalledTimes(2);
    const response = await sendContentMessage({ action: ACTIONS.SCAN_FIELDS });
    expect(response.fields.map((field) => field.selector)).toEqual(["#email", "#cpf", "#uf"]);
  });

  it("ignora falha do runtime ao remover o listener durante o dispose", async () => {
    const probe = window.__fakedataContentInstalled;
    chrome.runtime.onMessage.removeListener = vi.fn(() => {
      throw new Error("runtime já invalidado");
    });

    expect(() => probe.dispose()).not.toThrow();
    expect(probe()).toBe(false);
  });

  it("resolve o select nativo do select2 por aria-labelledby e pelo container anterior", async () => {
    document.body.insertAdjacentHTML("beforeend", `
      <div id="combo-wrapper"><input role="combobox" aria-labelledby="select2-city-container"></div>
      <select id="city"><option value="RIO">Rio de Janeiro</option></select>
      <span id="select2-city-container"></span>
      <select id="native-prev"><option value="CE">Ceará</option></select>
      <span id="visual-prev" class="select2-container"><input role="combobox"></span>
    `);

    expect((await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#combo-wrapper", value: "Rio de Janeiro" })).filled).toBe(true);
    expect(document.querySelector("#city").value).toBe("RIO");
    expect((await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#visual-prev", value: "Ceará" })).filled).toBe(true);
    expect(document.querySelector("#native-prev").value).toBe("CE");
  });

  it("destaca o componente visual de selects select2 marcados", async () => {
    document.body.insertAdjacentHTML("beforeend", `
      <select id="sel2-a" class="select2-hidden-accessible"><option value="BR">Brasil</option></select>
      <span id="select2-sel2-a-container" class="select2-selection"></span>
      <select id="sel2-b" class="select2-hidden-accessible"><option value="BR">Brasil</option></select>
      <span class="select2-container"></span>
    `);

    expect((await sendContentMessage({ action: ACTIONS.MARK_FIELD, selector: "#sel2-a" })).marked).toBe(true);
    expect(document.querySelector("#select2-sel2-a-container").style.outline).toContain("#f2d531");
    expect((await sendContentMessage({ action: ACTIONS.MARK_FIELD, selector: "#sel2-b" })).marked).toBe(true);
    expect((await sendContentMessage({ action: ACTIONS.UNMARK_FIELD, selector: "#sel2-b" })).unmarked).toBe(true);
  });

  it("marca o contêiner agrupador quando o campo está oculto", async () => {
    document.body.insertAdjacentHTML("beforeend", `
      <fieldset id="grupo"><input id="oculto" style="display: none"></fieldset>
    `);

    expect((await sendContentMessage({ action: ACTIONS.MARK_FIELD, selector: "#oculto" })).marked).toBe(true);
    expect(document.querySelector("#grupo").style.outline).toContain("#f2d531");
    expect((await sendContentMessage({ action: ACTIONS.UNMARK_FIELD, selector: "#oculto" })).unmarked).toBe(true);
  });

  it("preenche input mesmo sem descritor de valor no protótipo", async () => {
    const prototype = dom.window.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
    delete prototype.value;
    try {
      expect((await sendContentMessage({ action: ACTIONS.FILL_FIELD, selector: "#email", value: "sem-acessor" })).filled).toBe(true);
      expect(document.querySelector("#email").value).toBe("sem-acessor");
    } finally {
      Object.defineProperty(prototype, "value", descriptor);
    }
  });

  it("trata seletor inválido no playground e desmarca campo nunca marcado", async () => {
    expect(await sendContentMessage({ action: ACTIONS.MARK_SELECTOR_MATCHES, selector: "[" }))
      .toEqual({ invalid: true, count: 0 });
    expect(await sendContentMessage({ action: ACTIONS.UNMARK_FIELD, selector: "#email" }))
      .toEqual({ unmarked: true });
  });

  it("restaura o título do botão quando o preenchimento é bem-sucedido", async () => {
    chrome.runtime.sendMessage.mockImplementation((message, callback) => {
      if (typeof callback === "function") callback({ filled: true });
    });
    await sendContentMessage({
      action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS,
      fields: [{ key: "email-field", selector: "#email", label: "E-mail" }]
    });

    document.querySelector(".fakedata-page-fill").click();
    await new Promise((resolveTick) => setTimeout(resolveTick, 0));

    expect(document.querySelector(".fakedata-page-fill").title).toBe("Preencher E-mail");
  });

  it("reexibe controles pela ação de visibilidade e os remove no UPDATE com visible falso", async () => {
    await sendContentMessage({
      action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS,
      fields: [{ key: "email-field", selector: "#email", label: "E-mail" }]
    });

    expect(await sendContentMessage({ action: ACTIONS.SET_PAGE_FIELD_CONTROLS_VISIBILITY, visible: true }))
      .toEqual({ updated: true, count: 1 });
    expect(document.querySelectorAll(".fakedata-page-fill")).toHaveLength(1);

    expect(await sendContentMessage({ action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS, visible: false, fields: [] }))
      .toEqual({ updated: true, count: 0 });
    expect(document.querySelectorAll(".fakedata-page-fill")).toHaveLength(0);
  });

  it("limpa input, textarea, checkbox, radio e contenteditable", async () => {
    document.body.insertAdjacentHTML("beforeend", `
      <textarea id="obs">Observação</textarea>
      <input id="check" type="checkbox" checked>
      <input id="radio" type="radio" checked>
      <div id="bio" contenteditable="true">Olá</div>
    `);
    const fallbackEditable = document.createElement("div");
    fallbackEditable.id = "bio-fallback";
    fallbackEditable.textContent = "Texto";
    Object.defineProperty(fallbackEditable, "isContentEditable", { value: true });
    document.body.appendChild(fallbackEditable);
    const email = document.querySelector("#email");
    email.value = "qa@example.test";
    const inputEvents = vi.fn();
    const changeEvents = vi.fn();
    const checkChange = vi.fn();
    const radioChange = vi.fn();
    const bioInput = vi.fn();
    document.querySelector("#bio").addEventListener("input", bioInput);
    email.addEventListener("input", inputEvents);
    email.addEventListener("change", changeEvents);
    document.querySelector("#check").addEventListener("change", checkChange);
    document.querySelector("#radio").addEventListener("change", radioChange);

    const response = await sendContentMessage({
      action: ACTIONS.CLEAR_PAGE_FIELDS,
      selectors: ["#email", "#obs", "#check", "#radio", "#bio", "#bio-fallback"]
    });

    expect(response).toEqual({ cleared: 6, total: 6, failed: [] });
    expect(email.value).toBe("");
    expect(inputEvents).toHaveBeenCalledTimes(1);
    expect(changeEvents).toHaveBeenCalledTimes(1);
    expect(document.querySelector("#obs").value).toBe("");
    expect(document.querySelector("#check").checked).toBe(false);
    expect(document.querySelector("#radio").checked).toBe(false);
    expect(checkChange).toHaveBeenCalledTimes(1);
    expect(radioChange).toHaveBeenCalledTimes(1);
    expect(document.querySelector("#bio").textContent).toBe("");
    expect(bioInput).toHaveBeenCalledTimes(1);
    expect(document.querySelector("#bio-fallback").textContent).toBe("");
  });

  it("limpa select voltando para a opção vazia ou desmarcando todas as opções", async () => {
    const uf = document.querySelector("#uf");
    uf.value = "CE";
    const changeEvents = vi.fn();
    const inputEvents = vi.fn();
    uf.addEventListener("change", changeEvents);
    uf.addEventListener("input", inputEvents);

    expect(await sendContentMessage({ action: ACTIONS.CLEAR_PAGE_FIELDS, selectors: ["#uf"] }))
      .toEqual({ cleared: 1, total: 1, failed: [] });
    expect(uf.value).toBe("");
    expect(changeEvents).toHaveBeenCalledTimes(1);
    expect(inputEvents).toHaveBeenCalledTimes(1);

    uf.innerHTML = "<option value='CE'>Ceará</option><option value='SP'>São Paulo</option>";
    uf.value = "SP";

    expect(await sendContentMessage({ action: ACTIONS.CLEAR_PAGE_FIELDS, selectors: ["#uf"] }))
      .toEqual({ cleared: 1, total: 1, failed: [] });
    expect(uf.selectedIndex).toBe(-1);
    expect(uf.value).toBe("");
    expect(changeEvents).toHaveBeenCalledTimes(2);
    expect(inputEvents).toHaveBeenCalledTimes(2);
  });

  it("fecha o menu e limpa o texto exibido no select customizado", async () => {
    document.body.insertAdjacentHTML("beforeend", `
      <multi-select id="custom">
        <input role="combobox" value="Brasil">
        <div><ul class="ui-autocomplete"><li list-select>Brasil</li></ul></div>
      </multi-select>
      <multi-select id="custom-div">
        <div role="combobox">Brasil</div>
        <div><ul class="ui-autocomplete"></ul></div>
      </multi-select>
    `);
    const trigger = document.querySelector("#custom input");
    const menu = document.querySelector("#custom > div");
    const divTrigger = document.querySelector("#custom-div [role='combobox']");
    const triggerInput = vi.fn();
    const triggerChange = vi.fn();
    const divInput = vi.fn();
    trigger.addEventListener("input", triggerInput);
    trigger.addEventListener("change", triggerChange);
    divTrigger.addEventListener("input", divInput);
    menu.style.display = "block";

    expect(await sendContentMessage({ action: ACTIONS.CLEAR_PAGE_FIELDS, selectors: ["#custom", "#custom-div"] }))
      .toEqual({ cleared: 2, total: 2, failed: [] });
    expect(trigger.value).toBe("");
    expect(menu.style.display).toBe("none");
    expect(divTrigger.textContent).toBe("");
    expect(triggerInput).toHaveBeenCalledTimes(1);
    expect(triggerChange).toHaveBeenCalledTimes(1);
    expect(divInput).toHaveBeenCalledTimes(1);
  });

  it("não remove outline aplicado pela página em campo não marcado pela extensão", async () => {
    const email = document.querySelector("#email");
    email.style.outline = "1px solid blue";

    expect(await sendContentMessage({ action: ACTIONS.CLEAR_PAGE_FIELDS, selectors: ["#email"] }))
      .toEqual({ cleared: 1, total: 1, failed: [] });

    expect(email.style.outline).toBe("1px solid blue");
  });

  it("registra falhas de seletores inválidos ou inexistentes sem interromper o lote", async () => {
    const email = document.querySelector("#email");
    email.value = "qa@example.test";

    const response = await sendContentMessage({
      action: ACTIONS.CLEAR_PAGE_FIELDS,
      selectors: ["#missing", "[", "", "#email"]
    });

    expect(response.cleared).toBe(1);
    expect(response.total).toBe(4);
    expect(response.failed).toHaveLength(3);
    expect(response.failed[0]).toEqual({ selector: "#missing", error: "Elemento não encontrado: #missing" });
    expect(response.failed[1].selector).toBe("[");
    expect(response.failed[1].error).toContain("Seletor inválido");
    expect(response.failed[2]).toEqual({ selector: "", error: "Seletor inválido: valor vazio" });
    expect(email.value).toBe("");
  });

  it("retorna resultado vazio para lista de seletores vazia ou ausente", async () => {
    expect(await sendContentMessage({ action: ACTIONS.CLEAR_PAGE_FIELDS, selectors: [] }))
      .toEqual({ cleared: 0, total: 0, failed: [] });
    expect(await sendContentMessage({ action: ACTIONS.CLEAR_PAGE_FIELDS }))
      .toEqual({ cleared: 0, total: 0, failed: [] });
  });

  it("remove a marcação dos campos limpos e mantém os controles flutuantes", async () => {
    await sendContentMessage({
      action: ACTIONS.UPDATE_PAGE_FIELD_CONTROLS,
      fields: [{ key: "email-field", selector: "#email", label: "E-mail" }]
    });
    expect((await sendContentMessage({ action: ACTIONS.MARK_FIELD, selector: "#email" })).marked).toBe(true);
    expect(document.querySelector("#email").style.outline).toContain("#f2d531");

    expect(await sendContentMessage({ action: ACTIONS.CLEAR_PAGE_FIELDS, selectors: ["#email"] }))
      .toEqual({ cleared: 1, total: 1, failed: [] });

    expect(document.querySelector("#email").style.outline).toBe("");
    expect(document.querySelectorAll(".fakedata-page-fill")).toHaveLength(1);
  });

  it("coleta falhas individuais no preenchimento em lote", async () => {
    const email = document.querySelector("#email");
    Object.defineProperty(email, "disabled", {
      configurable: true,
      get() {
        throw new Error("explosão");
      }
    });

    const response = await sendContentMessage({
      action: ACTIONS.FILL_ALL,
      fields: [
        { selector: "#email", value: "falha" },
        { selector: "#cpf", value: "ok" }
      ]
    });

    expect(response).toEqual({
      filled: 1,
      total: 2,
      failed: [{ selector: "#email", error: "explosão" }]
    });
  });
});
