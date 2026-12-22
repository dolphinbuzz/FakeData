// Adaptador Selenium (Java) da exportação como Page Object (domain/page-object-export.js).
// A linguagem fica isolada aqui (id selenium-java): outra linguagem do Selenium é outro
// adaptador. Só depende de selenium-java: By, WebDriver, WebElement e Select.
//
// Dados: preencher(Map<String, ?> dados), com as mesmas chaves de fixture.json > pages > <Classe>.
// Assim o fixture entra com qualquer biblioteca JSON do projeto (Jackson, Gson...), sem
// dependência gerada. Ausente no mapa = campo não mexido.
//
// Segurança: o javac traduz "\uXXXX" antes de analisar o fonte, inclusive em comentários e
// strings. Strings saem por javaStringLiteral() e comentários por javaComment(), que tira a
// barra invertida (ADR 020).
import { JAVA_RESERVED, javaComment, javaStringLiteral } from "./code-literals.js";

function comment(text, indent = "") {
  const clean = javaComment(text);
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

function byExpression(field) {
  return `${field.isXPath ? "By.xpath" : "By.cssSelector"}(${javaStringLiteral(field.selector)})`;
}

const HELPER_FOR_ACTION = { fill: "fill", select: "selectOption", check: "setChecked", choose: "choose" };

function fillStatement(field) {
  const id = field.identifier;
  const key = javaStringLiteral(id);
  if (field.action === "upload") return `    // ${id}: upload fica fora do fixture; use driver.findElement(${id}).sendKeys(caminhoDoArquivo).`;
  const helper = HELPER_FOR_ACTION[field.action];
  return helper ? `    if (dados.containsKey(${key})) ${helper}(${id}, dados.get(${key}));` : "";
}

const HELPERS = {
  fill: [
    "  // Limpa e digita o valor como texto; valor vazio (ou null) só limpa.",
    "  private void fill(By locator, Object value) {",
    "    WebElement element = driver.findElement(locator);",
    "    element.clear();",
    "    String text = value == null ? \"\" : String.valueOf(value);",
    "    if (!text.isEmpty()) element.sendKeys(text);",
    "  }"
  ],
  selectOption: [
    "  // Escolhe pelo texto visível e, se não houver, pelo value da opção.",
    "  private void selectOption(By locator, Object value) {",
    "    Select select = new Select(driver.findElement(locator));",
    "    String text = String.valueOf(value);",
    "    try {",
    "      select.selectByVisibleText(text);",
    "    } catch (NoSuchElementException notByText) {",
    "      select.selectByValue(text);",
    "    }",
    "  }"
  ],
  setChecked: [
    "  // Caixa de seleção: clica só se o estado atual for diferente do pedido.",
    "  private void setChecked(By locator, Object value) {",
    "    WebElement element = driver.findElement(locator);",
    "    if (element.isSelected() != isTrue(value)) element.click();",
    "  }"
  ],
  choose: [
    "  // Botão de opção: só marca (não dá para desmarcar um radio).",
    "  private void choose(By locator, Object value) {",
    "    WebElement element = driver.findElement(locator);",
    "    if (isTrue(value) && !element.isSelected()) element.click();",
    "  }"
  ],
  isTrue: [
    "  private static boolean isTrue(Object value) {",
    "    return value instanceof Boolean ? (Boolean) value : Boolean.parseBoolean(String.valueOf(value));",
    "  }"
  ]
};

export const seleniumJavaAdapter = Object.freeze({
  id: "selenium-java",
  label: "Selenium (Java)",
  qaName: "selenium",
  directory: "src/test/java/pages",
  fixturePath: "src/test/resources/fixture.json",
  fileExtension: ".java",
  // Palavras do Java, métodos herdados de Object e membros da classe gerada.
  reserved: [...JAVA_RESERVED, "driver", "URL", "abrir", "preencher", "fill", "selectOption", "setChecked", "choose", "isTrue"],
  classReserved: ["By", "WebDriver", "WebElement", "Select", "NoSuchElementException", "Map", "Integer", "Pages"],

  renderPage(model, header) {
    const { className } = model;
    const actions = new Set(model.fields.map((field) => field.action));
    const helpers = ["fill", "select", "check", "choose"].filter((action) => actions.has(action)).map((action) => HELPER_FOR_ACTION[action]);
    if (actions.has("check") || actions.has("choose")) helpers.push("isTrue");
    const usesSelect = actions.has("select");
    const usesElement = helpers.some((name) => ["fill", "setChecked", "choose"].includes(name));
    const lines = [
      comment(`Page Object gerado pelo FakeData a partir do mapeamento "${model.mapping}".`),
      comment(`formato: ${header.format} | formatVersion: ${header.formatVersion} | framework: ${header.framework}`),
      comment(`extensionVersion: ${header.extensionVersion || "desconhecida"}`),
      comment(`exportadoEm: ${header.exportedAt}`),
      comment(`pagina: ${model.pageUrl || model.path}`),
      "// Exporte de novo depois de mudar o mapeamento: edições feitas à mão se perdem.",
      "//",
      "// Uso (fixture em src/test/resources/fixture.json, lido com a biblioteca JSON do projeto):",
      `//   ${className} tela = new ${className}(driver);`,
      "//   tela.abrir();",
      `//   tela.preencher(dados); // dados = fixture > pages > ${className}, como Map<String, Object>`,
      "package pages;",
      "",
      "import java.util.Map;",
      "import org.openqa.selenium.By;",
      ...(usesSelect ? ["import org.openqa.selenium.NoSuchElementException;"] : []),
      "import org.openqa.selenium.WebDriver;",
      ...(usesElement ? ["import org.openqa.selenium.WebElement;"] : []),
      ...(usesSelect ? ["import org.openqa.selenium.support.ui.Select;"] : []),
      "",
      `public class ${className} {`,
      `  public static final String URL = ${javaStringLiteral(model.pageUrl)};`,
      "",
      "  private final WebDriver driver;",
      ...model.fields.flatMap((field) => ["", ...fieldComments(field, "  "), `  public final By ${field.identifier} = ${byExpression(field)};`]),
      "",
      `  public ${className}(WebDriver driver) {`,
      "    this.driver = driver;",
      "  }",
      "",
      "  public void abrir() {",
      "    driver.get(URL);",
      "  }",
      "",
      "  public void preencher(Map<String, ?> dados) {",
      ...model.fields.map(fillStatement).filter(Boolean),
      "  }",
      ...helpers.flatMap((name) => ["", ...HELPERS[name]]),
      "}",
      ""
    ];
    return lines.join("\n");
  }
});
