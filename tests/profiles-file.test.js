import { describe, expect, it } from "vitest";
import {
  mergeProfiles,
  parseProfilesFile,
  serializeProfiles
} from "../src/scripts/domain/profiles-file.js";

const perfil = {
  id: "perfil-1",
  name: "Cadastro",
  pageUrl: "https://app.test/cadastro",
  fields: [{ key: "#email::0", selector: "#email", dataType: "email", label: "E-mail" }]
};

describe("arquivo de perfis", () => {
  it("serializa os perfis com versão e data de exportação", () => {
    const json = serializeProfiles([perfil], { exportedAt: "2026-01-01T00:00:00.000Z" });
    const parsed = JSON.parse(json);

    expect(parsed.version).toBe(1);
    expect(parsed.exportedAt).toBe("2026-01-01T00:00:00.000Z");
    expect(parsed.profiles).toHaveLength(1);
    expect(parsed.profiles[0]).toMatchObject({ id: "perfil-1", name: "Cadastro" });
  });

  it("lê arquivos no formato com metadados e no formato de lista pura", () => {
    const comMetadados = serializeProfiles([perfil]);
    expect(parseProfilesFile(comMetadados)).toHaveLength(1);
    expect(parseProfilesFile(JSON.stringify([perfil]))).toHaveLength(1);
  });

  it("normaliza campos ausentes ao importar", () => {
    const [importado] = parseProfilesFile(JSON.stringify([{
      name: "Simples",
      pageUrl: "https://app.test/x",
      fields: [{ label: "Sem tipo" }]
    }]));

    expect(importado.id).toBe("perfil-1");
    expect(importado.fields[0]).toMatchObject({ label: "Sem tipo", selector: "", dataType: "text" });
  });

  it("rejeita arquivos inválidos", () => {
    expect(() => parseProfilesFile("{")).toThrow(SyntaxError);
    expect(() => parseProfilesFile(JSON.stringify({ foo: 1 }))).toThrow(TypeError);
    expect(() => serializeProfiles("x")).toThrow(TypeError);
    expect(() => parseProfilesFile(JSON.stringify([{ pageUrl: "x", fields: [] }]))).toThrow(TypeError);
    expect(() => parseProfilesFile(JSON.stringify([{ name: "x", fields: [] }]))).toThrow(TypeError);
    expect(() => parseProfilesFile(JSON.stringify([{ name: "x", pageUrl: "y", fields: "z" }])))
      .toThrow(TypeError);
  });

  it("mescla perfis sem sobrescrever IDs existentes", () => {
    const merged = mergeProfiles([perfil], [{ ...perfil, name: "Importado" }]);

    expect(merged).toHaveLength(2);
    expect(merged[0].id).toBe("perfil-1");
    expect(merged[1].id).toBe("perfil-1-importado-1");
    expect(merged[1].name).toBe("Importado");
  });

  it("aceita listas vazias ou ausentes na mesclagem", () => {
    expect(mergeProfiles(null, [])).toEqual([]);
    expect(mergeProfiles([], [perfil])).toHaveLength(1);
  });
});
