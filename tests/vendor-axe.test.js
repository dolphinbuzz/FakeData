// O axe-core é a única dependência de runtime (ADR 019): fica copiado em src/vendor/axe-core
// porque a extensão não tem bundler. Este teste garante que a cópia é a da versão fixada no
// package-lock, com a licença MPL 2.0 junto, e que o arquivo de tradução saiu do pacote.
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPortugueseTexts } from "../scripts/vendor-axe.mjs";
import { AXE_FILES } from "../src/scripts/services/accessibility-analyzer.js";

const read = (path) => readFileSync(resolve(path), "utf8");

describe("axe-core vendorizado", () => {
  const lock = JSON.parse(read("package-lock.json"));
  const pkg = JSON.parse(read("package.json"));
  const lockedVersion = lock.packages["node_modules/axe-core"].version;

  it("está fixado em versão exata nas devDependencies", () => {
    expect(pkg.devDependencies["axe-core"]).toBe(lockedVersion);
    expect(lockedVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("a cópia em src/vendor é idêntica ao axe.min.js do pacote travado", () => {
    const vendored = read("src/vendor/axe-core/axe.min.js");
    expect(vendored.startsWith(`/*! axe v${lockedVersion}`)).toBe(true);
    expect(vendored).toBe(read("node_modules/axe-core/axe.min.js"));
  });

  it("leva as licenças do pacote (MPL 2.0 e terceiros)", () => {
    expect(read("src/vendor/axe-core/LICENSE")).toBe(read("node_modules/axe-core/LICENSE"));
    expect(read("src/vendor/axe-core/LICENSE")).toContain("Mozilla Public License");
    expect(read("src/vendor/axe-core/LICENSE-3RD-PARTY.txt")).toBe(read("node_modules/axe-core/LICENSE-3RD-PARTY.txt"));
  });

  it("a extensão injeta só o axe.min.js, sem a tradução que compila templates com new Function", () => {
    // axe.configure({ locale }) faz o doT do axe compilar os textos {{...}} com new Function.
    expect(AXE_FILES).toEqual(["src/vendor/axe-core/axe.min.js"]);
    expect(existsSync(resolve("src/vendor/axe-core/axe-locale-pt-br.js"))).toBe(false);
  });

  it("nenhum script da extensão chama axe.configure", () => {
    const files = ["src/scripts/accessibility-page-audit.js", "src/scripts/content.js", "src/scripts/services/accessibility-analyzer.js"];
    files.forEach((file) => expect(read(file), file).not.toMatch(/\.configure\s*\(/));
  });

  it("os textos pt-BR estáticos foram gerados do locale do pacote, sem nenhum template", () => {
    const locale = JSON.parse(read("node_modules/axe-core/locales/pt_BR.json"));
    const generated = read("src/scripts/data/axe-texts-pt-br.js");
    expect(generated).toBe(buildPortugueseTexts(locale, lockedVersion));
    expect(generated).not.toMatch(/\{\{|\$\{|new Function|\beval\b/);
  });

  it("nenhum arquivo do vendor é exposto às páginas (web_accessible_resources)", () => {
    const manifest = JSON.parse(read("manifest.json"));
    const exposed = manifest.web_accessible_resources.flatMap((entry) => entry.resources);
    expect(exposed.some((path) => path.includes("vendor"))).toBe(false);
    expect(existsSync(resolve("src/vendor/axe-core/axe.min.js"))).toBe(true);
  });
});
