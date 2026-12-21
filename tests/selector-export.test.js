import { describe, expect, it } from "vitest";
import {
  buildSelectorExport,
  formatLocalDate,
  selectorExportFileName,
  selectorExportZipName,
  SELECTOR_EXPORT_FORMAT
} from "../src/scripts/domain/selector-export.js";
import { auditJson } from "../src/scripts/domain/mapping-audit.js";
import { createZip } from "../src/scripts/domain/zip.js";
import { readZipArchive } from "./helpers/zip-reader.js";

const SITE = "https://automationtesting.in";
const EXPORTED_AT = new Date(2026, 11, 21, 23, 40, 5);

const register = {
  id: "manual-register",
  name: "Cadastro",
  pageUrl: "https://demo.automationtesting.in/Register.html",
  fields: [
    { key: "a", selector: "input[ng-model='FirstName']", label: "First Name", dataType: "name", locatorName: "register-first-name-text" },
    { key: "b", selector: "#countries", label: "Countries", dataType: "auto", locatorName: "register-countries-select" },
    // Sem locator: fica fora dos seletores (igual ao Copiar JSON), mas é contado como ignorado.
    { key: "c", selector: "#sem-locator", label: "Sem locator", dataType: "text" },
    { key: "d", selector: "#imagesrc", label: "Photo", dataType: "file", locatorName: "register-photo-file" }
  ]
};
const autoState = {
  id: "auto::https://demo.automationtesting.in/WebTable.html::1",
  name: "Automático /WebTable.html · estado 1",
  pageUrl: "https://demo.automationtesting.in/WebTable.html",
  fields: [{ key: "auto::#search", selector: "#search", label: "Search", dataType: "button", kind: "button", locatorName: "webtable-search-button" }],
  autoMap: { route: "https://demo.automationtesting.in/WebTable.html", path: "/WebTable.html", state: 1, createdAt: 1, updatedAt: 1 }
};

function parse(files, path) {
  const file = files.find((item) => item.path === path);
  expect(file, `arquivo ${path}`).toBeTruthy();
  return JSON.parse(file.content);
}

describe("formatLocalDate", () => {
  it("usa a data local (não a UTC do toISOString)", () => {
    // 23h40 local: em fusos a oeste de UTC o toISOString já estaria no dia seguinte.
    expect(formatLocalDate(new Date(2026, 11, 21, 23, 40))).toBe("2026-12-21");
    expect(formatLocalDate(new Date(2027, 0, 5, 0, 5))).toBe("2027-01-05");
  });
});

describe("selectorExportZipName", () => {
  it("junta o host do site e a data local", () => {
    expect(selectorExportZipName(SITE, EXPORTED_AT)).toBe("fakedata-seletores-automationtesting.in-2026-12-21.zip");
  });

  it("troca a porta e qualquer caractere inseguro por hífen", () => {
    expect(selectorExportZipName("http://localhost:8080", EXPORTED_AT)).toBe("fakedata-seletores-localhost-8080-2026-12-21.zip");
    expect(selectorExportZipName("", EXPORTED_AT)).toBe("fakedata-seletores-site-2026-12-21.zip");
  });
});

describe("selectorExportFileName", () => {
  it("deriva o nome do caminho da URL e do nome do mapeamento", () => {
    expect(selectorExportFileName(register, new Set())).toBe("register-html__cadastro.json");
  });

  it("usa o caminho do mapeamento automático (com :id e rota de hash)", () => {
    const profile = { name: "Automático /users/:id/#/edit · estado 2", pageUrl: "https://app.test/users/42/#/edit", autoMap: { path: "/users/:id/#/edit" } };
    expect(selectorExportFileName(profile, new Set())).toBe("users-id-edit__automatico-users-id-edit-estado-2.json");
  });

  it("é ASCII, sem caracteres proibidos em sistemas de arquivo", () => {
    const profile = { name: 'Ação: "Cliente" <novo> | 1/2 \\ * ?', pageUrl: "https://app.test/Área Restrita/Configurações?x=1#y" };
    const name = selectorExportFileName(profile, new Set());
    expect(name).toBe("area-restrita-configuracoes__acao-cliente-novo-1-2.json");
    expect(name).toMatch(/^[a-z0-9._-]+$/);
  });

  it("usa root para a raiz e mapeamento quando o nome não tem letras nem dígitos", () => {
    expect(selectorExportFileName({ name: "***", pageUrl: "https://app.test/" }, new Set())).toBe("root__mapeamento.json");
    expect(selectorExportFileName({ name: "", pageUrl: "url inválida" }, new Set())).toBe("root__mapeamento.json");
  });

  it("limita o tamanho do nome", () => {
    const profile = { name: "n".repeat(300), pageUrl: `https://app.test/${"p".repeat(300)}` };
    const name = selectorExportFileName(profile, new Set());
    expect(name.length).toBeLessThanOrEqual(110);
    expect(name).toMatch(/^p+__n+\.json$/);
  });

  it("desambigua nomes repetidos com sufixo numérico e registra o nome usado", () => {
    const taken = new Set();
    const profile = { name: "Cadastro", pageUrl: "https://a.app.test/Register.html" };
    expect(selectorExportFileName(profile, taken)).toBe("register-html__cadastro.json");
    expect(selectorExportFileName({ ...profile, pageUrl: "https://b.app.test/register.html" }, taken)).toBe("register-html__cadastro-2.json");
    expect(selectorExportFileName(profile, taken)).toBe("register-html__cadastro-3.json");
    expect([...taken]).toEqual(["register-html__cadastro.json", "register-html__cadastro-2.json", "register-html__cadastro-3.json"]);
  });
});

describe("buildSelectorExport", () => {
  const exported = buildSelectorExport({ baseUrl: SITE, profiles: [register, autoState], exportedAt: EXPORTED_AT, extensionVersion: "3.0.0" });

  it("gera o nome do ZIP, a contagem e um index.json seguido de um arquivo por mapeamento", () => {
    expect(exported.fileName).toBe("fakedata-seletores-automationtesting.in-2026-12-21.zip");
    expect(exported.pageCount).toBe(2);
    expect(exported.files.map((file) => file.path)).toEqual([
      "index.json",
      "register-html__cadastro.json",
      "webtable-html__automatico-webtable-html-estado-1.json"
    ]);
  });

  it("cada arquivo traz em selectors o mesmo objeto do Copiar JSON, na mesma ordem", () => {
    const page = parse(exported.files, "register-html__cadastro.json");
    expect(page.selectors).toEqual(JSON.parse(auditJson(register.fields)));
    expect(Object.keys(page.selectors)).toEqual(["register-first-name-text", "register-countries-select", "register-photo-file"]);
    expect(page.selectors["register-first-name-text"]).toBe("input[ng-model='FirstName']");
  });

  it("guarda os metadados em meta, separados dos seletores", () => {
    const page = parse(exported.files, "register-html__cadastro.json");
    expect(Object.keys(page)).toEqual(["selectors", "meta"]);
    expect(page.meta).toEqual({
      format: SELECTOR_EXPORT_FORMAT,
      formatVersion: 1,
      mapping: "Cadastro",
      mappingId: "manual-register",
      site: SITE,
      pageUrl: "https://demo.automationtesting.in/Register.html",
      path: "/Register.html",
      autoMap: false,
      fields: {
        "register-first-name-text": { label: "First Name", type: "name" },
        "register-countries-select": { label: "Countries", type: "auto" },
        "register-photo-file": { label: "Photo", type: "file" }
      },
      skippedFields: 1,
      exportedAt: EXPORTED_AT.toISOString(),
      extensionVersion: "3.0.0"
    });
    expect(Object.keys(page.meta.fields)).toEqual(Object.keys(page.selectors));
  });

  it("marca o mapeamento automático com o caminho e o estado de tela", () => {
    const page = parse(exported.files, "webtable-html__automatico-webtable-html-estado-1.json");
    expect(page.selectors).toEqual({ "webtable-search-button": "#search" });
    expect(page.meta).toMatchObject({ autoMap: true, autoMapState: 1, path: "/WebTable.html", fields: { "webtable-search-button": { label: "Search", type: "button" } } });
  });

  it("o index.json lista páginas e arquivos", () => {
    expect(parse(exported.files, "index.json")).toEqual({
      format: SELECTOR_EXPORT_FORMAT,
      formatVersion: 1,
      site: SITE,
      exportedAt: EXPORTED_AT.toISOString(),
      extensionVersion: "3.0.0",
      pageCount: 2,
      pages: [
        { file: "register-html__cadastro.json", mapping: "Cadastro", pageUrl: "https://demo.automationtesting.in/Register.html", path: "/Register.html", autoMap: false, selectorCount: 3 },
        { file: "webtable-html__automatico-webtable-html-estado-1.json", mapping: "Automático /WebTable.html · estado 1", pageUrl: "https://demo.automationtesting.in/WebTable.html", path: "/WebTable.html", autoMap: true, selectorCount: 1 }
      ]
    });
  });

  it("mapeamentos com o mesmo nome e caminho viram arquivos distintos", () => {
    const twin = { ...register, id: "manual-register-2" };
    const { files } = buildSelectorExport({ baseUrl: SITE, profiles: [register, twin], exportedAt: EXPORTED_AT, extensionVersion: "3.0.0" });
    expect(files.map((file) => file.path)).toEqual(["index.json", "register-html__cadastro.json", "register-html__cadastro-2.json"]);
    expect(parse(files, "index.json").pages.map((page) => page.file)).toEqual(["register-html__cadastro.json", "register-html__cadastro-2.json"]);
  });

  it("mapeamento sem campos vira arquivo com selectors vazio e nome padrão", () => {
    const { files } = buildSelectorExport({ baseUrl: SITE, profiles: [{ id: "x", pageUrl: "https://demo.automationtesting.in/" }], exportedAt: EXPORTED_AT });
    const page = parse(files, "root__mapeamento.json");
    expect(page.selectors).toEqual({});
    expect(page.meta).toMatchObject({ mapping: "Sem nome", fields: {}, skippedFields: 0, extensionVersion: "" });
  });

  it("empacotado com createZip, vira um ZIP válido com os mesmos arquivos", () => {
    const archive = readZipArchive(createZip(exported.files, EXPORTED_AT));
    expect(archive.entries.map((entry) => entry.name)).toEqual(exported.files.map((file) => file.path));
    expect(JSON.parse(archive.text("index.json")).pageCount).toBe(2);
    expect(JSON.parse(archive.text("register-html__cadastro.json")).meta.mapping).toBe("Cadastro");
  });
});
