// Auditoria de acessibilidade do lado da página (módulo carregado pelo content script).
// Usa o axe-core real, avaliado dentro do JSDOM, e o selector-engine do projeto.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

const AXE_SOURCE = readFileSync(resolve("node_modules/axe-core/axe.min.js"), "utf8");

const PAGE = `<!doctype html><html><head><title>Cadastro</title><style>
  .sem-foco:focus { outline: none; }
  .com-anel:focus { outline: none; box-shadow: 0 0 0 3px blue; }
  .mao { cursor: pointer; }
</style></head><body>
<header><a href="https://wa.me/1" id="whats"><svg></svg></a></header>
<main>
  <h1>Crie sua conta</h1>
  <label for="nome">Nome</label><input id="nome">
  <input id="cpf" placeholder="000.000.000-00">
  <input id="busca" placeholder="Buscar" aria-label="Buscar produtos">
  <div><label for="email">E-mail</label><input id="email" type="email"><span class="error">Digite um e-mail válido</span></div>
  <div><label for="tel">Telefone</label><input id="tel" aria-describedby="tel-erro"><span id="tel-erro" class="error">Telefone inválido</span></div>
  <input id="cep" aria-invalid="true" aria-label="CEP">
  <button id="olho" class="sem-foco"></button>
  <button id="anel" class="com-anel">Anel</button>
  <div id="continuar" onclick="void 0">Continuar</div>
  <div id="fake" role="button">Fake</div>
  <div id="roving" role="tab" tabindex="-1">Guia</div>
  <span id="ajuda" class="mao">Ajuda</span>
  <a id="pos" href="/x" tabindex="2">Primeiro</a>
  <input type="radio" name="r" id="r1"><input type="radio" name="r" id="r2" checked>
  <input type="hidden" id="h">
  <button disabled id="off">Off</button>
  <div data-fakedata-control><button id="nosso"></button></div>
</main></body></html>`;

let dom;

function setupPage(html = PAGE, { withAxe = true } = {}) {
  dom = new JSDOM(html, { url: "https://loja.test/cadastro?token=1", pretendToBeVisual: true, runScripts: "outside-only" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.Element = dom.window.Element;
  globalThis.Node = dom.window.Node;
  globalThis.HTMLElement = dom.window.HTMLElement;
  dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 10, height: 10 }];
  if (withAxe) dom.window.eval(AXE_SOURCE);
  return dom.window;
}

async function loadModules() {
  vi.resetModules();
  const audit = await import("../src/scripts/accessibility-page-audit.js");
  const selectorEngine = await import("../src/scripts/selector-engine.js");
  return { audit, selectorEngine };
}

afterEach(() => dom && dom.window.close());

describe("caminho do elemento", () => {
  it("ida e volta: elementPath e resolvePath", async () => {
    setupPage(PAGE, { withAxe: false });
    const { audit } = await loadModules();
    const cpf = document.getElementById("cpf");
    const path = audit.elementPath(cpf);
    expect(path).toMatch(/^1\.1\.\d+$/);
    expect(audit.resolvePath(path)).toBe(cpf);
    expect(audit.elementPath(document.documentElement)).toBe("");
    expect(audit.resolvePath("")).toBe(document.documentElement);
    expect(audit.resolvePath("9.9.9")).toBe(null);
    expect(audit.resolvePath("a.b")).toBe(null);
  });
});

describe("checagens próprias do FakeData", () => {
  async function own() {
    setupPage(PAGE, { withAxe: false });
    const { audit, selectorEngine } = await loadModules();
    const results = audit.ownChecks(selectorEngine);
    const byRule = (id) => results.find((result) => result.ruleId === id);
    const selectors = (id) => (byRule(id) ? byRule(id).nodes.map((node) => node.selector) : []);
    return { results, byRule, selectors };
  }

  it("rótulo só no placeholder: acusa o CPF, não o campo que tem aria-label", async () => {
    const { byRule, selectors } = await own();
    expect(selectors("fakedata-placeholder-label")).toEqual(["#cpf"]);
    expect(byRule("fakedata-placeholder-label")).toMatchObject({ source: "FakeData", outcome: "violation", impact: "moderate", tags: ["wcag2a", "wcag332"] });
  });

  it("mensagem de erro solta: acusa o e-mail, não o telefone ligado por aria-describedby", async () => {
    const { byRule, selectors } = await own();
    expect(selectors("fakedata-error-unlinked")).toEqual(["#email"]);
    expect(byRule("fakedata-error-unlinked").nodes[0].label).toBe("Digite um e-mail válido");
  });

  it("campo com aria-invalid sem mensagem ligada", async () => {
    const { selectors } = await own();
    expect(selectors("fakedata-invalid-without-message")).toEqual(["#cep"]);
  });

  it("clicável fora do teclado: onclick ou papel interativo sem tabindex; guia com tabindex -1 fica de fora", async () => {
    const { byRule, selectors } = await own();
    expect(selectors("fakedata-click-no-keyboard")).toEqual(["#continuar", "#fake"]);
    expect(byRule("fakedata-click-no-keyboard").impact).toBe("critical");
  });

  it("cursor de mãozinha em elemento sem foco vai para conferir", async () => {
    const { byRule, selectors } = await own();
    expect(selectors("fakedata-pointer-no-keyboard")).toEqual(["#ajuda"]);
    expect(byRule("fakedata-pointer-no-keyboard").impact).toBe("review");
  });

  it("foco invisível: CSS tira o outline sem compensar; com box-shadow no lugar não acusa", async () => {
    const { byRule, selectors } = await own();
    expect(selectors("fakedata-focus-invisible")).toEqual(["#olho"]);
    expect(byRule("fakedata-focus-invisible").tags).toEqual(["wcag2aa", "wcag247"]);
  });

  it("ignora os controles do próprio FakeData na página", async () => {
    const { results } = await own();
    expect(results.flatMap((result) => result.nodes.map((node) => node.selector))).not.toContain("#nosso");
  });

  it("lista as regras próprias com o resultado, para a contagem de regras conferidas", async () => {
    setupPage("<!doctype html><html lang=\"pt-BR\"><head><title>Ok</title></head><body><main><p>Oi</p></main></body></html>", { withAxe: false });
    const { audit, selectorEngine } = await loadModules();
    expect(audit.ownChecks(selectorEngine)).toEqual([]);
    expect(audit.OWN_RULES.map((rule) => rule.id)).toContain("fakedata-focus-invisible");
  });
});

describe("ordem do Tab", () => {
  it("tabindex positivo primeiro, depois a ordem do documento; um botão de opção por grupo; sem ocultos, desabilitados e controles do FakeData", async () => {
    setupPage(PAGE, { withAxe: false });
    const { audit, selectorEngine } = await loadModules();
    const order = audit.tabOrder(selectorEngine).map((item) => item.selector);
    expect(order[0]).toBe("#pos");
    expect(order).toContain("#whats");
    expect(order).toContain("#r2");
    expect(order).not.toContain("#r1");
    expect(order).not.toContain("#h");
    expect(order).not.toContain("#off");
    expect(order).not.toContain("#roving");
    expect(order).not.toContain("#nosso");
    expect(order).not.toContain("#continuar");
    const first = audit.tabOrder(selectorEngine)[0];
    expect(first).toMatchObject({ tag: "a", label: "Primeiro" });
    expect(audit.resolvePath(first.path)).toBe(document.getElementById("pos"));
  });
});

describe("runPageAudit com o axe-core real", () => {
  it("devolve regras, resultados com seletores do projeto e a ordem do Tab", async () => {
    const win = setupPage();
    const { audit, selectorEngine } = await loadModules();
    const cpfPath = audit.elementPath(document.getElementById("cpf"));
    const raw = await audit.runPageAudit({ axe: win.axe, selectorEngine, readerPaths: [cpfPath, "9.9"] });

    expect(raw.page).toEqual({ title: "Cadastro", url: "https://loja.test/cadastro?token=1" });
    expect(raw.axeVersion).toBe("4.14.1");
    const button = raw.results.find((result) => result.ruleId === "button-name");
    expect(button).toMatchObject({ source: "axe-core", outcome: "violation", impact: "critical" });
    expect(button.nodes.map((node) => node.selector)).toContain("#olho");
    expect(button.nodes.map((node) => node.selector)).not.toContain("#nosso");
    expect(raw.results.some((result) => result.ruleId === "fakedata-placeholder-label")).toBe(true);
    expect(raw.rules.find((rule) => rule.id === "button-name").outcome).toBe("violation");
    expect(raw.rules.some((rule) => rule.id === "fakedata-click-no-keyboard")).toBe(true);
    // Caminhos pedidos pelo leitor e os da ordem do Tab; caminho que não existe fica de fora.
    expect(raw.selectorsByPath).toMatchObject({ [cpfPath]: "#cpf" });
    expect(raw.selectorsByPath).not.toHaveProperty("9.9");
    expect(raw.tabOrder.length).toBeGreaterThan(3);
    expect(typeof raw.durationMs).toBe("number");
  });

  it("sem o axe carregado, falha com mensagem clara", async () => {
    setupPage(PAGE, { withAxe: false });
    const { audit, selectorEngine } = await loadModules();
    await expect(audit.runPageAudit({ axe: undefined, selectorEngine })).rejects.toThrow("axe-core não foi carregado");
  });
});

describe("checagens do axe-core em cada elemento", () => {
  it("devolve as checagens que falharam (id e variante), sem configurar locale no axe", async () => {
    const win = setupPage();
    const { audit, selectorEngine } = await loadModules();
    const configure = vi.spyOn(win.axe, "configure");
    const raw = await audit.runPageAudit({ axe: win.axe, selectorEngine });
    const node = raw.results.find((result) => result.ruleId === "button-name").nodes[0];
    expect(configure).not.toHaveBeenCalled();
    expect(node.checks.any.map((check) => check.id)).toContain("button-has-visible-text");
    // A mensagem do axe pode embutir valores de atributos: não sai da página.
    expect(node.checks.any.every((check) => !("message" in check))).toBe(true);
    expect(node.summary).toBe("");
  });
});

describe("opções do axe-core: sem rede e sem mensagens entre frames", () => {
  function stubAxe() {
    const calls = [];
    return {
      calls,
      version: "x",
      frameMessenger: vi.fn((messenger) => calls.push(["frameMessenger", messenger])),
      run: vi.fn(async (context, options) => {
        calls.push(["run", options]);
        return { violations: [], incomplete: [], passes: [], inapplicable: [] };
      })
    };
  }

  it("não pré-carrega o CSSOM (que buscaria folhas de outra origem por XHR): só mídia", async () => {
    setupPage(PAGE, { withAxe: false });
    const { audit, selectorEngine } = await loadModules();
    const axe = stubAxe();
    await audit.runPageAudit({ axe, selectorEngine });
    const [, options] = axe.calls.find(([name]) => name === "run");
    expect(options.preload).toEqual({ assets: ["media"] });
    expect(options.iframes).toBe(false);
  });

  it("desliga o messenger de frames do axe antes de rodar", async () => {
    setupPage(PAGE, { withAxe: false });
    const { audit, selectorEngine } = await loadModules();
    const axe = stubAxe();
    await audit.runPageAudit({ axe, selectorEngine });
    expect(axe.calls.map(([name]) => name)).toEqual(["frameMessenger", "run"]);
    const [, messenger] = axe.calls[0];
    expect(messenger.post()).toBe(false);
    expect(typeof messenger.open(() => {})).toBe("function");
  });
});

describe("trechos de HTML sem valores de campos", () => {
  const SECRET_PAGE = `<!doctype html><html lang="pt-BR"><head><title>Login</title></head><body><main>
    <h1>Entrar</h1>
    <input type="password" id="senha" value="segredo123">
    <textarea id="obs">texto digitado pela pessoa</textarea>
    <select id="doc"><option value="cpf-123.456.789-00">CPF</option></select>
    <div id="area" onclick="void 0"><form id="f"><input type="hidden" name="csrf" value="tok-abc"></form>Enviar</div>
    <button id="b" value="valor-do-botao"></button>
  </main></body></html>`;
  const SECRETS = ["segredo123", "texto digitado pela pessoa", "cpf-123.456.789-00", "tok-abc", "valor-do-botao"];

  it("mascara value de input, option e button, esvazia textarea e mascara input hidden", async () => {
    setupPage(SECRET_PAGE, { withAxe: false });
    const { audit } = await loadModules();
    const html = ["senha", "obs", "doc", "area", "b"].map((id) => audit.sanitizedSnippet(document.getElementById(id))).join("\n");
    SECRETS.forEach((secret) => expect(html).not.toContain(secret));
    expect(html).toContain('type="password"');
    expect(html).toContain('value="***"');
    expect(html).toContain("<textarea id=\"obs\"></textarea>");
    // A página continua intacta: a limpeza é feita num clone.
    expect(document.getElementById("senha").getAttribute("value")).toBe("segredo123");
    expect(document.getElementById("obs").value).toBe("texto digitado pela pessoa");
  });

  it("trecho de elemento grande não clona a página inteira e continua sem valores", async () => {
    setupPage(SECRET_PAGE, { withAxe: false });
    const { audit } = await loadModules();
    const html = audit.sanitizedSnippet(document.documentElement);
    expect(html.startsWith("<html")).toBe(true);
    SECRETS.forEach((secret) => expect(html).not.toContain(secret));
  });

  it("trecho que chega só como texto (sem elemento) também é limpo", async () => {
    setupPage(SECRET_PAGE, { withAxe: false });
    const { audit } = await loadModules();
    expect(audit.sanitizeHtmlString('<input type="hidden" name="t" value="tok-abc"><textarea>oi</textarea>')).toBe('<input type="hidden" name="t" value="***"><textarea></textarea>');
  });

  it("nenhum resultado da análise real leva os valores", async () => {
    const win = setupPage(SECRET_PAGE);
    const { audit, selectorEngine } = await loadModules();
    const raw = await audit.runPageAudit({ axe: win.axe, selectorEngine });
    const serialized = JSON.stringify(raw.results);
    expect(raw.results.length).toBeGreaterThan(0);
    SECRETS.forEach((secret) => expect(serialized).not.toContain(secret));
  });
});

describe("atributos que espelham o valor e URLs com parâmetros nos trechos", () => {
  const MIRROR_PAGE = `<!doctype html><html lang="pt-BR"><head><title>Espelhos</title></head><body><main>
    <h1>Espelhos</h1>
    <div id="caixa">
      <input id="ang" data-cy="campo-nome" class="form-control" placeholder="Nome" data-value="CANARIO-DV" ng-reflect-model="CANARIO-NGREFLECT-TRUNC" aria-valuetext="CANARIO-AVT" aria-valuenow="9876543" data-state="CANARIO-STATE">
      <span id="eco" data-echo="CANARIO-AO-VIVO">eco</span>
      <my-input id="custom" value="CANARIO-CUSTOM" data-foo="CANARIO-CUSTOM-ATTR"></my-input>
      <div id="papel" role="textbox" data-x="CANARIO-ROLE">texto da página</div>
      <div id="dv" data-value="CANARIO-DIV">bloco</div>
      <select id="sel"><option value="a" selected>Plano A</option></select>
      <input id="chk" type="checkbox" checked>
      <template id="tpl"><input value="CANARIO-TPL"><template><input value="CANARIO-TPL2"></template></template>
      <a id="link" href="/conta?token=CANARIO-HREF#CANARIO-FRAG">Conta</a>
      <img id="img" alt="Foto" src="/f.png?t=CANARIO-SRC" srcset="/a.png?x=CANARIO-SS 1x, /b.png#CANARIO-SS2 2x">
      <form id="form" action="/enviar?sessao=CANARIO-ACT"><button id="btn" formaction="/outro?k=CANARIO-FA">Ir</button></form>
      <iframe id="frame" title="Prévia" srcdoc="<p>CANARIO-SRCDOC</p>"></iframe>
    </div>
  </main></body></html>`;

  async function snippetOfBox() {
    setupPage(MIRROR_PAGE, { withAxe: false });
    // Valor digitado ao vivo: o React/Angular espelha parte dele em atributos.
    document.getElementById("ang").value = "CANARIO-NGREFLECT-TRUNCADO-COMPLETO";
    document.getElementById("eco").setAttribute("data-echo", "CANARIO-NGREFLECT-TRUNCADO-COMPLETO");
    const { audit } = await loadModules();
    // Sem o corte de 400 caracteres, para conferir o trecho inteiro.
    return audit.sanitizedHtml(document.getElementById("caixa"));
  }

  it("nenhum canário sobra no trecho depois da limpeza com os valores lidos na página", async () => {
    const html = await snippetOfBox();
    const { audit } = await loadModules();
    const { createSecretMatcher } = await import("../src/scripts/domain/a11y-field-values.js");
    // Só a limpeza estrutural: o espelho num vizinho (data-echo) ainda está lá.
    expect(html.match(/CANARIO[\w-]*/g)).toEqual(["CANARIO-NGREFLECT-TRUNCADO-COMPLETO"]);
    expect(createSecretMatcher(audit.collectFieldSecrets()).mask(html).match(/CANARIO[\w-]*/g)).toBe(null);
  });

  it("campos ficam só com atributos da lista de permissão; seletores estáveis continuam", async () => {
    const html = await snippetOfBox();
    expect(html).toContain('data-cy="campo-nome"');
    expect(html).toContain('placeholder="Nome"');
    expect(html).not.toContain("data-state");
    expect(html).not.toContain("data-foo");
    expect(html).not.toContain("data-x");
    expect(html).toContain('data-value="***"');
    expect(html).toContain('aria-valuenow="***"');
  });

  it("estados marcado e selecionado saem do trecho", async () => {
    const html = await snippetOfBox();
    expect(html).not.toMatch(/\sselected(=|\s|>)/);
    expect(html).not.toMatch(/\schecked(=|\s|>)/);
  });

  it("links e imagens ficam sem query nem fragmento e srcdoc fica vazio", async () => {
    const html = await snippetOfBox();
    expect(html).toContain('href="/conta"');
    expect(html).toContain('src="/f.png"');
    expect(html).toContain('srcset="/a.png 1x, /b.png 2x"');
    expect(html).toContain('action="/enviar"');
    expect(html).toContain('formaction="/outro"');
    expect(html).toContain('srcdoc=""');
  });

  it("a análise real não leva canários em trechos, seletores nem rótulos", async () => {
    const win = setupPage(MIRROR_PAGE);
    document.getElementById("ang").value = "CANARIO-NGREFLECT-TRUNCADO-COMPLETO";
    document.getElementById("eco").setAttribute("data-echo", "CANARIO-NGREFLECT-TRUNCADO-COMPLETO");
    const { audit, selectorEngine } = await loadModules();
    const raw = await audit.runPageAudit({ axe: win.axe, selectorEngine, readerPaths: [audit.elementPath(document.getElementById("ang"))] });
    const { buildReport } = await import("../src/scripts/domain/a11y-analysis.js");
    const report = buildReport({ raw, tree: null, id: "a11y-1", analyzedAt: "2026-12-22T10:00:00.000Z", durationMs: 1 });
    const serialized = JSON.stringify(report);
    const leaks = [...serialized.matchAll(/.{0,120}CANARIO[\w-]*/g)].map((match) => match[0]);
    expect(leaks).toEqual([]);
  });
});

describe("caminhos dos controles do FakeData na página", () => {
  it("devolve os caminhos dos contêineres marcados com data-fakedata-control", async () => {
    setupPage(PAGE, { withAxe: false });
    const { audit, selectorEngine } = await loadModules();
    const axe = { version: "x", run: async () => ({ violations: [], incomplete: [], passes: [], inapplicable: [] }) };
    const raw = await audit.runPageAudit({ axe, selectorEngine });
    const own = document.querySelector("[data-fakedata-control]");
    expect(raw.ownControlPaths).toEqual([audit.elementPath(own)]);
  });
});

// ---------- fonte única dos valores e limpeza do relatório inteiro ----------
// Cada caso da 3ª auditoria (B1 e B2) tem um campo nesta página, preenchido "ao vivo".
const CASES_PAGE = `<!doctype html><html lang="pt-BR"><head><title>Casos</title></head><body><main>
  <h1>Casos</h1>
  <label for="num">Número</label><input id="num" type="number">
  <label for="dec">Decimal</label><input id="dec" type="number" step="any">
  <label for="oito">Oito</label><input id="oito" type="number">
  <label for="alto">Alto</label><input id="alto" type="number">
  <label for="multi">Vários</label><select id="multi" multiple><option value="v-azul">Azul-Canario</option><option value="v-verde">Verde</option></select>
  <label for="lista">Lista</label><select id="lista" size="3"><option value="op-lista">Opcao-Lista-Canario</option><option>Outra</option></select>
  <div id="rotulo-oculto">Cidade <input id="oculto-none" style="display:none"><textarea id="oculto-hidden" hidden></textarea><select id="oculto-aria" aria-hidden="true"><option>Sel-Oculto-Canario</option></select></div>
  <button id="usa-oculto" aria-labelledby="rotulo-oculto"></button>
  <button id="com-area">Enviar <textarea id="area-no-botao"></textarea></button>
  <meter id="medidor" min="0" max="100" value="73" aria-valuetext="Medidor-Canario"></meter>
  <div id="deslizante" role="slider" tabindex="0" aria-valuenow="42" aria-valuetext="Slider-Canario" aria-label="Volume"></div>
  <input id="vizinho-campo" aria-label="Vizinho">
  <div id="vizinho-click" onclick="void 0" title="Vizinho-Canario" data-eco="Vizinho-Canario">Abrir</div>
  <input id="grande-campo" aria-label="Grande">
  <div id="grande" onclick="void 0" data-eco="Grande-Canario">${"<span>item</span>".repeat(60)}</div>
  <input aria-label="Seletor-Canario" placeholder="Busque aqui">
  <input id="fim" aria-label="Curto"><p id="frase">O fim do formulário</p>
  <a id="js" href="javascript:alert('Canario-JS')" onmouseover="steal('Canario-ON')">Link</a>
  <div id="sombra-host"></div>
  <div data-fakedata-control><input id="nosso-campo"></div>
</main></body></html>`;

const CANARIES = /canario/i;
const NUMBER_LEAKS = ["12345678909", "12345678848", "1234.56", "1234,56", "12345678", "1e21", "1e+21"];

function fillCases() {
  const set = (id, value) => { document.getElementById(id).value = value; };
  set("num", "12345678909");
  set("dec", "1234.56");
  set("oito", "12345678");
  set("alto", "1e21");
  document.querySelector("#multi option[value='v-azul']").selected = true;
  document.querySelector("#lista option[value='op-lista']").selected = true;
  set("oculto-none", "None-Canario");
  set("oculto-hidden", "Hidden-Canario");
  set("area-no-botao", "Area-Botao-Canario");
  set("vizinho-campo", "Vizinho-Canario");
  set("grande-campo", "Grande-Canario");
  document.querySelector("[aria-label='Seletor-Canario']").value = "Seletor-Canario";
  set("fim", "fi");
  set("nosso-campo", "Nosso-Canario");
  const shadow = document.getElementById("sombra-host").attachShadow({ mode: "open" });
  shadow.innerHTML = "<input id='na-sombra'>";
  shadow.getElementById("na-sombra").value = "Sombra-Canario";
}

describe("fonte única: a página lê o valor de todos os campos", () => {
  async function collect() {
    setupPage(CASES_PAGE, { withAxe: false });
    fillCases();
    const { audit } = await loadModules();
    return audit.collectFieldSecrets();
  }

  it("número inteiro, decimal, 8 dígitos e faixa alta, em todas as formas (B1)", async () => {
    const secrets = await collect();
    expect(secrets).toEqual(expect.arrayContaining(NUMBER_LEAKS));
  });

  it("select múltiplo e com size: texto e valor das opções escolhidas (B1)", async () => {
    const secrets = await collect();
    expect(secrets).toEqual(expect.arrayContaining(["Azul-Canario", "v-azul", "Opcao-Lista-Canario", "op-lista"]));
    expect(secrets).not.toContain("Verde");
  });

  it("campos com display:none, hidden e aria-hidden também entram (B1)", async () => {
    const secrets = await collect();
    expect(secrets).toEqual(expect.arrayContaining(["None-Canario", "Hidden-Canario", "Sel-Oculto-Canario"]));
  });

  it("meter e role=slider: aria-valuetext e aria-valuenow (B1)", async () => {
    const secrets = await collect();
    expect(secrets).toEqual(expect.arrayContaining(["Medidor-Canario", "Slider-Canario", "42", "73"]));
  });

  it("shadow DOM aberto entra; campos do próprio FakeData não", async () => {
    const secrets = await collect();
    expect(secrets).toContain("Sombra-Canario");
    expect(secrets).not.toContain("Nosso-Canario");
  });
});

describe("seletor que espelha um valor é recalculado sem o atributo (B2)", () => {
  it("input[aria-label=valor] vira outro seletor único, que ainda acha o campo", async () => {
    const win = setupPage(CASES_PAGE);
    fillCases();
    const { audit, selectorEngine } = await loadModules();
    const field = document.querySelector("[aria-label='Seletor-Canario']");
    const path = audit.elementPath(field);
    const raw = await audit.runPageAudit({ axe: win.axe, selectorEngine, readerPaths: [path] });
    const selector = raw.selectorsByPath[path];
    expect(selector).not.toMatch(CANARIES);
    expect(document.querySelectorAll(selector)).toHaveLength(1);
    expect(document.querySelector(selector)).toBe(field);
    const tab = raw.tabOrder.find((item) => item.path === path);
    expect(tab.selector).toBe(selector);
    const allSelectors = [...raw.tabOrder.map((item) => item.selector), ...Object.values(raw.selectorsByPath),
      ...raw.results.flatMap((result) => result.nodes.map((node) => node.selector))];
    allSelectors.forEach((item) => expect(item || "").not.toMatch(CANARIES));
  });
});

describe("nome acessível refeito sem o conteúdo do campo", () => {
  it("aria-labelledby que aponta para campos escondidos: só o texto, sem os valores (B1)", async () => {
    const win = setupPage(CASES_PAGE);
    fillCases();
    const { audit, selectorEngine } = await loadModules();
    const paths = ["usa-oculto", "com-area", "deslizante"].map((id) => audit.elementPath(document.getElementById(id)));
    const raw = await audit.runPageAudit({ axe: win.axe, selectorEngine, readerPaths: paths });
    expect(raw.namesByPath[paths[0]]).toBe("Cidade");
    expect(raw.namesByPath[paths[1]]).toBe("Enviar");
    // Nome que vem de aria-label não depende de campo: fica com a árvore do Chrome.
    expect(raw.namesByPath[paths[2]]).toBeUndefined();
  });

  it("rótulo curto de cada nó não leva o texto dos campos de dentro (B2)", async () => {
    setupPage(CASES_PAGE, { withAxe: false });
    fillCases();
    const { audit, selectorEngine } = await loadModules();
    const own = audit.ownChecks(selectorEngine);
    const labels = own.flatMap((result) => result.nodes.map((node) => node.label));
    labels.forEach((label) => expect(label).not.toMatch(/Area-Botao/));
  });
});

describe("trechos sem on* e com javascript: reduzido", () => {
  it("tira atributos de evento e corta o código de links javascript:", async () => {
    setupPage(CASES_PAGE, { withAxe: false });
    const { audit } = await loadModules();
    const html = audit.sanitizedHtml(document.getElementById("js"));
    expect(html).not.toMatch(/onmouseover|Canario/);
    expect(html).toContain('href="javascript:…"');
    expect(audit.sanitizedHtml(document.getElementById("vizinho-click"))).not.toContain("onclick");
  });
});

// Árvore de acessibilidade no formato do chrome.debugger, montada a partir do documento do
// teste: os nomes trazem os valores como o Chrome traria (inclusive o float32 do número).
function treeFromDocument(names) {
  const ids = new Map();
  let next = 1;
  const toNode = (element) => {
    const id = next++;
    ids.set(element, id);
    return { nodeType: 1, backendNodeId: id, children: [...element.children].map(toNode) };
  };
  const domRoot = { nodeType: 9, children: [toNode(document.documentElement)] };
  const axNodes = [{ nodeId: "root", role: { value: "RootWebArea" }, childIds: names.map((_item, index) => `n${index}`), backendDOMNodeId: 0 }];
  names.forEach(([selector, role, name], index) => {
    const element = document.querySelector(selector);
    axNodes.push({ nodeId: `n${index}`, role: { value: role }, name: { value: name }, childIds: [], backendDOMNodeId: element ? ids.get(element) : undefined });
  });
  axNodes.push({ nodeId: "t", role: { value: "StaticText" }, name: { value: "Você digitou 12345678848 e fi" }, childIds: [] });
  axNodes.push({ nodeId: "t2", role: { value: "StaticText" }, name: { value: "O fim do formulário" }, childIds: [] });
  axNodes[0].childIds.push("t", "t2");
  return { axNodes, domRoot };
}

describe("relatório inteiro limpo: tela, exportações e resumo (B1 e B2)", () => {
  const NAMES = [
    ["#num", "spinbutton", "Número 12345678848"],
    ["#usa-oculto", "button", "Cidade None-Canario Hidden-Canario Sel-Oculto-Canario"],
    ["#com-area", "button", "Enviar Area-Botao-Canario"],
    ["#medidor", "meter", "Medidor-Canario"],
    ["#deslizante", "slider", "Volume Slider-Canario"],
    ["#multi", "listbox", "Vários Azul-Canario"],
    ["[aria-label='Seletor-Canario']", "textbox", "Seletor-Canario"],
    ["#fim", "textbox", "Curto fi"],
    ["main", "main", "Principal 1.23457e+10"]
  ];

  async function reportFor(withReader) {
    const win = setupPage(CASES_PAGE);
    fillCases();
    const { audit, selectorEngine } = await loadModules();
    const { buildReport, readerPathsFromTree } = await import("../src/scripts/domain/a11y-analysis.js");
    const tree = withReader ? treeFromDocument(NAMES) : null;
    const raw = await audit.runPageAudit({ axe: win.axe, selectorEngine, readerPaths: tree ? readerPathsFromTree(tree) : [] });
    const report = buildReport({ raw, tree, id: "a11y-1", analyzedAt: "2026-12-22T10:00:00.000Z", durationMs: 1 });
    return { raw, report };
  }

  for (const withReader of [true, false]) {
    it(`${withReader ? "com" : "sem"} o leitor: nenhuma forma dos valores sobra`, async () => {
      const { raw, report } = await reportFor(withReader);
      const exports = await import("../src/scripts/domain/a11y-report.js");
      const view = { levelId: "wcag22aaa", severities: ["critical", "serious", "moderate", "minor", "review"], showBestPractices: true };
      const outputs = {
        report: JSON.stringify(report),
        markdown: exports.reportToMarkdown(report, view),
        csv: exports.reportToCsv(report, view),
        json: exports.reportToJson(report, view),
        html: exports.reportToHtml(report, view),
        summary: exports.reportSummaryMarkdown(report, view)
      };
      Object.entries(outputs).forEach(([name, text]) => {
        expect(text, name).not.toMatch(CANARIES);
        NUMBER_LEAKS.forEach((leak) => expect(text, `${name}: ${leak}`).not.toContain(leak));
        expect(text, name).not.toContain("1.23457e+10");
        expect(text, name).not.toMatch(/javascript:alert|onmouseover/);
      });
      // A lista de valores não fica no relatório.
      expect(report).not.toHaveProperty("secrets");
      expect(raw.secrets.length).toBeGreaterThan(0);
      if (withReader) {
        const names = report.reader.reading.map((row) => row.name);
        expect(names).toEqual(expect.arrayContaining(["Cidade", "Enviar", "Curto ***", "Você digitou *** e ***"]));
        // "fi" (até 3 caracteres) só como palavra: "fim" na página continua.
        expect(names).toContain("O fim do formulário");
        // Campo cujo nome era o próprio valor (aria-label espelhado): só ***.
        expect(names).toContain("***");
      }
    });
  }
});
