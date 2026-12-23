// Copia o axe-core travado no package-lock para src/vendor/axe-core (ADR 019) e gera os textos
// pt-BR estáticos usados pela aba Acessibilidade.
// A extensão não tem bundler: o axe.min.js vai como está para o pacote e é injetado na página
// testada por chrome.scripting.executeScript, no mundo isolado da extensão.
//
// A tradução do axe NÃO é aplicada com axe.configure({ locale }): o axe compila os textos com
// templates ({{...}}) usando new Function, o que a política do projeto proíbe. Em vez disso,
// este script tira do pt_BR.json só os textos fixos (sem template) e grava um módulo comum.
// Uso: npm run vendor:axe (depois de mudar a versão em package.json e rodar npm install).
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATE = /\{\{|\$\{/;

const isPlain = (value) => typeof value === "string" && value.trim() !== "" && !TEMPLATE.test(value);

function sortedObject(entries) {
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

// Textos de regra (help e description) e mensagens de falha das checagens, só os fixos.
// Mensagem de checagem com variantes (objeto por messageKey) guarda só as variantes fixas.
export function buildPortugueseTexts(locale, version) {
  const rules = sortedObject(Object.entries(locale.rules || {})
    .map(([id, texts]) => [id, Object.fromEntries(["help", "description"].filter((key) => isPlain(texts[key])).map((key) => [key, texts[key]]))])
    .filter(([, texts]) => Object.keys(texts).length));
  const checks = sortedObject(Object.entries(locale.checks || {})
    .map(([id, texts]) => {
      const fail = texts && texts.fail;
      if (isPlain(fail)) return [id, fail];
      if (fail && typeof fail === "object") {
        const variants = sortedObject(Object.entries(fail).filter(([, text]) => isPlain(text)));
        return Object.keys(variants).length ? [id, variants] : null;
      }
      return null;
    })
    .filter(Boolean));
  return [
    `// Textos pt-BR fixos do axe v${version}, tirados de axe-core/locales/pt_BR.json.`,
    "// Derivado do axe-core e distribuído sob a MPL 2.0 (src/vendor/axe-core/LICENSE).",
    "// Só entram textos sem template: nada aqui é compilado. Não edite: rode npm run vendor:axe.",
    `export const AXE_RULE_TEXTS_PT = Object.freeze(${JSON.stringify(rules, null, 2)});`,
    "",
    `export const AXE_CHECK_TEXTS_PT = Object.freeze(${JSON.stringify(checks, null, 2)});`,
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
  writeFileSync(resolve(root, "src/scripts/data/axe-texts-pt-br.js"), buildPortugueseTexts(locale, version));
  console.log(`axe-core ${version} copiado para src/vendor/axe-core e textos pt-BR gerados`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) vendor();
