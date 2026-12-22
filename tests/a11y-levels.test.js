import { describe, expect, it } from "vitest";
import {
  AXE_RUN_TAGS,
  DEFAULT_LEVEL_ID,
  WCAG_LEVELS,
  conformanceOf,
  criterionLabel,
  findLevel,
  isBestPractice,
  isIgnoredRule,
  matchesLevel,
  tagsForLevel,
  wcagCriteria
} from "../src/scripts/domain/a11y-levels.js";

describe("níveis WCAG", () => {
  it("oferece as 9 combinações de versão (2.0, 2.1, 2.2) e nível (A, AA, AAA)", () => {
    expect(WCAG_LEVELS.map((level) => level.label)).toEqual([
      "WCAG 2.0 A", "WCAG 2.0 AA", "WCAG 2.0 AAA",
      "WCAG 2.1 A", "WCAG 2.1 AA", "WCAG 2.1 AAA",
      "WCAG 2.2 A", "WCAG 2.2 AA", "WCAG 2.2 AAA"
    ]);
  });

  it("o padrão é WCAG 2.1 AA", () => {
    expect(DEFAULT_LEVEL_ID).toBe("wcag21aa");
    expect(findLevel(DEFAULT_LEVEL_ID).label).toBe("WCAG 2.1 AA");
  });

  it("nível desconhecido cai no padrão", () => {
    expect(findLevel("wcag99x").id).toBe("wcag21aa");
    expect(findLevel(undefined).id).toBe("wcag21aa");
  });

  it("cada nível inclui os anteriores, como as tags do axe-core", () => {
    expect(tagsForLevel("wcag20a")).toEqual(["wcag2a"]);
    expect(tagsForLevel("wcag21aa")).toEqual(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]);
    expect(tagsForLevel("wcag22aaa")).toEqual([
      "wcag2a", "wcag2aa", "wcag2aaa", "wcag21a", "wcag21aa", "wcag21aaa", "wcag22a", "wcag22aa", "wcag22aaa"
    ]);
  });

  it("roda o axe-core uma vez com todas as tags WCAG e de boa prática, para trocar o nível sem analisar de novo", () => {
    expect(AXE_RUN_TAGS).toEqual(expect.arrayContaining(["wcag2a", "wcag2aaa", "wcag22aa", "best-practice"]));
    expect(AXE_RUN_TAGS).not.toContain("experimental");
  });

  it("uma regra entra no nível quando alguma tag de nível dela está no conjunto escolhido", () => {
    const contrast = ["cat.color", "wcag2aa", "wcag143"];
    const enhanced = ["cat.color", "wcag2aaa", "wcag146"];
    const targetSize = ["wcag22aa", "wcag258"];
    expect(matchesLevel(contrast, "wcag20a")).toBe(false);
    expect(matchesLevel(contrast, "wcag21aa")).toBe(true);
    expect(matchesLevel(enhanced, "wcag21aa")).toBe(false);
    expect(matchesLevel(enhanced, "wcag20aaa")).toBe(true);
    expect(matchesLevel(targetSize, "wcag21aaa")).toBe(false);
    expect(matchesLevel(targetSize, "wcag22aa")).toBe(true);
  });

  it("boa prática é a regra sem nenhuma tag de nível WCAG", () => {
    expect(isBestPractice(["cat.semantics", "best-practice"])).toBe(true);
    expect(isBestPractice(["wcag2a", "wcag412"])).toBe(false);
    expect(matchesLevel(["best-practice"], "wcag22aaa")).toBe(false);
  });

  it("regras experimentais e obsoletas ficam de fora", () => {
    expect(isIgnoredRule(["wcag2a", "experimental"])).toBe(true);
    expect(isIgnoredRule(["wcag2a", "deprecated"])).toBe(true);
    expect(isIgnoredRule(["wcag2a-obsolete", "wcag411"])).toBe(true);
    expect(isIgnoredRule(["wcag2a", "wcag412"])).toBe(false);
  });

  it("extrai os critérios de sucesso das tags (inclusive com dois dígitos no fim)", () => {
    expect(wcagCriteria(["wcag2a", "wcag111", "wcag412", "cat.text"])).toEqual(["1.1.1", "4.1.2"]);
    expect(wcagCriteria(["wcag21aa", "wcag1412"])).toEqual(["1.4.12"]);
    expect(wcagCriteria(["best-practice"])).toEqual([]);
  });

  it("diz o nível de conformidade da regra", () => {
    expect(conformanceOf(["wcag2a", "wcag412"])).toBe("A");
    expect(conformanceOf(["wcag21aa", "wcag135"])).toBe("AA");
    expect(conformanceOf(["wcag2aaa"])).toBe("AAA");
    expect(conformanceOf(["best-practice"])).toBe(null);
  });

  it("dá o nome do critério em português, com o nível", () => {
    expect(criterionLabel("4.1.2", "A")).toBe("WCAG 4.1.2 Nome, função, valor (A)");
    expect(criterionLabel("1.4.3", "AA")).toBe("WCAG 1.4.3 Contraste (mínimo) (AA)");
    expect(criterionLabel("9.9.9", null)).toBe("WCAG 9.9.9");
  });
});
