import { describe, expect, it } from "vitest";
import {
  formatHistoryLabel,
  getHistoryEntry,
  pushHistory,
  removeHistoryEntry
} from "../src/scripts/domain/generation-history.js";

describe("histórico de geração", () => {
  it("adiciona a geração mais recente no início", () => {
    const historico = pushHistory([], {
      type: "person",
      label: "Pessoa gerada",
      records: [{ Nome: "Ana" }]
    }, { now: 1000 });

    expect(historico).toHaveLength(1);
    expect(historico[0]).toMatchObject({
      type: "person",
      label: "Pessoa gerada",
      records: [{ Nome: "Ana" }]
    });
    expect(historico[0].id).toEqual(expect.any(String));
  });

  it("respeita o limite e descarta os mais antigos", () => {
    let historico = [];
    for (let index = 0; index < 5; index += 1) {
      historico = pushHistory(historico, {
        label: `Geração ${index}`,
        records: [{ index }]
      }, { limit: 3, now: 1000 + index });
    }

    expect(historico).toHaveLength(3);
    expect(historico.map((entry) => entry.label)).toEqual(["Geração 4", "Geração 3", "Geração 2"]);
  });

  it("ignora entradas sem registros", () => {
    expect(pushHistory([], { records: [] })).toEqual([]);
    expect(pushHistory([], null)).toEqual([]);
    expect(pushHistory(null, { records: [] })).toEqual([]);
  });

  it("copia os registros para evitar mutações externas", () => {
    const registros = [{ Nome: "Ana" }];
    const [entry] = pushHistory([], { records: registros });
    entry.records[0].Nome = "Alterado";

    expect(registros[0].Nome).toBe("Ana");
  });

  it("recupera entradas por id e formata o rótulo", () => {
    const historico = pushHistory([], {
      id: "geracao-1",
      label: "Pessoa gerada",
      records: [{ Nome: "Ana" }, { Nome: "Bia" }]
    });

    expect(getHistoryEntry(historico, "geracao-1")).toMatchObject({ id: "geracao-1" });
    expect(getHistoryEntry(historico, "inexistente")).toBeNull();
    expect(formatHistoryLabel(historico[0])).toContain("Pessoa gerada (2 registros)");
    expect(formatHistoryLabel(null)).toBe("");
  });

  it("remove só a geração pedida, sem alterar a lista original", () => {
    let historico = [];
    historico = pushHistory(historico, { id: "a", records: [{ Nome: "Ana" }] });
    historico = pushHistory(historico, { id: "b", records: [{ Nome: "Bia" }] });

    const restante = removeHistoryEntry(historico, "a");

    expect(restante.map((entry) => entry.id)).toEqual(["b"]);
    expect(historico.map((entry) => entry.id)).toEqual(["b", "a"]);
    expect(removeHistoryEntry(historico, "inexistente").map((entry) => entry.id)).toEqual(["b", "a"]);
    expect(removeHistoryEntry(null, "a")).toEqual([]);
  });
});
