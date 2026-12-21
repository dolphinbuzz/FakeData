import { describe, expect, it } from "vitest";
import { createZip } from "../src/scripts/domain/zip.js";
import { createZip as createZipFromEndpointExport } from "../src/scripts/domain/endpoint-export.js";
import { readZipArchive } from "./helpers/zip-reader.js";

describe("createZip (domain/zip.js)", () => {
  it("gera um ZIP legível pelo diretório central, com os arquivos na ordem e conteúdo UTF-8", () => {
    const files = [
      { path: "index.json", content: '{\n  "pages": []\n}\n' },
      { path: "cadastro__ação.json", content: '{"#nome":"Ação"}' }
    ];
    const archive = readZipArchive(createZip(files, new Date(2026, 11, 21, 9, 15, 42)));
    expect(archive.entries.map((entry) => entry.name)).toEqual(["index.json", "cadastro__ação.json"]);
    expect(archive.text("cadastro__ação.json")).toBe('{"#nome":"Ação"}');
    archive.entries.forEach((entry) => {
      expect(entry.method).toBe(0);
      expect(entry.flags & 0x0800).toBe(0x0800);
    });
  });

  it("grava data e hora locais no formato DOS", () => {
    const [entry] = readZipArchive(createZip([{ path: "a.txt", content: "a" }], new Date(2026, 11, 21, 9, 15, 42))).entries;
    expect(entry.day).toBe(((2026 - 1980) << 9) | (12 << 5) | 21);
    expect(entry.time).toBe((9 << 11) | (15 << 5) | 21);
  });

  it("aceita lista vazia (só o registro de fim)", () => {
    const zip = createZip([]);
    expect(zip.length).toBe(22);
    expect(readZipArchive(zip).entries).toEqual([]);
  });

  it("continua exportado por endpoint-export.js para os exports do Postman e do Bruno", () => {
    expect(createZipFromEndpointExport).toBe(createZip);
  });
});
