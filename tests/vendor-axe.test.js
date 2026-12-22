// O axe-core é a única dependência de runtime (ADR 019): fica copiado em src/vendor/axe-core
// porque a extensão não tem bundler. Este teste garante que a cópia é a da versão fixada no
// package-lock, com a licença MPL 2.0 junto, e que o arquivo de tradução saiu do pacote.
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildLocaleScript } from "../scripts/vendor-axe.mjs";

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

  it("o script de tradução pt-BR foi gerado do locale do pacote", () => {
    const locale = JSON.parse(read("node_modules/axe-core/locales/pt_BR.json"));
    expect(read("src/vendor/axe-core/axe-locale-pt-br.js")).toBe(buildLocaleScript(locale, lockedVersion));
  });

  it("o script de tradução só configura o axe já carregado, sem eval", () => {
    const script = buildLocaleScript({ lang: "pt-BR", rules: { a: { help: "</script>" } } }, "1.2.3");
    expect(script).toContain("axe v1.2.3");
    expect(script).toContain("window.axe.configure({ locale:");
    expect(script).not.toMatch(/\beval\b|new Function/);
  });

  it("nenhum arquivo do vendor é exposto às páginas (web_accessible_resources)", () => {
    const manifest = JSON.parse(read("manifest.json"));
    const exposed = manifest.web_accessible_resources.flatMap((entry) => entry.resources);
    expect(exposed.some((path) => path.includes("vendor"))).toBe(false);
    expect(existsSync(resolve("src/vendor/axe-core/axe.min.js"))).toBe(true);
  });
});
