// Troca de nome FakeData -> QATools (ADR 023): o nome antigo só pode aparecer em src/ nas chaves
// do armazenamento e nos identificadores internos listados aqui. Trocar uma chave perderia os
// dados salvos de quem atualiza; um nome antigo fora da lista estaria visível para a pessoa.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const KEPT_NAMES = [
  // chrome.storage.local, chrome.storage.session e localStorage
  "fakedata-a11y-level", "fakedata-a11y-notice-seen", "fakedata-a11y-report-", "fakedata-a11y-reports",
  "fakedata-appearance", "fakedata-auto-map", "fakedata-endpoint-count", "fakedata-endpoint-edit",
  "fakedata-endpoint-mapping", "fakedata-endpoint-request", "fakedata-endpoint-shape-size",
  "fakedata-export-format", "fakedata-field-mappings", "fakedata-floating-controls", "fakedata-open-tab",
  "fakedata-perf-report-", "fakedata-perf-reports", "fakedata-perf-simulation", "fakedata-shortcuts",
  // também é o formato dos temas exportados antes da troca
  "fakedata-theme",
  "fakedata-uf", "fakedata-vehicle-catalog",
  // window do mundo isolado: a página não enxerga, e a versão nova encontra a instalação anterior
  "__fakedataContentInstalled", "__fakedataEndpointCollector", "__fakedataPerformance",
  // semente dos exemplos dos documentos e nomes antigos convertidos nos relatórios salvos
  "fakedata", "fakedata-", "FakeData"
];

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "vendor" ? [] : sourceFiles(path);
    return /\.(js|html|css|svg)$/.test(entry.name) ? [path] : [];
  });
}

const oldNames = (text) => text.match(/(?:__)?fakedata[\w-]*/gi) || [];

describe("troca de nome para QATools", () => {
  it("só as chaves internas conhecidas mantêm o nome antigo, e nenhuma sumiu", () => {
    const found = new Set(sourceFiles("src").flatMap((file) => oldNames(readFileSync(file, "utf8"))));
    expect([...found].sort()).toEqual([...KEPT_NAMES].sort());
  });

  it("as páginas, os estilos e o manifest não citam o nome antigo", () => {
    const visible = ["manifest.json", ...sourceFiles("src").filter((file) => !file.endsWith(".js"))];
    expect(visible.filter((file) => oldNames(readFileSync(file, "utf8")).length)).toEqual([]);
  });
});
