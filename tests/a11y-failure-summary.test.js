import { describe, expect, it } from "vitest";
import { failureSummaryPt } from "../src/scripts/domain/a11y-failure-summary.js";
import { mapAuditToIssues } from "../src/scripts/domain/a11y-issues.js";

describe("resumo da falha em português, com textos estáticos", () => {
  it("monta os pontos a corrigir pelas checagens do axe", () => {
    const summary = failureSummaryPt({
      any: [{ id: "has-visible-text", message: "Element does not have text that is visible to screen readers" }],
      all: [{ id: "checagem-desconhecida", message: "Unknown check message" }]
    });
    expect(summary).toBe([
      "Corrija pelo menos um destes pontos:",
      "  O elemento não tem texto que seja visível aos leitores de tela",
      "Corrija todos estes pontos:",
      "  Unknown check message"
    ].join("\n"));
  });

  it("checagem com variantes usa a variante pedida ou a padrão", () => {
    const summary = failureSummaryPt({ any: [{ id: "aria-allowed-attr", key: "naoExiste", message: "x" }] });
    expect(summary.split("\n")[0]).toBe("Corrija pelo menos um destes pontos:");
    expect(summary.split("\n")[1].trim().length).toBeGreaterThan(0);
  });

  it("sem checagens, resumo vazio", () => {
    expect(failureSummaryPt(undefined)).toBe("");
    expect(failureSummaryPt({ any: [], all: [] })).toBe("");
  });

  it("o problema usa o resumo em português e o título traduzido do axe para regra sem texto próprio", () => {
    const [issue] = mapAuditToIssues({
      results: [{
        ruleId: "accesskeys", source: "axe-core", outcome: "violation", impact: "serious", tags: ["best-practice"],
        help: "accesskey attribute value should be unique", description: "Ensure every accesskey attribute value is unique",
        nodes: [{ selector: "#a", html: "", summary: "", checks: { any: [{ id: "has-visible-text", message: "en" }] } }]
      }]
    });
    expect(issue.title).toBe("O valor do atributo 'accesskey' deve ser único");
    expect(issue.nodes[0].summary).toContain("O elemento não tem texto que seja visível aos leitores de tela");
  });
});
