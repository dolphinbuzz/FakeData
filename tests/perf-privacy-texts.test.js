// Política, página de privacidade e aviso ao salvar a medição precisam dizer a mesma coisa.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SAVE_NOTICE } from "../src/scripts/ui/performance-saved.js";
import { MAX_SAVED_REPORTS, MAX_TOTAL_REPORT_BYTES } from "../src/scripts/domain/perf-report-store.js";

const between = (file, start, end) => {
  const text = readFileSync(resolve(file), "utf8");
  const from = text.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  return text.slice(from, text.indexOf(end, from + start.length)).toLowerCase();
};
const LONG = {
  "PRIVACY_POLICY.md": between("PRIVACY_POLICY.md", "### Medição de performance", "\n## "),
  "src/privacy.html": between("src/privacy.html", "<h2>Medição de performance", "</section>")
};
const ALL = { ...LONG, "aviso ao salvar": SAVE_NOTICE.toLowerCase() };

describe("textos de privacidade da medição de performance", () => {
  it.each(Object.keys(ALL))("%s: o que guarda, o que não guarda, o limite e o pedido de conferir", (name) => {
    const text = ALL[name];
    expect(text).toContain("neste navegador");
    expect(text).toMatch(/sem query/);
    expect(text).toContain("seletor");
    expect(text).toMatch(/trechos de html/);
    expect(text).toMatch(/o que foi digitado/);
    expect(text).toMatch(/nome.*(não ser reconhecido|não é reconhecido)/);
    expect(text).toMatch(/códigos curtos ou só com letras \(token, convite, reserva, placa, número de pedido/);
    expect(text).toMatch(/até 15 caracteres/);
    expect(text).toMatch(/num `?(<code>)?id/);
    expect(text).toMatch(/divididos em pedaços curtos/);
    expect(text).toContain("confira antes de compartilhar");
    expect(text).not.toMatch(/garant/);
  });

  it.each(Object.keys(LONG))("%s: limites de quantidade e simulação só quando escolhida", (name) => {
    expect(LONG[name]).toContain(`no máximo ${MAX_SAVED_REPORTS} (até ${MAX_TOTAL_REPORT_BYTES / 1024 / 1024} mb`);
    expect(LONG[name]).toMatch(/só liga quando o usuário a escolhe/);
    expect(LONG[name]).toContain("debugger");
    expect(LONG[name]).toContain("iframe de outra origem");
    expect(LONG[name]).toContain("shadow dom fechado");
    expect(LONG[name]).toMatch(/volta ao topo/);
    expect(LONG[name]).toMatch(/traz a aba para a frente/);
    expect(LONG[name]).not.toContain("única ação");
  });
});
