// Junta as duas fontes da análise num relatório: o resultado da página (axe-core, checagens
// próprias, seletores e ordem do Tab) e, quando houve, a árvore de acessibilidade do Chrome.
// A URL guardada é normalizada (sem query nem hash) para não levar tokens para o relatório.
import { normalizePageUrl } from "./url-utils.js";
import { mapAuditToIssues } from "./a11y-issues.js";
import {
  attachProblems,
  attachSelectors,
  buildPathIndex,
  buildReadingRows,
  buildTabRows,
  pathsOf
} from "./a11y-reader.js";

export const REPORT_VERSION = 1;

function readingRows(tree) {
  return buildReadingRows(tree.axNodes, buildPathIndex(tree.domRoot));
}

export function readerPathsFromTree(tree) {
  return tree ? pathsOf(readingRows(tree)) : [];
}

export function treeElementCount(tree) {
  return tree && Array.isArray(tree.axNodes) ? tree.axNodes.filter((node) => !node.ignored).length : 0;
}

export function buildReport({ raw, tree, id, analyzedAt, durationMs }) {
  const issues = mapAuditToIssues(raw);
  let reader = null;
  if (tree) {
    const pathIndex = buildPathIndex(tree.domRoot);
    const selectors = raw.selectorsByPath || {};
    reader = {
      reading: attachProblems(attachSelectors(buildReadingRows(tree.axNodes, pathIndex, { excludePaths: raw.ownControlPaths || [] }), selectors), issues),
      tab: attachProblems(buildTabRows(raw.tabOrder, tree.axNodes, pathIndex), issues)
    };
  }
  return {
    version: REPORT_VERSION,
    id,
    page: { title: String(raw.page && raw.page.title || ""), url: normalizePageUrl(String(raw.page && raw.page.url || "")) },
    analyzedAt,
    durationMs,
    withReader: Boolean(reader),
    axeVersion: String(raw.axeVersion || ""),
    rules: Array.isArray(raw.rules) ? raw.rules : [],
    issues,
    reader
  };
}
