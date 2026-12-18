import { describe, expect, it } from "vitest";
import {
  parseBatchSize,
  serializeRecordsAsCsv,
  serializeRecordsAsJson,
  serializeRecordsAsSql,
  serializeRecordsAsXml
} from "../src/scripts/domain/batch-export.js";

describe("batch export", () => {
  it("accepts integer batch sizes from 1 through 100", () => {
    expect(parseBatchSize("1")).toBe(1);
    expect(parseBatchSize("100")).toBe(100);
  });

  it.each(["", "0", "101", "1.5", "1e2", "abc"])("rejects invalid batch size %s", (value) => {
    expect(() => parseBatchSize(value)).toThrow(RangeError);
  });

  it("serializes records as a JSON array", () => {
    const records = [{ Nome: "Ana" }, { Nome: "João" }];

    expect(JSON.parse(serializeRecordsAsJson(records))).toEqual(records);
  });

  it("serializes CSV with escaped quotes, CRLF rows and UTF-8 BOM", () => {
    const csv = serializeRecordsAsCsv([{ Nome: 'Ana "QA"', Cidade: "São Paulo" }]);

    expect(csv).toBe('\uFEFF"Nome","Cidade"\r\n"Ana ""QA""","São Paulo"');
  });

  it("neutralizes spreadsheet formulas in CSV cells", () => {
    expect(serializeRecordsAsCsv([{ Nome: "=1+1" }])).toBe('\uFEFF"Nome"\r\n"\u0027=1+1"');
  });

  it("rejects empty exports", () => {
    expect(() => serializeRecordsAsJson([])).toThrow(TypeError);
    expect(() => serializeRecordsAsCsv([])).toThrow(TypeError);
    expect(() => serializeRecordsAsSql([])).toThrow(TypeError);
    expect(() => serializeRecordsAsXml([])).toThrow(TypeError);
  });

  it("serializes SQL INSERTs escaping quotes and NULLs", () => {
    const sql = serializeRecordsAsSql([
      { Nome: "Ana 'QA'", Idade: 30, Observacao: null }
    ]);

    expect(sql).toBe(
      `INSERT INTO fakedata ("Nome", "Idade", "Observacao") VALUES ('Ana ''QA''', 30, NULL);`
    );
  });

  it("serializes SQL with a custom table name and one line per record", () => {
    const sql = serializeRecordsAsSql([{ Nome: "Ana" }, { Nome: "João" }], { table: "clientes" });
    const linhas = sql.split("\n");

    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toBe(`INSERT INTO clientes ("Nome") VALUES ('Ana');`);
    expect(linhas[1]).toBe(`INSERT INTO clientes ("Nome") VALUES ('João');`);
  });

  it("rejects invalid SQL table names", () => {
    expect(() => serializeRecordsAsSql([{ Nome: "Ana" }], { table: "clientes; DROP TABLE x" }))
      .toThrow(RangeError);
    expect(() => serializeRecordsAsSql([{ Nome: "Ana" }], { table: "1clientes" }))
      .toThrow(RangeError);
  });

  it("serializes XML escaping special characters", () => {
    const xml = serializeRecordsAsXml([{ Nome: "Ana & <QA>", Cidade: 'São "Paulo"' }]);

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain("<registros>");
    expect(xml).toContain('<campo nome="Nome">Ana &amp; &lt;QA&gt;</campo>');
    expect(xml).toContain('<campo nome="Cidade">São &quot;Paulo&quot;</campo>');
    expect(xml.match(/<registro>/g)).toHaveLength(1);
  });

  it("serializes XML with one registro per record and empty null values", () => {
    const xml = serializeRecordsAsXml([{ Nome: "Ana", Observacao: null }, { Nome: "João" }]);

    expect(xml.match(/<registro>/g)).toHaveLength(2);
    expect(xml).toContain('<campo nome="Observacao"></campo>');
  });
});
