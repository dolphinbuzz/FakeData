// Níveis da WCAG para a aba Acessibilidade, nos termos das tags do axe-core.
// O axe roda uma vez com todas as tags (AXE_RUN_TAGS) e o nível escolhido só filtra o
// resultado: trocar de WCAG 2.1 AA para 2.2 AAA não exige analisar a página de novo.
import { WCAG_CRITERIA } from "../data/wcag-criteria.js";

const VERSIONS = [
  { id: "2.0", tag: "wcag2" },
  { id: "2.1", tag: "wcag21" },
  { id: "2.2", tag: "wcag22" }
];
const CONFORMANCE = ["A", "AA", "AAA"];

// Tag de nível: wcag2a, wcag21aa, wcag22aaa... O critério (wcag412) não é tag de nível.
const LEVEL_TAG_PATTERN = /^wcag2[12]?a{1,3}$/;
const CRITERION_TAG_PATTERN = /^wcag(\d)(\d)(\d{1,2})$/;

export const WCAG_LEVELS = Object.freeze(VERSIONS.flatMap((version) =>
  CONFORMANCE.map((conformance) => Object.freeze({
    id: `wcag${version.id.replace(".", "")}${conformance.toLowerCase()}`,
    label: `WCAG ${version.id} ${conformance}`,
    version: version.id,
    conformance
  }))));

export const DEFAULT_LEVEL_ID = "wcag21aa";

// Tags pedidas ao axe-core: todas as de nível que existem nele mais as boas práticas.
export const AXE_RUN_TAGS = Object.freeze(["wcag2a", "wcag2aa", "wcag2aaa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]);

export function findLevel(levelId) {
  return WCAG_LEVELS.find((level) => level.id === levelId) ||
    WCAG_LEVELS.find((level) => level.id === DEFAULT_LEVEL_ID);
}

// Tags de nível cobertas: a versão escolhida inclui as anteriores e o nível inclui os menores.
export function tagsForLevel(levelId) {
  const level = findLevel(levelId);
  const versionIndex = VERSIONS.findIndex((version) => version.id === level.version);
  const conformanceIndex = CONFORMANCE.indexOf(level.conformance);
  return VERSIONS.slice(0, versionIndex + 1).flatMap((version) =>
    CONFORMANCE.slice(0, conformanceIndex + 1).map((conformance) => `${version.tag}${conformance.toLowerCase()}`));
}

function levelTags(tags) {
  return (tags || []).filter((tag) => LEVEL_TAG_PATTERN.test(tag));
}

export function matchesLevel(tags, levelId) {
  const wanted = new Set(tagsForLevel(levelId));
  return levelTags(tags).some((tag) => wanted.has(tag));
}

export function isBestPractice(tags) {
  return levelTags(tags).length === 0;
}

// Regras experimentais, obsoletas ou só da WCAG 2.0 antiga (4.1.1 foi removido na 2.2).
export function isIgnoredRule(tags) {
  return (tags || []).some((tag) => tag === "experimental" || tag === "deprecated" || tag.endsWith("-obsolete"));
}

export function wcagCriteria(tags) {
  return (tags || [])
    .map((tag) => CRITERION_TAG_PATTERN.exec(tag))
    .filter(Boolean)
    .map(([, principle, guideline, criterion]) => `${principle}.${guideline}.${criterion}`);
}

// Menor nível de conformidade da regra (uma regra de nível A vale para AA e AAA também).
export function conformanceOf(tags) {
  const found = levelTags(tags).map((tag) => /a+$/.exec(tag)[0].length);
  return found.length ? CONFORMANCE[Math.min(...found) - 1] : null;
}

export function criterionLabel(criterion, conformance) {
  const name = WCAG_CRITERIA[criterion];
  const base = name ? `WCAG ${criterion} ${name}` : `WCAG ${criterion}`;
  return name && conformance ? `${base} (${conformance})` : base;
}
