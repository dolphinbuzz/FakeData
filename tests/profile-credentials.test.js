// Usuário e senha embutidos na URL (https://usuario:senha@site) não podem ficar no storage nem sair em arquivo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { getBaseUrl } from "../src/scripts/domain/url-utils.js";
import { sanitizeProfiles, stripUrlCredentials } from "../src/scripts/domain/profile-credentials.js";
import { mergeProfiles, parseProfilesFile, serializeProfiles } from "../src/scripts/domain/profiles-file.js";
import { buildSelectorExport } from "../src/scripts/domain/selector-export.js";
import { buildPageObjectExport, renderPageObject } from "../src/scripts/domain/page-object-export.js";
import { migrateLegacyProfiles } from "../src/scripts/services/profiles-repository.js";

const STORAGE_KEY = "fakedata-field-mappings";
const SITE = "https://sistema.example.test";
const DIRTY = "https://maria:s3nh4@sistema.example.test";
const SECRET = /maria|s3nh4/;
const fields = [{ key: "#email::0", selector: "#email", label: "E-mail", dataType: "email", locatorName: "login-email" }];

const dirtyProfile = (overrides = {}) => ({
  id: `${DIRTY}/login::1700000000000::abc`, name: "Login", pageUrl: `${DIRTY}/login`, fields, ...overrides
});

describe("stripUrlCredentials", () => {
  it.each([
    ["https://u:p@a.test/x?y=1#z", "https://a.test/x?y=1#z"],
    ["http://u@a.test:8080/", "http://a.test:8080/"],
    ["https://u:p%40x@a.test/p::legacy", "https://a.test/p::legacy"],
    ["https://u:p@x@a.test/p", "https://a.test/p"],
    // Formas tortas que o navegador também aceita como URL com credenciais.
    ["https:u:p@a.test/x", "https://a.test/x"],
    ["https://a.test/contato/eu@b.test?m=c@d.test", "https://a.test/contato/eu@b.test?m=c@d.test"],
    ["https://a.test", "https://a.test"],
    ["auto::https://a.test/x::1", "auto::https://a.test/x::1"],
    ["nao-e-url", "nao-e-url"],
    ["", ""]
  ])("%s -> %s", (input, expected) => {
    expect(stripUrlCredentials(input)).toBe(expected);
  });
});

describe("sanitizeProfiles", () => {
  it("limpa a URL e o id, preserva o resto e não altera a entrada", () => {
    const input = [dirtyProfile({ sameValueByType: false, audit: { total: 1 } })];
    const copy = structuredClone(input);

    expect(sanitizeProfiles(input)).toEqual([{
      id: `${SITE}/login::1700000000000::abc`, name: "Login", pageUrl: `${SITE}/login`, fields,
      sameValueByType: false, audit: { total: 1 }
    }]);
    expect(input).toEqual(copy);
  });

  it("mantém os dois quando o id limpo repete o de outro mapeamento, sem mudar o id de quem já estava limpo", () => {
    const result = sanitizeProfiles([
      dirtyProfile({ id: `${DIRTY}/login::legacy`, name: "A" }),
      dirtyProfile({ id: `${SITE}/login::legacy`, pageUrl: `${SITE}/login`, name: "B" }),
      dirtyProfile({ id: "https://joao:x@sistema.example.test/login::legacy", name: "C" })
    ]);
    expect(result.map(({ id, name }) => [name, id])).toEqual([
      ["A", `${SITE}/login::legacy-2`], ["B", `${SITE}/login::legacy`], ["C", `${SITE}/login::legacy-3`]
    ]);
  });
});

describe("exportação e importação", () => {
  it("Exportar mapeamentos sai sem credenciais mesmo com o storage ainda sujo", () => {
    const content = serializeProfiles([dirtyProfile()]);
    expect(content).not.toMatch(SECRET);
    expect(JSON.parse(content).profiles[0].pageUrl).toBe(`${SITE}/login`);
  });

  it("importar um arquivo antigo limpa a URL e o id e não perde mapeamento", () => {
    const file = JSON.stringify({ version: 1, profiles: [dirtyProfile({ name: "A" }), dirtyProfile({ name: "B" })] });
    const merged = mergeProfiles([dirtyProfile({ id: `${SITE}/login::1700000000000::abc`, pageUrl: `${SITE}/login`, name: "Já salvo" })], parseProfilesFile(file));

    expect(JSON.stringify(merged)).not.toMatch(SECRET);
    expect(merged.map((item) => item.name)).toEqual(["Já salvo", "A", "B"]);
    expect(new Set(merged.map((item) => item.id)).size).toBe(3);
  });

  it("ZIP de seletores: index, meta e mappingId sem credenciais", () => {
    const exported = buildSelectorExport({ baseUrl: getBaseUrl(`${DIRTY}/login`), profiles: [dirtyProfile()], exportedAt: new Date(0) });
    expect(JSON.stringify(exported)).not.toMatch(SECRET);
    expect(JSON.parse(exported.files[1].content).meta).toMatchObject({
      pageUrl: `${SITE}/login`, mappingId: `${SITE}/login::1700000000000::abc`, site: SITE
    });
  });

  it.each(["playwright-ts", "cypress-ts", "selenium-java"])("Page Object e fixture %s sem credenciais", (format) => {
    const exportedAt = new Date(0);
    const exported = buildPageObjectExport({ format, baseUrl: getBaseUrl(`${DIRTY}/login`), profiles: [dirtyProfile()], exportedAt, seed: "qa" });
    const copied = renderPageObject(format, dirtyProfile(), { exportedAt });

    expect(JSON.stringify(exported)).not.toMatch(SECRET);
    expect(copied).not.toMatch(SECRET);
    expect(copied).toContain(`${SITE}/login`);
  });
});

describe("migração dos mapeamentos salvos", () => {
  let chromeMock;
  const setStored = (value) => chromeMock.__testUtils.setStorageData({ [STORAGE_KEY]: value });
  const stored = () => chromeMock.__testUtils.getStorageData()[STORAGE_KEY];
  const failWith = (method, message, result) => chromeMock.storage.local[method].mockImplementationOnce((_items, callback) => {
    chromeMock.runtime.lastError = { message };
    try { callback(result); } finally { chromeMock.runtime.lastError = null; }
  });

  beforeEach(() => {
    chromeMock = createChromeMock();
    globalThis.chrome = chromeMock;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("limpa todos os sites uma vez só e não grava de novo", () => {
    const clean = { id: "p2", name: "Outro", pageUrl: "https://outro.test/a", fields: [] };
    setStored({ [SITE]: { pages: [dirtyProfile()], extra: 1 }, "https://outro.test": { pages: [clean] } });
    const callback = vi.fn();

    migrateLegacyProfiles(callback);
    expect(stored()).toEqual({
      [SITE]: { pages: [dirtyProfile({ id: `${SITE}/login::1700000000000::abc`, pageUrl: `${SITE}/login` })], extra: 1 },
      "https://outro.test": { pages: [clean] }
    });

    migrateLegacyProfiles(callback);
    expect(chromeMock.storage.local.set).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it("dois mapeamentos que ficam com a mesma URL continuam os dois", () => {
    const other = [{ selector: "#senha" }];
    setStored({ [SITE]: { pages: [
      dirtyProfile({ id: `${DIRTY}/login::legacy`, name: "A" }),
      dirtyProfile({ id: "https://joao:x@sistema.example.test/login::legacy", pageUrl: "https://joao:x@sistema.example.test/login", name: "B", fields: other })
    ] } });

    migrateLegacyProfiles(vi.fn());

    const { pages } = stored()[SITE];
    expect(pages.map((page) => [page.name, page.pageUrl, page.fields])).toEqual([
      ["A", `${SITE}/login`, fields], ["B", `${SITE}/login`, other]
    ]);
    expect(new Set(pages.map((page) => page.id)).size).toBe(2);
  });

  it("formato antigo (lista por URL) com credenciais na chave: converte, limpa e não perde nenhum", () => {
    const list = (selector) => [{ selector }];
    setStored({
      [`${DIRTY}/login`]: list("#a"),
      "https://joao:x@sistema.example.test/login": list("#b"),
      [`${SITE}/login`]: list("#c"),
      [SITE]: list("#d")
    });

    migrateLegacyProfiles(vi.fn());

    expect(Object.keys(stored())).toEqual([SITE]);
    expect(JSON.stringify(stored())).not.toMatch(/maria|s3nh4|joao/);
    const { pages } = stored()[SITE];
    expect(pages.map((page) => page.fields[0].selector).sort()).toEqual(["#a", "#b", "#c", "#d"]);
    expect(new Set(pages.map((page) => page.id)).size).toBe(4);
  });

  it("storage vazio: segue sem gravar", () => {
    setStored({});
    const callback = vi.fn();
    migrateLegacyProfiles(callback);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
  });

  it("falha de gravação: a extensão abre, os dados ficam como estavam e a próxima abertura limpa", () => {
    setStored({ [SITE]: { pages: [dirtyProfile()] } });
    failWith("set", "QUOTA_BYTES quota exceeded");
    const callback = vi.fn();

    migrateLegacyProfiles(callback);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(stored()[SITE].pages).toEqual([dirtyProfile()]);
    expect(console.error).toHaveBeenCalled();
    // O registro do erro não pode levar a URL com a senha.
    expect(JSON.stringify(console.error.mock.calls)).not.toMatch(SECRET);

    migrateLegacyProfiles(callback);
    expect(JSON.stringify(stored())).not.toMatch(SECRET);
    expect(stored()[SITE].pages).toHaveLength(1);
  });

  it("falha de leitura: segue sem gravar por cima", () => {
    failWith("get", "IO error", undefined);
    const callback = vi.fn();
    migrateLegacyProfiles(callback);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
  });
});
