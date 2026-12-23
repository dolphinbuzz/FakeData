// Adaptador Cypress (TypeScript) da exportação como Page Object (domain/page-object-export.js).
// Uma classe por mapeamento com um getter por elemento (cy.get) e preencher(dados). Dados da
// página entram só por stringLiteral() ou sanitizeComment() (ADR 020).
//
// XPath: o Cypress não tem suporte nativo (cy.xpath depende de plugin). O arquivo traz um
// helper com document.evaluate dentro de .should(), que o Cypress repete até o elemento
// aparecer (mesmo retry do cy.get); ele só entra quando o mapeamento tem XPath.
import { sanitizeComment, stringLiteral } from "./code-literals.js";

const CHAINABLE = "Cypress.Chainable<JQuery<HTMLElement>>";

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

function getterBody(field) {
  return field.isXPath ? `return fakedataXPath(${stringLiteral(field.selector)});` : `return cy.get(${stringLiteral(field.selector)});`;
}

// Uma linha do preencher(dados) por campo, com o comando certo do Cypress.
function fillStatement(field) {
  const id = field.identifier;
  switch (field.action) {
    case "select":
      return `    if (dados.${id} !== undefined) this.${id}.select(String(dados.${id}));`;
    case "check":
      return `    if (dados.${id} !== undefined) { if (dados.${id}) this.${id}.check(); else this.${id}.uncheck(); }`;
    case "choose":
      // Botão de opção só pode ser marcado.
      return `    if (dados.${id}) this.${id}.check();`;
    case "upload":
      return `    // ${id}: upload fica fora do fixture; use this.${id}.selectFile(caminho).`;
    case "click":
      return "";
    default:
      return `    if (dados.${id} !== undefined) fakedataType(this.${id}, dados.${id});`;
  }
}

const TYPE_HELPER = [
  "// Limpa e digita o valor como texto literal (chaves como {enter} não viram teclas).",
  "// Valor vazio só limpa: cy.type(\"\") lança erro.",
  `function fakedataType(element: ${CHAINABLE}, value: unknown): void {`,
  "  const text = String(value);",
  "  const cleared = element.clear();",
  "  if (text !== \"\") cleared.type(text, { parseSpecialCharSequences: false });",
  "}"
];

const XPATH_HELPER = [
  "// XPath sem plugin: document.evaluate dentro de .should(), que o Cypress repete até achar",
  "// o elemento (mesmo retry do cy.get), e o elemento vira o assunto da cadeia.",
  `function fakedataXPath(expression: string): ${CHAINABLE} {`,
  "  const find = (doc: Document) =>",
  "    doc.evaluate(expression, doc, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;",
  "  return cy",
  "    .document({ log: false })",
  "    .should((doc) => {",
  "      expect(find(doc), \"XPath \" + expression).to.exist;",
  "    })",
  `    .then((doc) => Cypress.$(find(doc) as HTMLElement)) as unknown as ${CHAINABLE};`,
  "}"
];

export const cypressTsAdapter = Object.freeze({
  id: "cypress-ts",
  label: "Cypress (TypeScript)",
  qaName: "cypress",
  directory: "cypress/support/pages",
  fixturePath: "cypress/fixtures/fixture.json",
  fileExtension: ".ts",
  // Membros da classe: um campo com esse nome ganharia "_" no fim.
  reserved: ["url", "visit", "preencher"],
  classReserved: ["Cypress", "JQuery", "HTMLElement", "Document"],

  renderPage(model, header) {
    const { className, dataTypeName } = model;
    const dataFields = model.fields.filter((field) => field.valueType);
    const usesType = model.fields.some((field) => field.action === "fill");
    const usesXPath = model.fields.some((field) => field.isXPath);
    const lines = [
      comment(`Page Object gerado pelo FakeData a partir do mapeamento "${model.mapping}".`),
      comment(`formato: ${header.format} | formatVersion: ${header.formatVersion} | framework: ${header.framework}`),
      comment(`extensionVersion: ${header.extensionVersion || "desconhecida"}`),
      comment(`exportadoEm: ${header.exportedAt}`),
      comment(`pagina: ${model.pageUrl || model.path}`),
      "// Exporte de novo depois de mudar o mapeamento: edições feitas à mão se perdem.",
      "//",
      "// Uso (fixture em cypress/fixtures/fixture.json):",
      `//   const tela = new ${className}();`,
      "//   tela.visit();",
      `//   cy.fixture("fixture").then((fixture) => tela.preencher(fixture.pages.${className}));`,
      '/// <reference types="cypress" />',
      "",
      `export interface ${dataTypeName} {`,
      ...dataFields.flatMap((field) => [
        ...fieldComments({ label: field.label }, "  "),
        `  ${field.identifier}?: ${field.valueType};`
      ]),
      "}",
      "",
      ...(usesType ? [...TYPE_HELPER, ""] : []),
      ...(usesXPath ? [...XPATH_HELPER, ""] : []),
      `export class ${className} {`,
      `  static readonly url = ${stringLiteral(model.pageUrl)};`,
      "",
      "  visit(): void {",
      `    cy.visit(${className}.url);`,
      "  }",
      ...model.fields.flatMap((field) => [
        "",
        ...fieldComments(field, "  "),
        `  get ${field.identifier}(): ${CHAINABLE} {`,
        `    ${getterBody(field)}`,
        "  }"
      ]),
      "",
      `  preencher(dados: ${dataTypeName}): void {`,
      ...(dataFields.length ? [] : ["    void dados;"]),
      ...model.fields.map(fillStatement).filter(Boolean),
      "  }",
      "}",
      ""
    ];
    return lines.join("\n");
  }
});
