import { createHash } from "node:crypto";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { CANARIES, options, sampleGroups } from "./helpers/endpoint-sample.js";
import { applyEndpointEdits } from "../src/scripts/domain/endpoint-edit.js";
import { buildApiDocs, describeEndpoint, exportExamples, fieldRows, typeLabel } from "../src/scripts/domain/endpoint-docs.js";
import { createExamples } from "../src/scripts/domain/endpoint-examples.js";
import { describeValue } from "../src/scripts/domain/endpoint-shape.js";
import { buildBrunoFiles, buildEnvironmentVariables, buildPostmanCollection } from "../src/scripts/domain/endpoint-export.js";
import { buildHtmlDocs, STYLE } from "../src/scripts/domain/endpoint-html.js";
import { endpointMarkdown, markdownParagraphs, markdownText } from "../src/scripts/domain/endpoint-markdown.js";

const HOSTILE = "Texto\n}\n# título\n| a | b |\n[x](javascript:alert(1)) <img src=x onerror=alert(1)>\n```\nhttps://mau.exemplo www.mau.exemplo a@mau.exemplo\n---\ndocs {";
const plain = sampleGroups();
const orderKey = plain.find((group) => group.pathTemplate === "/api/pedidos").key;
const groups = applyEndpointEdits(plain, { [orderKey]: { name: "Criar <b>pedido</b> | novo", description: HOSTILE } });
const docsOf = (input, mode) => buildApiDocs(input, { ...options, credentialMode: mode, environment: buildEnvironmentVariables(input, { ...options, credentialMode: mode }) });

describe("exemplos", () => {
  const { build } = createExamples("s");

  it("seguem o nome e o tipo do campo e são estáveis", () => {
    const shape = describeValue({ id: 1, cpf: "x", email: "x", dataNascimento: "2000-01-01", ativo: false, preco: 1.5, uf: "x", produto: { nome: "x" }, nome: "x", latitude: 1.1, nada: null, vazio: [] });
    const example = build(shape);
    expect(example).toEqual(createExamples("s").build(shape));
    expect(example.email).toMatch(/@exemplo\.com\.br$/);
    expect(example.dataNascimento).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(example.uf).toMatch(/^[A-Z]{2}$/);
    expect(example.produto.nome).toBe("Exemplo A");
    expect(example.nome).toMatch(/ /);
    expect(example).toMatchObject({ ativo: true, nada: null, vazio: [] });
    expect([typeof example.id, typeof example.preco, typeof example.latitude]).toEqual(["number", "number", "number"]);
  });

  it("não mexem na aleatoriedade do resto da extensão", () => {
    const before = Math.random;
    createExamples("s").build(describeValue({ cpf: "x" }));
    expect(Math.random).toBe(before);
  });
});

describe("tabelas de campos", () => {
  it("mostram o caminho, o tipo por extenso e se o campo sempre aparece", () => {
    const shape = describeValue([{ id: 1, itens: [{ sku: "a" }], "a@b.c": 1 }, { id: null }]);
    expect(fieldRows(shape, [{ id: 5, itens: [{ sku: "Z" }], chave: 9 }]).map((row) => [row.path, row.type, row.required, row.example])).toEqual([
      ["[].id", "integer ou null", true, "5"],
      ["[].itens", "array de object", false, ""],
      ["[].itens[].sku", "string", true, "Z"],
      ["[].(chave variável)", "integer", false, "9"]
    ]);
    expect(typeLabel(describeValue("2024-01-01"))).toBe("string (date)");
  });
});

describe("Markdown da documentação", () => {
  it("neutraliza título, tabela, link, HTML, cerca de código e link automático", () => {
    expect(markdownText("| a | b |")).toBe("\\| a \\| b \\|");
    expect(markdownText("# x")).toBe("\\# x");
    expect(markdownText("1. x")).toBe("1\\. x");
    expect(markdownText("[x](javascript:1) <b>&amp;")).toBe("\\[x\\](javascript:1) &lt;b&gt;&amp;amp;");
    expect(markdownText("a\nb\u2028c")).toBe("a b c");
    expect(markdownText("https://x www.x a@x `y`")).toBe("https\\://x www\\.x a\\@x \\`y\\`");
    expect(markdownParagraphs("a\nb\n\n\nc")).toBe("a  \nb\n\nc");
  });

  it("traz descrição, caminho, autenticação, parâmetros, corpo e respostas por status, sem dado capturado", () => {
    const examples = exportExamples(options);
    const order = plain.find((group) => group.pathTemplate === "/api/pedidos/:pedidoId");
    const text = endpointMarkdown(describeEndpoint(order, { examples }));
    expect(text).toContain("**GET** `/api/pedidos/{pedidoId}`");
    expect(text).toContain("Capturada 3 vezes pelo FakeData");
    expect(text).toContain("Bearer em Authorization (header), variável authToken do ambiente; nem toda chamada usou.");
    expect(text).toMatch(/\| pedidoId \| integer \| sim \| \d+ \|/);
    expect(text).toMatch(/\| pagina \| integer \| não \| 1 \|/);
    expect(text).toContain("### 200 Sucesso\n\nObservada em 2 chamadas, de 80 a 120 ms.");
    expect(text).toMatch(/\| itens\\\[\\\]\.sku \| string \| sim \| COD-\d{4} \|/);
    expect(text).toContain("### 404 Não encontrado");
    expect(text).toContain("Exemplo (dados falsos):\n\n```json\n{");
    expect(text).not.toMatch(CANARIES);
  });
});

describe("documentação dentro da collection", () => {
  it("Postman: visão geral, pastas e requisições descritas; o nome da pessoa é o da requisição", () => {
    const collection = buildPostmanCollection(groups, options);
    expect(collection.info.description).toContain("## Como preencher o ambiente");
    expect(collection.info.description).toContain("| authToken | Credencial.");
    expect(collection.info.description).toContain("- **GET** `/api/pedidos/{pedidoId}`");
    expect(collection.info.description).toContain("1 endpoint não teve resposta");
    const host = collection.item.find((folder) => folder.name === "app.exemplo.test");
    expect(host.description).toContain("Endpoints de https\\://app.exemplo.test");
    const orders = host.item.find((folder) => folder.name === "pedidos");
    expect(orders.description).toContain("- **POST** `/api/pedidos`: Criar &lt;b&gt;pedido&lt;/b&gt; \\| novo");
    const create = orders.item.find((entry) => entry.request.method === "POST");
    expect(create.name).toBe("Criar <b>pedido</b> | novo");
    expect(create.request.description).toContain("## Corpo da requisição");
    expect(create.request.description).not.toMatch(CANARIES);
  });

  it("Bruno: docs na collection, nas pastas e nas requisições, sem texto hostil fechar o bloco", () => {
    const files = Object.fromEntries(buildBrunoFiles(groups, options).map((file) => [file.path.replace(`${options.name}/`, ""), file.content]));
    expect(files["collection.bru"]).toMatch(/^docs \{\n[\s\S]*\n\}\n$/);
    expect(files["app.exemplo.test/pedidos/folder.bru"]).toMatch(/^meta \{\n {2}name: pedidos\n\}\n\ndocs \{\n {2}Endpoints de/);
    const create = files["app.exemplo.test/pedidos/POST api pedidos.bru"];
    expect(create).toContain("  name: Criar <b>pedido</b> | novo\n");
    // Só os fechamentos dos próprios blocos começam a linha com "}", um por bloco aberto.
    const lines = create.split("\n");
    expect(lines.filter((line) => line === "}").length).toBe(lines.filter((line) => /^[a-z][\w:-]* \{$/.test(line)).length);
    const docs = create.slice(create.indexOf("\ndocs {"));
    expect(docs).toContain("\n  }  \n");
    expect(docs).not.toMatch(CANARIES);
  });

  it("no modo Remover a documentação diz que as credenciais saíram e não cita nenhuma", () => {
    const text = JSON.stringify(buildPostmanCollection(groups, { ...options, credentialMode: "remove" }));
    expect(text).toContain("As credenciais desta requisição foram retiradas na exportação.");
    expect(text).not.toMatch(/Bearer|X-API-Key|\{\{(token|senha|apiKey)\}\}/);
  });
});

describe("HTML da documentação", () => {
  const html = buildHtmlDocs(docsOf(groups, "mask"));
  const page = new JSDOM(html).window.document;

  it("é autocontido: sem script, sem recurso externo e com CSP que só aceita o próprio estilo", () => {
    const policy = page.querySelector('meta[http-equiv="Content-Security-Policy"]').content;
    const hash = createHash("sha256").update(page.querySelector("style").textContent).digest("base64");
    expect(policy).toBe(`default-src 'none'; style-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'`);
    expect(page.querySelector("style").textContent).toBe(STYLE);
    expect(page.querySelectorAll("script, link, img, iframe, object, embed, form, [style], [src]")).toHaveLength(0);
    expect([...page.querySelectorAll("*")].flatMap((element) => [...element.attributes]).filter(({ name }) => name.startsWith("on"))).toEqual([]);
    expect([...page.querySelectorAll("a")].every((link) => /^#endpoint-\d+$/.test(link.getAttribute("href")))).toBe(true);
  });

  it("mostra o texto da pessoa como texto e liga a lista a cada endpoint", () => {
    const section = [...page.querySelectorAll(".endpoint")].find((item) => item.querySelector("h3").textContent === "Criar <b>pedido</b> | novo");
    expect(section.querySelector(".text").textContent).toBe(HOSTILE);
    const links = [...page.querySelectorAll("nav a")];
    expect(links).toHaveLength(groups.length);
    links.forEach((link) => expect(page.getElementById(link.getAttribute("href").slice(1))).not.toBeNull());
  });

  it("tem idioma, título, hierarquia de títulos e tabelas com cabeçalho e região nomeada", () => {
    expect(page.documentElement.lang).toBe("pt-BR");
    expect(page.querySelectorAll("h1")).toHaveLength(1);
    const levels = [...page.querySelectorAll("h1, h2, h3, h4")].map((heading) => Number(heading.tagName[1]));
    levels.forEach((level, index) => expect(level - (levels[index - 1] ?? 0)).toBeLessThanOrEqual(1));
    page.querySelectorAll("table").forEach((table) => {
      expect(table.querySelectorAll('th[scope="col"]').length).toBeGreaterThan(1);
      expect(table.parentElement.getAttribute("aria-label")).toBeTruthy();
    });
  });

  it("não traz nenhum valor capturado, nos dois modos", () => {
    expect(html).not.toMatch(CANARIES);
    expect(buildHtmlDocs(docsOf(groups, "remove"))).not.toMatch(CANARIES);
  });
});
