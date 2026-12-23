import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { performanceSample } from "./fixtures/performance-sample.js";
import { buildReport } from "../src/scripts/domain/perf-analysis.js";
import { PERF_INDEX_KEY, deletePerfReports, listPerfReports, loadPerfReport, perfReportKey, savePerfReport } from "../src/scripts/services/perf-reports-repository.js";

const make = (id) => buildReport([performanceSample()], { id, measuredAt: "2026-12-22T14:32:00", mode: "reload", simulation: { network: "off", cpu: 1 } });
const call = (fn, ...args) => new Promise((resolve) => { fn(...args, (error, value) => resolve({ error, value })); });
let mock;
const setup = (options) => { mock = createChromeMock(options); globalThis.chrome = mock; };

afterEach(() => { delete globalThis.chrome; });

describe("medições salvas", () => {
  it("salva, lista, abre e apaga várias de uma vez", async () => {
    setup();
    await call(savePerfReport, make("a"));
    await call(savePerfReport, make("b"));
    await call(savePerfReport, make("c"));
    expect((await call(listPerfReports)).value.map((entry) => entry.id)).toEqual(["c", "b", "a"]);
    expect((await call(loadPerfReport, "a")).value.metrics.lcp).toBe(4390);
    expect((await call(deletePerfReports, ["a", "c"])).value.map((entry) => entry.id)).toEqual(["b"]);
    const data = mock.__testUtils.getStorageData();
    expect(data[perfReportKey("a")]).toBeUndefined();
    expect(data[perfReportKey("b")]).toBeTruthy();
    expect((await call(loadPerfReport, "a")).value).toBeNull();
  });

  it("cota cheia vira erro, e a lista não anuncia o que não foi salvo", async () => {
    setup({ storageLocalError: "QUOTA_BYTES quota exceeded" });
    const { error, value } = await call(savePerfReport, make("a"));
    expect(error.message).toContain("QUOTA");
    expect(value.saved).toBe(false);
    expect(value.index).toEqual([]);
    expect((await call(deletePerfReports, ["a"])).error.message).toContain("QUOTA");
  });

  it("falha de leitura aparece para quem chamou e não apaga nada", async () => {
    setup();
    mock.storage.local.get.mockImplementation((defaults, callback) => {
      mock.runtime.lastError = { message: "falhou" };
      callback();
      mock.runtime.lastError = null;
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call(listPerfReports)).error.message).toBe("falhou");
    expect((await call(savePerfReport, make("a"))).error.message).toBe("falhou");
    expect((await call(loadPerfReport, "a")).error.message).toBe("falhou");
    expect(mock.storage.local.set).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("limite atingido devolve o motivo", async () => {
    setup();
    mock.__testUtils.setStorageData({ [PERF_INDEX_KEY]: Array.from({ length: 20 }, (_, index) => ({ id: `x${index}` })) });
    expect((await call(savePerfReport, make("a"))).value).toMatchObject({ saved: false, reason: "limit" });
  });
});
