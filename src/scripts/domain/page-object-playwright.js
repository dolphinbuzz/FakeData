// Adaptador Playwright (TypeScript) da exportação como Page Object (domain/page-object-export.js).
// Recebe o modelo já com identificadores seguros e devolve o texto do arquivo .ts.
// Todo dado da página entra como literal por stringLiteral() ou em comentário por
// sanitizeComment(): nunca dentro de template literal (ADR 020).
import { sanitizeComment, stringLiteral } from "./code-literals.js";

// Playwright aceita XPath no mesmo page.locator(), com o prefixo "xpath=".
function locatorExpression(field) {
  return `page.locator(${stringLiteral(field.isXPath ? `xpath=${field.selector}` : field.selector)})`;
}

function comment(text, indent = "") {
  const clean = sanitizeComment(text);
  return clean ? `${indent}// ${clean}` : "";
}

function fieldComments(field, indent) {
  const lines = [comment(field.label, indent)];
  if (field.fragile) {
    const rule = field.rule ? ` (regra: ${field.rule})` : "";
    const suggestion = field.suggestion ? ` Sugestão: ${field.suggestion}` : "";
    lines.push(comment(`Aviso: seletor frágil${rule}.${suggestion}`, indent));
  }
  return lines.filter(Boolean);
}

// Uma linha do preencher(dados) por campo, com a API certa do Playwright para o elemento.
function fillStatement(field) {
  const id = field.identifier;
  switch (field.action) {
    case "select":
      return `    if (dados.${id} !== undefined) await this.${id}.selectOption(String(dados.${id}));`;
    case "check":
      return `    if (dados.${id} !== undefined) await this.${id}.setChecked(Boolean(dados.${id}));`;
    case "choose":
      // Botão de opção só pode ser marcado (desmarcar um radio lança erro no Playwright).
      return `    if (dados.${id}) await this.${id}.check();`;
    case "upload":
      return `    // ${id}: upload fica fora do fixture; use await this.${id}.setInputFiles(caminho).`;
    case "click":
      return "";
    default:
      return `    if (dados.${id} !== undefined) await this.${id}.fill(String(dados.${id}));`;
  }
}

export const playwrightTsAdapter = Object.freeze({
  id: "playwright-ts",
  label: "Playwright (TypeScript)",
  qaName: "playwright",
  directory: "pages",
  fileExtension: ".ts",
  // Membros da classe: um campo com esse nome ganharia "_" no fim.
  reserved: ["page", "url", "goto", "preencher"],

  renderPage(model, header) {
    const { className, dataTypeName } = model;
    const dataFields = model.fields.filter((field) => field.valueType);
    const lines = [
      comment(`Page Object gerado pelo FakeData a partir do mapeamento "${model.mapping}".`),
      comment(`formato: ${header.format} | formatVersion: ${header.formatVersion} | framework: ${header.framework}`),
      comment(`extensionVersion: ${header.extensionVersion || "desconhecida"}`),
      comment(`exportadoEm: ${header.exportedAt}`),
      comment(`pagina: ${model.pageUrl || model.path}`),
      "// Exporte de novo depois de mudar o mapeamento: edições feitas à mão se perdem.",
      "//",
      "// Uso (com resolveJsonModule no tsconfig):",
      '//   import fixture from "../fixture.json";',
      `//   const tela = new ${className}(page);`,
      "//   await tela.goto();",
      `//   await tela.preencher(fixture.pages.${className});`,
      'import type { Locator, Page } from "@playwright/test";',
      "",
      `export interface ${dataTypeName} {`,
      ...dataFields.flatMap((field) => [
        ...fieldComments({ label: field.label }, "  "),
        `  ${field.identifier}?: ${field.valueType};`
      ]),
      "}",
      "",
      `export class ${className} {`,
      `  static readonly url = ${stringLiteral(model.pageUrl)};`,
      "  readonly page: Page;",
      ...model.fields.flatMap((field) => [...fieldComments(field, "  "), `  readonly ${field.identifier}: Locator;`]),
      "",
      "  constructor(page: Page) {",
      "    this.page = page;",
      ...model.fields.map((field) => `    this.${field.identifier} = ${locatorExpression(field)};`),
      "  }",
      "",
      "  async goto(): Promise<void> {",
      `    await this.page.goto(${className}.url);`,
      "  }",
      "",
      `  async preencher(dados: ${dataTypeName}): Promise<void> {`,
      // Sem campo de dados, "void dados" evita aviso de parâmetro sem uso no lint do usuário.
      ...(dataFields.length ? [] : ["    void dados;"]),
      ...model.fields.map(fillStatement).filter(Boolean),
      "  }",
      "}",
      ""
    ];
    return lines.join("\n");
  }
});
