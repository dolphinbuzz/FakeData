// Adaptadores Cypress (TypeScript) e Selenium (Java) da exportação como Page Object.
import { afterEach, describe, expect, it } from "vitest";
import {
  availableExportFormats,
  buildPageObjectExport,
  FRAMEWORK_ORDER,
  MASKED_VALUE,
  renderPageObject
} from "../src/scripts/domain/page-object-export.js";
import { compileTypeScript, importGenerated, tokenTypes } from "./helpers/generated-code.js";
import { scanJava } from "./helpers/java-source.js";

const EXPORTED_AT = new Date(2026, 11, 22, 9, 0, 0);
const OPTIONS = { extensionVersion: "1.0.1", exportedAt: EXPORTED_AT };

const cadastro = {
  id: "cadastro",
  name: "Cadastro de cliente",
  pageUrl: "https://app.test/cadastro.html",
  fields: [
    { key: "1", selector: "#nome", label: "Nome completo", dataType: "name", tagName: "input", inputType: "text", locatorName: "cadastro-nome-text", selectorStatus: "stable" },
    { key: "2", selector: "#uf", label: "Estado", dataType: "state", tagName: "select", inputType: "select-one", locatorName: "cadastro-uf-select", selectorStatus: "stable" },
    { key: "3", selector: "#aceito", label: "Aceito os termos", dataType: "checkbox", tagName: "input", inputType: "checkbox", locatorName: "cadastro-aceito-checkbox", selectorStatus: "stable" },
    { key: "4", selector: "#pf", label: "Pessoa física", dataType: "radio", tagName: "input", inputType: "radio", locatorName: "cadastro-pf-radio", selectorStatus: "stable" },
    { key: "5", selector: "#senha", label: "Senha", dataType: "password", tagName: "input", inputType: "password", locatorName: "cadastro-senha-password", selectorStatus: "stable", fixed: true, fixedValue: "SenhaReal@123" },
    { key: "6", selector: "//input[@name='cartao']", label: "Número do cartão", dataType: "creditCard", tagName: "input", inputType: "text", locatorName: "cadastro-cartao-text", selectorStatus: "fragile", selectorRule: "xpath", selectorSuggestion: "Peça um data-testid" },
    { key: "7", selector: "#foto", label: "Foto", dataType: "file", tagName: "input", inputType: "file", locatorName: "cadastro-foto-file", selectorStatus: "stable" },
    { key: "8", selector: "#enviar", label: "Enviar", dataType: "button", kind: "button", tagName: "button", locatorName: "cadastro-enviar-button", selectorStatus: "stable" }
  ]
};

// Conteúdo da página é hostil: crase, aspas, "${", "*/", U+2028, quebras de linha e, para o
// Java, os escapes \u000a e \u002a\u002f, que o javac traduz antes de analisar o fonte.
const HOSTILE_SELECTOR = "input[name=\"a`${globalThis.__pwned = 1}`\\u0022\"]/* */ */\n//x'\u2028\\u000a";
const hostile = {
  id: "hostil",
  name: "Hostil */ \n globalThis.__pwned = 1; //",
  pageUrl: "https://app.test/x?\"`${globalThis.__pwned=1}`*/\\u0022);System.exit(1);//\n",
  fields: [
    { key: "h1", selector: HOSTILE_SELECTOR, label: "Nome \\u000a System.exit(1); \\u002a\\u002f */\u2028`${x}`", dataType: "name", tagName: "input", inputType: "text", locatorName: "h1", selectorStatus: "fragile", selectorRule: "*/ \\u000a globalThis.__pwned=1 /*", selectorSuggestion: "\n\\u002a\\u002f System.exit(1);" },
    { key: "h2", selector: "//input[@id=\"a'b\"]", label: "class", dataType: "name", tagName: "input", inputType: "text", locatorName: "h2", selectorStatus: "stable" },
    { key: "h3", selector: "#c", label: "wait", dataType: "name", tagName: "input", inputType: "text", locatorName: "h3", selectorStatus: "stable" },
    { key: "h4", selector: "#d", label: "get class", dataType: "name", tagName: "input", inputType: "text", locatorName: "h4", selectorStatus: "stable" }
  ]
};

let savedExpect;

afterEach(() => {
  globalThis.expect = savedExpect;
  delete globalThis.__pwned;
  delete globalThis.cy;
  delete globalThis.Cypress;
});

describe("formatos no menu", () => {
  it("Playwright, Cypress e Selenium, nessa ordem; Robot Framework ainda fora", () => {
    expect(FRAMEWORK_ORDER).toEqual(["playwright-ts", "cypress-ts", "selenium-java", "robot-framework"]);
    expect(availableExportFormats().map(({ id, qaName }) => `${id}:${qaName}`)).toEqual([
      "json:json", "playwright-ts:playwright", "cypress-ts:cypress", "selenium-java:selenium"
    ]);
  });
});

// cy falso: registra cada comando e devolve encadeáveis, como o Cypress.
function installFakeCypress() {
  const calls = [];
  const fakeDocument = {
    evaluate: (expression) => ({ singleNodeValue: { expression } })
  };
  const chain = (target) => ({
    target,
    clear() { calls.push(["clear", target]); return chain(target); },
    type(text, options) { calls.push(["type", target, text, options]); return chain(target); },
    select(value) { calls.push(["select", target, value]); return chain(target); },
    check() { calls.push(["check", target]); return chain(target); },
    uncheck() { calls.push(["uncheck", target]); return chain(target); }
  });
  globalThis.Cypress = { $: (node) => ({ xpath: node.expression }) };
  // expect do Cypress (chai), usado pelo helper de XPath dentro do should.
  savedExpect = globalThis.expect;
  globalThis.expect = (value, message) => ({ to: { get exist() { if (!value) throw new Error(message); return true; } } });
  globalThis.cy = {
    get: (selector) => chain(selector),
    visit: (url) => { calls.push(["visit", url]); },
    document: () => ({
      should(callback) { callback(fakeDocument); return this; },
      then(callback) { return chain(`xpath=${callback(fakeDocument).xpath}`); }
    })
  };
  return calls;
}

describe("Cypress TS", () => {
  it("gera TypeScript válido com getters, preencher e o cabeçalho do formato", async () => {
    const source = renderPageObject("cypress-ts", cadastro, OPTIONS);
    await compileTypeScript(source);
    expect(source).toContain("// formato: fakedata-page-object | formatVersion: 1 | framework: cypress-ts");
    expect(source).toContain("// extensionVersion: 1.0.1");
    expect(source).toContain('/// <reference types="cypress" />');
    expect(source).toContain("export class CadastroDeClientePage {");
    expect(source).toContain('  get nomeCompleto(): Cypress.Chainable<JQuery<HTMLElement>> {\n    return cy.get("#nome");');
    expect(source).toContain("  preencher(dados: CadastroDeClientePageDados): void {");
    expect(source).toContain('cy.fixture("fixture")');
    expect(source).toMatch(/\/\/ Aviso: seletor frágil \(regra: xpath\)\. Sugestão: Peça um data-testid\n\s+get numeroDoCartao\(\)/);
  });

  it("preencher usa type com clear e sem sequências especiais, select, check/uncheck e radio", async () => {
    const calls = installFakeCypress();
    const module = await importGenerated(await compileTypeScript(renderPageObject("cypress-ts", cadastro, OPTIONS)));
    const page = new module.CadastroDeClientePage();
    page.visit();
    page.preencher({ nomeCompleto: "Ana {enter}", estado: "PR - Paraná", aceitoOsTermos: false, pessoaFisica: true, senha: "", numeroDoCartao: "4111" });
    expect(calls).toEqual([
      ["visit", "https://app.test/cadastro.html"],
      ["clear", "#nome"],
      ["type", "#nome", "Ana {enter}", { parseSpecialCharSequences: false }],
      ["select", "#uf", "PR - Paraná"],
      ["uncheck", "#aceito"],
      ["check", "#pf"],
      // Valor vazio só limpa: cy.type("") lançaria erro.
      ["clear", "#senha"],
      ["clear", "xpath=//input[@name='cartao']"],
      ["type", "xpath=//input[@name='cartao']", "4111", { parseSpecialCharSequences: false }]
    ]);
  });

  it("XPath sai num helper sem plugin (document.evaluate dentro de should, com retry)", () => {
    const source = renderPageObject("cypress-ts", cadastro, OPTIONS);
    expect(source).toContain("function fakedataXPath(expression: string): Cypress.Chainable<JQuery<HTMLElement>> {");
    expect(source).toContain("XPathResult.FIRST_ORDERED_NODE_TYPE");
    expect(source).toContain(`return fakedataXPath(${JSON.stringify("//input[@name='cartao']")});`);
    // Sem XPath no mapeamento, o helper não entra.
    const css = renderPageObject("cypress-ts", { ...cadastro, fields: cadastro.fields.slice(0, 1) }, OPTIONS);
    expect(css).not.toContain("fakedataXPath");
  });

  it("seletor hostil gera arquivo válido e inerte", async () => {
    const calls = installFakeCypress();
    const source = renderPageObject("cypress-ts", hostile, OPTIONS);
    const js = await compileTypeScript(source);
    expect(tokenTypes(js).has("Template")).toBe(false);
    source.split("\n").filter((line) => line.trim().startsWith("//")).forEach((line) => expect(line).not.toContain("*/"));
    const module = await importGenerated(js);
    expect(globalThis.__pwned).toBeUndefined();
    const page = new module[Object.keys(module)[0]]();
    page.visit();
    page.preencher(Object.fromEntries(["nomeU000aSystemExit1U002aU002fX", "class_", "wait", "getClass"].map((key) => [key, "v"])));
    expect(globalThis.__pwned).toBeUndefined();
    expect(calls[0]).toEqual(["visit", hostile.pageUrl]);
    expect(calls).toContainEqual(["type", HOSTILE_SELECTOR.trim(), "v", { parseSpecialCharSequences: false }]);
    expect(calls).toContainEqual(["type", "xpath=//input[@id=\"a'b\"]", "v", { parseSpecialCharSequences: false }]);
  });

  it("ZIP com a estrutura do Cypress e o mesmo fixture", () => {
    const exported = buildPageObjectExport({ format: "cypress-ts", baseUrl: "https://app.test", profiles: [cadastro], exportedAt: EXPORTED_AT, extensionVersion: "1.0.1", seed: "qa-2026" });
    expect(exported.fileName).toBe("fakedata-cypress-app.test-2026-12-22.zip");
    expect(exported.files.map((file) => file.path)).toEqual(["cypress/support/pages/CadastroDeClientePage.ts", "cypress/fixtures/fixture.json"]);
    const playwright = buildPageObjectExport({ format: "playwright-ts", baseUrl: "https://app.test", profiles: [cadastro], exportedAt: EXPORTED_AT, extensionVersion: "1.0.1", seed: "qa-2026" });
    expect(exported.files[1].content).toBe(playwright.files[1].content);
    expect(JSON.parse(exported.files[1].content).pages.CadastroDeClientePage.senha).toBe(MASKED_VALUE);
  });
});

describe("Selenium Java", () => {
  it("classe pública com By, WebDriver no construtor e preencher(Map)", () => {
    const source = renderPageObject("selenium-java", cadastro, OPTIONS);
    expect(source).toContain("// formato: fakedata-page-object | formatVersion: 1 | framework: selenium-java");
    expect(source).toContain("package pages;");
    expect(source).toContain("public class CadastroDeClientePage {");
    expect(source).toContain("  public CadastroDeClientePage(WebDriver driver) {");
    expect(source).toContain('  public final By nomeCompleto = By.cssSelector("#nome");');
    expect(source).toContain("  public final By numeroDoCartao = By.xpath(\"//input[@name='cartao']\");");
    expect(source).toContain("  public void preencher(Map<String, ?> dados) {");
    expect(source).toContain('    if (dados.containsKey("nomeCompleto")) fill(nomeCompleto, dados.get("nomeCompleto"));');
    expect(source).toContain('    if (dados.containsKey("estado")) selectOption(estado, dados.get("estado"));');
    expect(source).toContain('    if (dados.containsKey("aceitoOsTermos")) setChecked(aceitoOsTermos, dados.get("aceitoOsTermos"));');
    expect(source).toContain('    if (dados.containsKey("pessoaFisica")) choose(pessoaFisica, dados.get("pessoaFisica"));');
    expect(source).toContain("import org.openqa.selenium.support.ui.Select;");
    expect(source).toMatch(/\/\/ Aviso: seletor frágil \(regra: xpath\)\. Sugestão: Peça um data-testid\n\s+public final By numeroDoCartao/);
  });

  it("o fonte é lido pelo léxico Java sem erro e as strings voltam ao valor original", () => {
    const { strings } = scanJava(renderPageObject("selenium-java", cadastro, OPTIONS));
    expect(strings).toContain("https://app.test/cadastro.html");
    expect(strings).toContain("//input[@name='cartao']");
  });

  it("sem select no mapeamento, não importa Select", () => {
    const source = renderPageObject("selenium-java", { ...cadastro, fields: cadastro.fields.slice(0, 1) }, OPTIONS);
    expect(source).not.toContain("support.ui.Select");
    expect(source).not.toContain("new Select(");
    expect(source).not.toContain("private void choose");
  });

  it("seletor hostil com \\u000a e \\u002a\\u002f não escapa de comentário nem de string", () => {
    const source = renderPageObject("selenium-java", hostile, OPTIONS);
    // Léxico depois da tradução de \uXXXX: nenhuma string sem fim, nenhum comentário de bloco.
    const { strings, comments, code } = scanJava(source);
    expect(strings).toContain(HOSTILE_SELECTOR.trim());
    expect(strings).toContain(hostile.pageUrl);
    expect(strings).toContain("//input[@id=\"a'b\"]");
    comments.forEach((comment) => {
      expect(comment).not.toContain("*/");
      expect(comment).not.toContain("\\");
    });
    expect(code).not.toContain("System.exit");
    expect(code).not.toContain("__pwned");
    // Fora das strings, só ASCII; identificadores Java seguros.
    expect(code).toContain("public final By class_ =");
    expect(code).toContain("public final By wait_ =");
    expect(code).toContain("public final By getClass_ =");
    expect(source).toMatch(/^\/\/ /);
  });

  it("ZIP com src/test/java/pages, nome do arquivo igual à classe e fixture em resources", () => {
    const exported = buildPageObjectExport({ format: "selenium-java", baseUrl: "https://app.test", profiles: [cadastro, hostile], exportedAt: EXPORTED_AT, extensionVersion: "1.0.1", seed: "qa-2026" });
    expect(exported.fileName).toBe("fakedata-selenium-app.test-2026-12-22.zip");
    expect(exported.files.map((file) => file.path)).toEqual([
      "src/test/java/pages/CadastroDeClientePage.java",
      "src/test/java/pages/HostilGlobalThisPwned1Page.java",
      "src/test/resources/fixture.json"
    ]);
    exported.files.slice(0, 2).forEach((file) => {
      const className = file.path.split("/").pop().replace(".java", "");
      expect(file.content).toContain(`public class ${className} {`);
    });
    // As chaves do fixture são as mesmas do preencher (com a fuga de palavras do Java).
    const fixture = JSON.parse(exported.files[2].content);
    expect(Object.keys(fixture.pages.HostilGlobalThisPwned1Page)).toEqual(["nomeU000aSystemExit1U002aU002fX", "class_", "wait_", "getClass_"]);
  });
});
