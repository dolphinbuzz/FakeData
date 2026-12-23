import { afterEach, describe, expect, it } from "vitest";
import {
  availableExportFormats,
  buildFixture,
  buildPageModels,
  buildPageObjectExport,
  createExportSeed,
  FIXTURE_FORMAT,
  FRAMEWORK_ORDER,
  MASKED_VALUE,
  PAGE_OBJECT_FORMAT,
  PAGE_OBJECT_FORMAT_VERSION,
  renderPageObject
} from "../src/scripts/domain/page-object-export.js";
import { isSeeded, resetRandomSource } from "../src/scripts/domain/random-source.js";
import { createZip } from "../src/scripts/domain/zip.js";
import { readZipArchive } from "./helpers/zip-reader.js";
import { compileTypeScript, createFakePage, importGenerated, tokenTypes } from "./helpers/generated-code.js";

const SITE = "https://app.test";
const EXPORTED_AT = new Date(2026, 11, 21, 10, 30, 0);

const cadastro = {
  id: "cadastro",
  name: "Cadastro de cliente",
  pageUrl: "https://app.test/cadastro.html",
  fields: [
    { key: "1", selector: "#nome", label: "Nome completo", dataType: "name", tagName: "input", inputType: "text", locatorName: "cadastro-nome-text", selectorStatus: "stable" },
    { key: "2", selector: "[data-cy='email']", label: "E-mail", dataType: "email", tagName: "input", inputType: "email", locatorName: "cadastro-email-email", selectorStatus: "stable" },
    { key: "3", selector: "#uf", label: "Estado", dataType: "auto", inferredType: "state", tagName: "select", inputType: "select-one", locatorName: "cadastro-uf-select", selectorStatus: "stable" },
    { key: "4", selector: "#aceito", label: "Aceito os termos", dataType: "checkbox", tagName: "input", inputType: "checkbox", locatorName: "cadastro-aceito-checkbox", selectorStatus: "stable" },
    { key: "5", selector: "#senha", label: "Senha", dataType: "password", tagName: "input", inputType: "password", locatorName: "cadastro-senha-password", selectorStatus: "stable", fixed: true, fixedValue: "SenhaReal@123" },
    { key: "6", selector: "//input[@name='cartao']", label: "Número do cartão", dataType: "creditCard", tagName: "input", inputType: "text", locatorName: "cadastro-cartao-text", selectorStatus: "fragile", selectorRule: "xpath", selectorSuggestion: "Peça um data-testid" },
    { key: "7", selector: "#foto", label: "Foto", dataType: "file", tagName: "input", inputType: "file", locatorName: "cadastro-foto-file", selectorStatus: "stable" },
    { key: "8", selector: "#enviar", label: "Enviar", dataType: "button", kind: "button", tagName: "button", locatorName: "cadastro-enviar-button", selectorStatus: "stable" },
    { key: "9", selector: "#cidade", label: "Cidade", dataType: "city", tagName: "input", inputType: "text", locatorName: "cadastro-cidade-text", selectorStatus: "stable", fixed: true, fixedValue: "Curitiba" },
    // Sem locator: fica fora, como no Copiar JSON.
    { key: "10", selector: "#sem-locator", label: "Sem locator", dataType: "text" }
  ]
};

// Seletores e rótulos vêm da página: não são confiáveis.
const HOSTILE_SELECTOR = "input[name=\"a`${globalThis.__pwned = 1}`\"]/* */ */\n//x'\u2028";
const hostile = {
  id: "hostil",
  name: "Hostil */ \n globalThis.__pwned = 1; //",
  pageUrl: "https://app.test/x?\"`${globalThis.__pwned=1}`*/\n",
  fields: [
    { key: "h1", selector: HOSTILE_SELECTOR, label: "Nome`${globalThis.__pwned=1}` */\nglobalThis.__pwned = 1", dataType: "name", tagName: "input", inputType: "text", locatorName: "h1", selectorStatus: "fragile", selectorRule: "*/ globalThis.__pwned=1 /*", selectorSuggestion: "\n globalThis.__pwned = 1;" },
    { key: "h2", selector: "//input[@id=\"a'b\"]", label: "class", dataType: "name", tagName: "input", inputType: "text", locatorName: "h2", selectorStatus: "stable" },
    { key: "h3", selector: "#c", label: "Nome`${globalThis.__pwned=1}` */\nglobalThis.__pwned = 1", dataType: "name", tagName: "input", inputType: "text", locatorName: "h3", selectorStatus: "stable" }
  ]
};

afterEach(() => {
  delete globalThis.__pwned;
  resetRandomSource();
});

describe("formatos disponíveis", () => {
  it("menu mostra só os formatos prontos (Robot Framework ainda não)", () => {
    expect(availableExportFormats().map((format) => format.id)).toEqual(["json", "playwright-ts", "cypress-ts", "selenium-java"]);
  });

  it("registra a ordem dos frameworks decidida: Playwright, Cypress, Selenium, Robot Framework", () => {
    expect(FRAMEWORK_ORDER).toEqual(["playwright-ts", "cypress-ts", "selenium-java", "robot-framework"]);
  });
});

describe("buildPageModels", () => {
  it("rótulos com acento e repetidos viram identificadores únicos, estáveis e da allowlist", () => {
    const [model] = buildPageModels([cadastro]);
    expect(model.className).toBe("CadastroDeClientePage");
    expect(model.fields.map((field) => field.identifier)).toEqual([
      "nomeCompleto", "eMail", "estado", "aceitoOsTermos", "senha", "numeroDoCartao", "foto", "enviar", "cidade"
    ]);
    const [again] = buildPageModels([cadastro]);
    expect(again.fields.map((field) => field.identifier)).toEqual(model.fields.map((field) => field.identifier));
  });

  it("classe por mapeamento (cada estado do automático), sem repetir nome", () => {
    const models = buildPageModels([
      { ...cadastro, id: "a" },
      { ...cadastro, id: "b" },
      { id: "s1", name: "Automático /lista · estado 1", pageUrl: "https://app.test/lista", fields: [], autoMap: { path: "/lista", state: 1 } },
      { id: "s2", name: "Automático /lista · estado 2", pageUrl: "https://app.test/lista", fields: [], autoMap: { path: "/lista", state: 2 } }
    ]);
    expect(models.map((model) => model.className)).toEqual([
      "CadastroDeClientePage", "CadastroDeClientePage2", "AutomaticoListaEstado1Page", "AutomaticoListaEstado2Page"
    ]);
  });

  it("perfil salvo sem tagName/inputType: deduz o elemento pelo fim do locator", () => {
    // "Salvar" da subaba Campos guardava só seletor, rótulo, tipo e locator (rota-rótulo-tipo do elemento).
    const [model] = buildPageModels([{ id: "s", name: "Salvo", pageUrl: "https://app.test/s", fields: [
      { key: "a", selector: "#uf", label: "Estado", dataType: "state", locatorName: "cadastro-estado-select" },
      { key: "b", selector: "#aceito", label: "Aceito", dataType: "auto", locatorName: "cadastro-aceito-checkbox" },
      { key: "c", selector: "#sexo-f", label: "Feminino", dataType: "auto", locatorName: "cadastro-feminino-radio" },
      { key: "d", selector: "#senha", label: "Senha", dataType: "auto", locatorName: "cadastro-senha-password" },
      { key: "e", selector: "#foto", label: "Foto", dataType: "auto", locatorName: "cadastro-foto-file" },
      { key: "f", selector: "#ok", label: "Enviar", dataType: "auto", locatorName: "cadastro-enviar-submit" },
      { key: "g", selector: "#nome", label: "Nome", dataType: "name", locatorName: "cadastro-nome-text" }
    ] }]);
    expect(model.fields.map((field) => field.action)).toEqual(["select", "check", "choose", "fill", "upload", "click", "fill"]);
    expect(model.fields.find((field) => field.identifier === "senha").sensitive).toBe(true);
  });

  it("deduz a ação de cada campo pelo elemento", () => {
    const [model] = buildPageModels([cadastro]);
    expect(Object.fromEntries(model.fields.map((field) => [field.identifier, field.action]))).toEqual({
      nomeCompleto: "fill", eMail: "fill", estado: "select", aceitoOsTermos: "check", senha: "fill",
      numeroDoCartao: "fill", foto: "upload", enviar: "click", cidade: "fill"
    });
  });
});

describe("buildFixture", () => {
  const models = buildPageModels([cadastro]);

  it("com a mesma seed, o fixture é idêntico entre execuções", () => {
    const first = buildFixture(models, { seed: "qa-2026", extensionVersion: "1.0.1" });
    const second = buildFixture(models, { seed: "qa-2026", extensionVersion: "1.0.1" });
    expect(second).toEqual(first);
    expect(first.pages.CadastroDeClientePage.nomeCompleto).toBeTruthy();
    expect(isSeeded()).toBe(false);
  });

  it("seeds diferentes geram valores diferentes", () => {
    const first = buildFixture(models, { seed: "qa-1" });
    const second = buildFixture(models, { seed: "qa-2" });
    expect(second.pages.CadastroDeClientePage.nomeCompleto).not.toBe(first.pages.CadastroDeClientePage.nomeCompleto);
  });

  it("cabeçalho com formato, versão, seed e a origem da seed", () => {
    const fixture = buildFixture(models, { seed: "qa-2026", seedSource: "generator", extensionVersion: "1.0.1" });
    expect(fixture).toMatchObject({
      format: FIXTURE_FORMAT,
      formatVersion: PAGE_OBJECT_FORMAT_VERSION,
      extensionVersion: "1.0.1",
      seed: "qa-2026",
      seedSource: "generator"
    });
  });

  it("usa o valor fixado e mascara senhas e cartões por padrão", () => {
    const fixture = buildFixture(models, { seed: "qa-2026" });
    const page = fixture.pages.CadastroDeClientePage;
    expect(page.cidade).toBe("Curitiba");
    expect(page.senha).toBe(MASKED_VALUE);
    expect(page.numeroDoCartao).toBe(MASKED_VALUE);
    expect(JSON.stringify(fixture)).not.toContain("SenhaReal@123");
    expect(fixture.masked).toEqual({ CadastroDeClientePage: ["senha", "numeroDoCartao"] });
  });

  it("inclui senhas e cartões só quando pedido", () => {
    const page = buildFixture(models, { seed: "qa-2026", revealSensitive: true }).pages.CadastroDeClientePage;
    expect(page.senha).toBe("SenhaReal@123");
    expect(page.numeroDoCartao).toMatch(/\d/);
  });

  it("caixa de seleção recebe booleano; upload e botão ficam fora", () => {
    const page = buildFixture(models, { seed: "qa-2026" }).pages.CadastroDeClientePage;
    expect(typeof page.aceitoOsTermos).toBe("boolean");
    expect(page).not.toHaveProperty("foto");
    expect(page).not.toHaveProperty("enviar");
  });

  it("campo de data nativo recebe AAAA-MM-DD", () => {
    const [model] = buildPageModels([{ id: "d", name: "Data", pageUrl: "https://app.test/d", fields: [
      { key: "d", selector: "#nasc", label: "Nascimento", dataType: "birthDate", tagName: "input", inputType: "date", locatorName: "d" }
    ] }]);
    const value = buildFixture([model], { seed: "qa-2026" }).pages.DataPage.nascimento;
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("createExportSeed", () => {
  it("gera seed legível com a fonte de bytes informada", () => {
    expect(createExportSeed(() => new Uint8Array([0, 1, 2, 3, 250, 255]))).toBe("fd-00010203faff");
  });

  it("sem fonte informada usa crypto e não repete", () => {
    expect(createExportSeed()).toMatch(/^fd-[0-9a-f]{12}$/);
    expect(createExportSeed()).not.toBe(createExportSeed());
  });
});

describe("Playwright TS", () => {
  it("gera TypeScript válido, com cabeçalho, interface de dados e preencher", async () => {
    const source = renderPageObject("playwright-ts", cadastro, { extensionVersion: "1.0.1", exportedAt: EXPORTED_AT });
    await compileTypeScript(source);
    expect(source).toContain(`// formato: ${PAGE_OBJECT_FORMAT} | formatVersion: ${PAGE_OBJECT_FORMAT_VERSION} | framework: playwright-ts`);
    expect(source).toContain("// extensionVersion: 1.0.1");
    expect(source).toContain('import type { Locator, Page } from "@playwright/test";');
    expect(source).toContain("export interface CadastroDeClientePageDados {");
    expect(source).toContain("export class CadastroDeClientePage {");
    expect(source).toContain("async preencher(dados: CadastroDeClientePageDados): Promise<void> {");
  });

  it("XPath sai com o prefixo xpath= do Playwright e CSS sai direto", () => {
    const source = renderPageObject("playwright-ts", cadastro, { extensionVersion: "1.0.1", exportedAt: EXPORTED_AT });
    expect(source).toContain(`this.numeroDoCartao = page.locator(${JSON.stringify("xpath=//input[@name='cartao']")});`);
    expect(source).toContain('this.nomeCompleto = page.locator("#nome");');
  });

  it("seletor frágil ganha comentário de aviso", () => {
    const source = renderPageObject("playwright-ts", cadastro, { extensionVersion: "1.0.1", exportedAt: EXPORTED_AT });
    expect(source).toMatch(/\/\/ Aviso: seletor frágil \(regra: xpath\)\. Sugestão: Peça um data-testid\n\s+readonly numeroDoCartao: Locator;/);
  });

  it("preencher chama a API certa de cada campo, com os seletores originais", async () => {
    const source = renderPageObject("playwright-ts", cadastro, { extensionVersion: "1.0.1", exportedAt: EXPORTED_AT });
    const module = await importGenerated(await compileTypeScript(source));
    const page = createFakePage();
    const po = new module.CadastroDeClientePage(page);
    await po.goto();
    await po.preencher({ nomeCompleto: "Ana Souza", estado: "PR", aceitoOsTermos: true, senha: "x", numeroDoCartao: "4111", cidade: "Curitiba" });
    const actions = page.calls.filter(([kind]) => kind !== "locator");
    expect(actions).toEqual([
      ["goto", "https://app.test/cadastro.html"],
      ["fill", "#nome", "Ana Souza"],
      ["selectOption", "#uf", "PR"],
      ["setChecked", "#aceito", true],
      ["fill", "#senha", "x"],
      ["fill", "xpath=//input[@name='cartao']", "4111"],
      ["fill", "#cidade", "Curitiba"]
    ]);
    expect(po.enviar.selector).toBe("#enviar");
    expect(po.foto.selector).toBe("#foto");
  });

  it("seletor hostil (crase, aspas, ${ e */) gera arquivo válido e inerte", async () => {
    const source = renderPageObject("playwright-ts", hostile, { extensionVersion: "1.0.1", exportedAt: EXPORTED_AT });
    const js = await compileTypeScript(source);
    // Nenhuma linha de comentário carrega quebra de linha ou fecha bloco.
    source.split("\n").filter((line) => line.trim().startsWith("//")).forEach((line) => expect(line).not.toContain("*/"));
    // Crase e "${" só aparecem em comentário ou dentro de string com aspas duplas.
    expect(tokenTypes(js).has("Template")).toBe(false);
    const module = await importGenerated(js);
    expect(globalThis.__pwned).toBeUndefined();
    const classes = Object.keys(module);
    expect(classes).toEqual(["HostilGlobalThisPwned1Page"]);
    const page = createFakePage();
    const po = new module.HostilGlobalThisPwned1Page(page);
    await po.goto();
    await po.preencher({ nomeGlobalThisPwned1GlobalThisPwned1: "v1", class_: "v2", nomeGlobalThisPwned1GlobalThisPwned12: "v3" });
    expect(globalThis.__pwned).toBeUndefined();
    expect(page.calls.filter(([kind]) => kind !== "locator")).toEqual([
      ["goto", hostile.pageUrl],
      // O seletor salvo é aparado (trim), como no Editar seletores.
      ["fill", HOSTILE_SELECTOR.trim(), "v1"],
      ["fill", "xpath=//input[@id=\"a'b\"]", "v2"],
      ["fill", "#c", "v3"]
    ]);
  });

  it("valor que não é texto é convertido antes do fill", async () => {
    const module = await importGenerated(await compileTypeScript(renderPageObject("playwright-ts", cadastro, { extensionVersion: "", exportedAt: EXPORTED_AT })));
    const page = createFakePage();
    await new module.CadastroDeClientePage(page).preencher({ nomeCompleto: 123 });
    expect(page.calls.filter(([kind]) => kind === "fill")).toEqual([["fill", "#nome", "123"]]);
  });
});

describe("buildPageObjectExport (ZIP)", () => {
  const options = {
    format: "playwright-ts",
    baseUrl: SITE,
    profiles: [cadastro, hostile],
    exportedAt: EXPORTED_AT,
    extensionVersion: "1.0.1",
    seed: "qa-2026",
    seedSource: "generator"
  };

  it("um arquivo por mapeamento em pages/ e um fixture.json", () => {
    const exported = buildPageObjectExport(options);
    expect(exported.fileName).toBe("fakedata-playwright-app.test-2026-12-21.zip");
    expect(exported.pageCount).toBe(2);
    expect(exported.files.map((file) => file.path)).toEqual([
      "pages/CadastroDeClientePage.ts",
      "pages/HostilGlobalThisPwned1Page.ts",
      "fixture.json"
    ]);
    const fixture = JSON.parse(exported.files[2].content);
    expect(Object.keys(fixture.pages)).toEqual(["CadastroDeClientePage", "HostilGlobalThisPwned1Page"]);
    expect(fixture.site).toBe(SITE);
    expect(exported.maskedCount).toBe(2);
  });

  it("o mesmo pedido gera o mesmo ZIP byte a byte (seed)", () => {
    const first = createZip(buildPageObjectExport(options).files, EXPORTED_AT);
    const second = createZip(buildPageObjectExport(options).files, EXPORTED_AT);
    expect(Buffer.from(second).equals(Buffer.from(first))).toBe(true);
  });

  it("os arquivos .ts do ZIP compilam e o fixture preenche o Page Object", async () => {
    const archive = readZipArchive(createZip(buildPageObjectExport(options).files, EXPORTED_AT));
    const fixture = JSON.parse(archive.text("fixture.json"));
    const module = await importGenerated(await compileTypeScript(archive.text("pages/CadastroDeClientePage.ts")));
    const page = createFakePage();
    await new module.CadastroDeClientePage(page).preencher(fixture.pages.CadastroDeClientePage);
    const fills = page.calls.filter(([kind]) => kind === "fill");
    expect(fills.find(([, selector]) => selector === "#nome")[2]).toBe(fixture.pages.CadastroDeClientePage.nomeCompleto);
    expect(fills.find(([, selector]) => selector === "#senha")[2]).toBe(MASKED_VALUE);
  });

  it("formato desconhecido é recusado", () => {
    expect(() => buildPageObjectExport({ ...options, format: "robot-framework" })).toThrow(/não disponível/);
  });
});
