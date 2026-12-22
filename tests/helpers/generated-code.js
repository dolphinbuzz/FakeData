// Ajuda dos testes de exportação como código: confere a sintaxe do TypeScript gerado e
// executa a classe contra uma página falsa. Usa o transformador oxc que já vem com o vite
// (dependência do vitest) e o espree do ESLint: nenhuma dependência nova.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as espree from "espree";
import { transformWithOxc } from "vite";

// TS -> JS. Lança erro se o TS gerado tiver erro de sintaxe; o JS resultante também precisa
// ser um módulo válido para o espree.
export async function compileTypeScript(source, fileName = "page.ts") {
  const { code } = await transformWithOxc(source, fileName, { lang: "ts" });
  espree.parse(code, { ecmaVersion: "latest", sourceType: "module" });
  return code;
}

// Tipos de token do JS: usado para provar que o código gerado não tem template literal.
export function tokenTypes(jsCode) {
  return new Set(espree.tokenize(jsCode, { ecmaVersion: "latest", sourceType: "module" }).map((token) => token.type));
}

// Importa o módulo JS gerado a partir de um arquivo temporário (removido em seguida).
export async function importGenerated(jsCode) {
  // Dentro do projeto (node_modules/.cache): o vite do vitest não importa arquivos fora da raiz.
  const cache = join(process.cwd(), "node_modules", ".cache");
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, "fakedata-po-"));
  const file = join(dir, "page.mjs");
  writeFileSync(file, jsCode, "utf8");
  try {
    return await import(/* @vite-ignore */ `${pathToFileURL(file).href}?t=${Date.now()}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Página falsa no formato da API do Playwright usada pelo Page Object: registra cada chamada.
export function createFakePage() {
  const calls = [];
  const locator = (selector) => ({
    selector,
    fill: async (value) => { calls.push(["fill", selector, value]); },
    selectOption: async (value) => { calls.push(["selectOption", selector, value]); },
    setChecked: async (value) => { calls.push(["setChecked", selector, value]); },
    check: async () => { calls.push(["check", selector]); }
  });
  return {
    calls,
    locator: (selector) => { calls.push(["locator", selector]); return locator(selector); },
    goto: async (url) => { calls.push(["goto", url]); }
  };
}
