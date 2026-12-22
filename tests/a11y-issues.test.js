import { describe, expect, it } from "vitest";
import {
  SEVERITIES,
  countBySeverity,
  filterIssues,
  mapAuditToIssues,
  rulesChecked,
  severityLabel,
  totals
} from "../src/scripts/domain/a11y-issues.js";

// Resultado cru como o content script devolve (accessibility-page-audit.js).
function rawAudit(overrides = {}) {
  return {
    rules: [
      { id: "button-name", tags: ["wcag2a", "wcag412"], outcome: "violation" },
      { id: "color-contrast", tags: ["wcag2aa", "wcag143"], outcome: "incomplete" },
      { id: "region", tags: ["best-practice"], outcome: "violation" },
      { id: "color-contrast-enhanced", tags: ["wcag2aaa", "wcag146"], outcome: "violation" },
      { id: "document-title", tags: ["wcag2a", "wcag242"], outcome: "pass" },
      { id: "css-orientation-lock", tags: ["wcag21aa", "experimental"], outcome: "pass" }
    ],
    results: [
      {
        ruleId: "button-name", source: "axe-core", outcome: "violation", impact: "critical",
        tags: ["wcag2a", "wcag412"], help: "Botões devem ter texto discernível", description: "Certifique-se...",
        nodes: [
          { selector: "#fechar", html: "<button id=\"fechar\"></button>", summary: "Corrija: sem texto" },
          { selector: "[data-cy=\"olho\"]", html: "<button data-cy=\"olho\"></button>", summary: "" }
        ]
      },
      {
        ruleId: "color-contrast", source: "axe-core", outcome: "incomplete", impact: "serious",
        tags: ["wcag2aa", "wcag143"], help: "Contraste", description: "",
        nodes: [{ selector: "#banner p", html: "<p>Oferta</p>", summary: "Fundo é imagem" }]
      },
      {
        ruleId: "region", source: "axe-core", outcome: "violation", impact: "moderate",
        tags: ["best-practice"], help: "Todo conteúdo deve estar em regiões", description: "",
        nodes: [{ selector: "#cookies", html: "<div id=\"cookies\">", summary: "" }]
      },
      {
        ruleId: "color-contrast-enhanced", source: "axe-core", outcome: "violation", impact: "serious",
        tags: ["wcag2aaa", "wcag146"], help: "Contraste melhorado", description: "",
        nodes: [{ selector: "#fechar", html: "", summary: "" }]
      },
      {
        ruleId: "fakedata-placeholder-label", source: "FakeData", outcome: "violation", impact: "moderate",
        tags: ["wcag2a", "wcag332"], help: "", description: "",
        nodes: [{ selector: "#cpf", html: "<input id=\"cpf\" placeholder=\"000\">", summary: "" }]
      },
      {
        ruleId: "regra-nova-do-axe", source: "axe-core", outcome: "violation", impact: "minor",
        tags: ["wcag2a", "wcag131"], help: "Texto de ajuda traduzido", description: "Descrição traduzida",
        nodes: [{ selector: null, html: "<td>", summary: "" }]
      }
    ],
    ...overrides
  };
}

describe("mapAuditToIssues", () => {
  it("cria um problema por regra e resultado, com a gravidade do axe-core", () => {
    const issues = mapAuditToIssues(rawAudit());
    const button = issues.find((issue) => issue.ruleId === "button-name");
    expect(button).toMatchObject({
      severity: "critical",
      source: "axe-core",
      kind: "wcag",
      criteria: ["4.1.2"],
      conformance: "A",
      title: "Botão sem nome",
      summary: "O leitor diz só “botão”."
    });
    expect(button.nodes.map((node) => node.selector)).toEqual(["#fechar", "[data-cy=\"olho\"]"]);
  });

  it("resultado incompleto do axe vira “Para conferir”, qualquer que seja o impacto", () => {
    const contrast = mapAuditToIssues(rawAudit()).find((issue) => issue.ruleId === "color-contrast");
    expect(contrast.severity).toBe("review");
    expect(severityLabel(contrast.severity)).toBe("Para conferir");
  });

  it("marca as boas práticas e as checagens próprias do FakeData", () => {
    const issues = mapAuditToIssues(rawAudit());
    expect(issues.find((issue) => issue.ruleId === "region").kind).toBe("best-practice");
    expect(issues.find((issue) => issue.ruleId === "fakedata-placeholder-label")).toMatchObject({
      source: "FakeData", title: "Rótulo só no placeholder", criteria: ["3.3.2"]
    });
  });

  it("regra fora dos catálogos usa o id da regra, nunca o texto que veio da página", () => {
    // Título e resumo são textos fixos do catálogo e não passam pela limpeza dos valores:
    // por isso não podem vir da resposta da página (help/description).
    const novel = mapAuditToIssues(rawAudit()).find((issue) => issue.ruleId === "regra-nova-do-axe");
    expect(novel.title).toBe("regra-nova-do-axe");
    expect(novel.summary).toBe("");
    expect(novel.fix).toBe("");
  });

  it("impacto ausente ou desconhecido vira Moderado", () => {
    const raw = rawAudit({ results: [{ ...rawAudit().results[0], impact: "qualquer" }] });
    expect(mapAuditToIssues(raw)[0].severity).toBe("moderate");
  });

  it("descarta regras experimentais e obsoletas e resultados sem elemento", () => {
    const raw = rawAudit({
      results: [
        { ...rawAudit().results[0], ruleId: "p-as-heading", tags: ["wcag2a", "experimental"] },
        { ...rawAudit().results[0], ruleId: "vazio", nodes: [] }
      ]
    });
    expect(mapAuditToIssues(raw)).toEqual([]);
  });

  it("ordena por gravidade: Crítico, Grave, Moderado, Leve, Para conferir", () => {
    const order = mapAuditToIssues(rawAudit()).map((issue) => issue.severity);
    const rank = (id) => SEVERITIES.findIndex((severity) => severity.id === id);
    expect(order.map(rank)).toEqual([...order.map(rank)].sort((a, b) => a - b));
    expect(SEVERITIES.map((severity) => severity.label)).toEqual(["Crítico", "Grave", "Moderado", "Leve", "Para conferir"]);
  });

  it("aceita entrada vazia", () => {
    expect(mapAuditToIssues(null)).toEqual([]);
    expect(mapAuditToIssues({})).toEqual([]);
  });
});

describe("filterIssues", () => {
  const issues = mapAuditToIssues(rawAudit());
  const allSeverities = SEVERITIES.map((severity) => severity.id);

  it("no nível 2.1 AA esconde as regras AAA", () => {
    const shown = filterIssues(issues, { levelId: "wcag21aa", severities: allSeverities, showBestPractices: true });
    expect(shown.map((issue) => issue.ruleId)).not.toContain("color-contrast-enhanced");
    expect(shown.map((issue) => issue.ruleId)).toContain("button-name");
  });

  it("no nível AAA as regras AAA aparecem", () => {
    const shown = filterIssues(issues, { levelId: "wcag22aaa", severities: allSeverities, showBestPractices: true });
    expect(shown.map((issue) => issue.ruleId)).toContain("color-contrast-enhanced");
  });

  it("as boas práticas aparecem ou somem pelo filtro, em qualquer nível", () => {
    const withBp = filterIssues(issues, { levelId: "wcag20a", severities: allSeverities, showBestPractices: true });
    const withoutBp = filterIssues(issues, { levelId: "wcag20a", severities: allSeverities, showBestPractices: false });
    expect(withBp.map((issue) => issue.ruleId)).toContain("region");
    expect(withoutBp.map((issue) => issue.ruleId)).not.toContain("region");
  });

  it("filtra pelas gravidades marcadas", () => {
    const shown = filterIssues(issues, { levelId: "wcag21aa", severities: ["critical"], showBestPractices: true });
    expect(shown.map((issue) => issue.ruleId)).toEqual(["button-name"]);
  });

  it("sem opções mostra o nível padrão com tudo", () => {
    expect(filterIssues(issues).length).toBe(issues.length - 1);
  });
});

describe("contagens", () => {
  const issues = mapAuditToIssues(rawAudit());

  it("conta problemas por gravidade", () => {
    expect(countBySeverity(issues)).toEqual({ critical: 1, serious: 1, moderate: 2, minor: 1, review: 1 });
  });

  it("totaliza problemas e elementos distintos", () => {
    // #fechar aparece em duas regras; o elemento sem seletor conta uma vez.
    expect(totals(issues)).toEqual({ issues: 6, elements: 6 });
  });

  it("conta as regras conferidas no nível, sem experimentais", () => {
    const rules = rawAudit().rules;
    expect(rulesChecked(rules, "wcag21aa", false)).toBe(3);
    expect(rulesChecked(rules, "wcag21aa", true)).toBe(4);
    expect(rulesChecked(rules, "wcag21aaa", true)).toBe(5);
    expect(rulesChecked(undefined, "wcag21aa", true)).toBe(0);
  });
});
