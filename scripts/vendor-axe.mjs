// Copia o axe-core travado no package-lock para src/vendor/axe-core (ADR 019).
// A extensão não tem bundler: o arquivo vai como está para o pacote e é injetado na página
// testada por chrome.scripting.executeScript, no mundo isolado da extensão.
// Uso: npm run vendor:axe (depois de mudar a versão em package.json e rodar npm install).
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Script clássico que aplica a tradução pt-BR ao axe já carregado no mesmo mundo isolado.
// O JSON entra como literal de objeto (JSON.stringify), sem eval; "<" é escapado para o
// texto nunca fechar uma tag se alguém abrir o arquivo como HTML.
export function buildLocaleScript(locale, version) {
  const literal = JSON.stringify(locale).replace(/</g, "\\u003c");
  return [
    `/*! Tradução pt-BR do axe v${version}, gerada de axe-core/locales/pt_BR.json (MPL 2.0). */`,
    "/* Não edite: rode npm run vendor:axe. */",
    `if (window.axe) window.axe.configure({ locale: ${literal} });`,
    ""
  ].join("\n");
}

function vendor() {
  const source = resolve(root, "node_modules/axe-core");
  const target = resolve(root, "src/vendor/axe-core");
  const { version } = JSON.parse(readFileSync(resolve(source, "package.json"), "utf8"));
  mkdirSync(target, { recursive: true });
  ["axe.min.js", "LICENSE", "LICENSE-3RD-PARTY.txt"].forEach((file) =>
    copyFileSync(resolve(source, file), resolve(target, file)));
  const locale = JSON.parse(readFileSync(resolve(source, "locales/pt_BR.json"), "utf8"));
  writeFileSync(resolve(target, "axe-locale-pt-br.js"), buildLocaleScript(locale, version));
  console.log(`axe-core ${version} copiado para src/vendor/axe-core`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) vendor();
