import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import {
  exportFilename,
  formatAnalyzedAt,
  reportToCsv,
  reportToHtml,
  reportToJson,
  reportToMarkdown,
  reportSummaryMarkdown
} from "../src/scripts/domain/a11y-report.js";

const ALL = ["critical", "serious", "moderate", "minor", "review"];
const view = { levelId: "wcag21aa", severities: ALL, showBestPractices: true };

function issue(overrides) {
  return {
    key: "axe-core:button-name:violation", ruleId: "button-name", source: "axe-core", outcome: "violation",
    severity: "critical", kind: "wcag", tags: ["wcag2a", "wcag412"], criteria: ["4.1.2"], conformance: "A",
    title: "Botão sem nome", summary: "O leitor diz só “botão”.", why: "Sem nome.", fix: "Dê um nome ao botão.",
    example: "<button aria-label=\"Fechar\">", nodes: [{ selector: "#fechar", html: "<button id=\"fechar\"></button>", summary: "Sem texto", label: "" }],
    ...overrides
  };
}

function report(overrides = {}) {
  return {
    version: 1,
    id: "a11y-1",
    page: { title: "Crie sua conta", url: "https://homolog.loja.test/cadastro" },
    analyzedAt: new Date(2026, 11, 21, 14, 32).toISOString(),
    durationMs: 1234,
    withReader: true,
    axeVersion: "4.14.1",
    rules: [{ id: "button-name", tags: ["wcag2a", "wcag412"], outcome: "violation" }],
    issues: [
      issue(),
      issue({
        key: "axe-core:region:violation", ruleId: "region", severity: "moderate", kind: "best-practice",
        tags: ["best-practice"], criteria: [], conformance: null, title: "Conteúdo fora das regiões",
        summary: "Fora das regiões.", fix: "Use main.", example: "",
        nodes: [{ selector: "#cookies", html: "<div id=\"cookies\">", summary: "", label: "" }]
      }),
      issue({
        key: "axe-core:color-contrast-enhanced:violation", ruleId: "color-contrast-enhanced", severity: "serious",
        tags: ["wcag2aaa", "wcag146"], criteria: ["1.4.6"], conformance: "AAA", title: "Contraste abaixo do nível AAA",
        nodes: [{ selector: "#fechar", html: "", summary: "", label: "" }]
      })
    ],
    reader: {
      reading: [{ kind: "element", depth: 0, name: "", role: "button", roleLabel: "botão", states: [], path: "1.0", selector: "#fechar", hidden: false, problem: { title: "Botão sem nome", severity: "critical" } }],
      tab: [{ kind: "element", depth: 0, name: "", role: "button", roleLabel: "botão", states: [], path: "1.0", selector: "#fechar", hidden: false, problem: null }]
    },
    ...overrides
  };
}

describe("formatAnalyzedAt e exportFilename", () => {
  it("mostra data e hora locais em pt-BR", () => {
    expect(formatAnalyzedAt(report().analyzedAt)).toBe("21/12/2026 às 14:32");
  });

  it("nome do arquivo leva o domínio e a hora da análise", () => {
    expect(exportFilename(report(), "md")).toBe("acessibilidade-homolog-loja-test-2026-12-21-1432.md");
    expect(exportFilename(report({ page: { title: "", url: "não é url" } }), "csv")).toBe("acessibilidade-pagina-2026-12-21-1432.csv");
  });
});

describe("reportToMarkdown", () => {
  it("traz cabeçalho, contagem e cada problema com critério, regra, seletor e correção", () => {
    const md = reportToMarkdown(report(), view);
    expect(md).toContain("## Acessibilidade: Crie sua conta (https://homolog.loja.test/cadastro)");
    expect(md).toContain("Analisada em 21/12/2026 às 14:32 pelo FakeData (axe-core 4.14.1 e árvore de acessibilidade do Chrome). Regras: WCAG 2.1 AA e boas práticas.");
    expect(md).toContain("**2 problemas em 2 elementos**: 1 crítico, 1 moderado.");
    expect(md).toContain("### Crítico: Botão sem nome (WCAG 4.1.2, regra button-name)");
    expect(md).toContain("- `#fechar`: o leitor diz \"botão\"");
    expect(md).toContain("Como corrigir: Dê um nome ao botão.");
    expect(md).toContain("### Moderado: Conteúdo fora das regiões (Boa prática, regra region)");
  });

  it("respeita o nível escolhido: a regra AAA não entra em 2.1 AA", () => {
    expect(reportToMarkdown(report(), view)).not.toContain("Contraste abaixo do nível AAA");
    expect(reportToMarkdown(report(), { ...view, levelId: "wcag21aaa" })).toContain("Contraste abaixo do nível AAA");
  });

  it("sem boas práticas, diz isso no cabeçalho e não as lista", () => {
    const md = reportToMarkdown(report(), { ...view, showBestPractices: false });
    expect(md).toContain("Regras: WCAG 2.1 AA.");
    expect(md).not.toContain("Conteúdo fora das regiões");
  });

  it("escapa o texto vindo da página: título não vira HTML nem link e crase não quebra o código", () => {
    const md = reportToMarkdown(report({
      page: { title: "<img src=x onerror=alert(1)> [clique](javascript:x)", url: "https://a.test/" },
      issues: [issue({ nodes: [{ selector: "[data-cy=\"a`b\"]", html: "", summary: "", label: "" }] })]
    }), view);
    expect(md).not.toMatch(/(^|[^\\])<img/);
    expect(md).toContain("\\<img");
    expect(md).toContain("\\[clique\\]");
    expect(md).toContain("`` [data-cy=\"a`b\"] ``");
  });

  it("relatório sem problemas diz que nenhuma regra automática falhou", () => {
    expect(reportToMarkdown(report({ issues: [] }), view)).toContain("Nenhum problema nas regras automáticas.");
  });

  it("sem o leitor, não menciona a árvore de acessibilidade", () => {
    const md = reportToMarkdown(report({ withReader: false, reader: null }), view);
    expect(md).toContain("pelo FakeData (axe-core 4.14.1).");
  });
});

describe("reportToCsv", () => {
  it("uma linha por elemento, com BOM, cabeçalho e a fala do leitor", () => {
    const csv = reportToCsv(report(), view);
    const lines = csv.replace(/^\uFEFF/, "").split("\r\n");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(lines[0]).toBe('"gravidade","criterio","tipo","regra","origem","problema","seletor","o_que_o_leitor_diz","como_corrigir"');
    expect(lines[1]).toBe('"Crítico","4.1.2 (A)","WCAG","button-name","axe-core","Botão sem nome","#fechar","botão","Dê um nome ao botão."');
    expect(lines[2]).toContain('"Boa prática"');
    expect(lines).toHaveLength(3);
  });

  it("protege contra fórmula de planilha em texto vindo da página", () => {
    const csv = reportToCsv(report({
      issues: [issue({ nodes: [{ selector: "=HYPERLINK(\"http://x\")", html: "", summary: "", label: "" }] })]
    }), view);
    expect(csv).toContain("\"'=HYPERLINK(\"\"http://x\"\")\"");
  });

  it("elemento sem seletor (iframe ou shadow DOM) sai com a célula vazia", () => {
    const csv = reportToCsv(report({ issues: [issue({ nodes: [{ selector: null, html: "", summary: "", label: "" }] })] }), view);
    expect(csv.split("\r\n")[1]).toContain('"button-name","axe-core","Botão sem nome","",""');
  });
});

describe("reportToJson", () => {
  it("estrutura para automação com resumo, problemas filtrados e ordens do leitor", () => {
    const data = JSON.parse(reportToJson(report(), view));
    expect(data).toMatchObject({
      tool: "FakeData",
      page: { title: "Crie sua conta", url: "https://homolog.loja.test/cadastro" },
      standard: "wcag21aa",
      standardLabel: "WCAG 2.1 AA",
      bestPractices: true,
      engines: ["axe-core 4.14.1", "chrome-accessibility-tree"],
      summary: { critical: 1, serious: 0, moderate: 1, minor: 0, review: 0 },
      totals: { issues: 2, elements: 2 }
    });
    expect(data.issues[0]).toMatchObject({
      severity: "critical", ruleId: "button-name", wcag: ["4.1.2"], kind: "wcag",
      nodes: [{ selector: "#fechar", spoken: "botão" }]
    });
    expect(data.readingOrder[0]).toEqual({ order: 1, spoken: "botão", selector: "#fechar", problem: "Botão sem nome" });
    expect(data.tabOrder).toHaveLength(1);
  });

  it("sem o leitor, as ordens ficam nulas", () => {
    const data = JSON.parse(reportToJson(report({ withReader: false, reader: null }), view));
    expect(data.engines).toEqual(["axe-core 4.14.1"]);
    expect(data.readingOrder).toBe(null);
  });
});

describe("reportToHtml", () => {
  const hostile = report({
    page: { title: "<script>alert(1)</script>", url: "https://a.test/\"><img src=x onerror=alert(2)>" },
    issues: [issue({ nodes: [{ selector: "#a\"><b>", html: "<iframe src=\"javascript:alert(3)\">", summary: "<svg onload=alert(4)>", label: "" }] })]
  });

  it("é um documento autocontido: sem script, sem recurso externo e com CSP que bloqueia tudo", () => {
    const html = reportToHtml(report(), view);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<html lang=\"pt-BR\">");
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/<script|<link|src=|@import|url\(/i);
  });

  it("escapa todo conteúdo da página analisada", () => {
    const html = reportToHtml(hostile, view);
    const doc = new JSDOM(html).window.document;
    expect(doc.querySelectorAll("script, img, iframe, svg, b").length).toBe(0);
    expect(doc.querySelector("h1").textContent).toContain("<script>alert(1)</script>");
    expect(doc.body.textContent).toContain("<iframe src=\"javascript:alert(3)\">");
  });

  it("mostra os problemas com gravidade em palavra e a ordem de leitura", () => {
    const doc = new JSDOM(reportToHtml(report(), view)).window.document;
    expect([...doc.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(
      expect.arrayContaining(["Problemas", "O que o leitor diz"]));
    expect(doc.body.textContent).toContain("Crítico: Botão sem nome");
    expect(doc.body.textContent).toContain("Boa prática");
  });
});

describe("reportSummaryMarkdown", () => {
  it("resume em poucas linhas para colar no bug", () => {
    const md = reportSummaryMarkdown(report(), view);
    expect(md.split("\n")[0]).toBe("**Acessibilidade: Crie sua conta** (https://homolog.loja.test/cadastro)");
    expect(md).toContain("2 problemas em 2 elementos: 1 crítico, 1 moderado. WCAG 2.1 AA e boas práticas.");
    expect(md).toContain("- Crítico: Botão sem nome (1 elemento, WCAG 4.1.2)");
    expect(md).toContain("- Moderado: Conteúdo fora das regiões (1 elemento, Boa prática)");
  });
});
