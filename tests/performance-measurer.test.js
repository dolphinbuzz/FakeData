// Orquestração da medição: registra a coleta, recarrega, lê e devolve a página ao normal em
// sucesso, erro, Parar, aba fechada e Cancelar na faixa do Chrome.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { performanceSample } from "./fixtures/performance-sample.js";
import { COLLECTOR_SCRIPT_ID, checkTypedContent, recoverFromCrash, startMeasurement, watchInteractions } from "../src/scripts/services/performance-measurer.js";
import { SIMULATION_KEY } from "../src/scripts/services/network-simulation.js";
import { PERFORMANCE_INP_PORT } from "../src/scripts/messages.js";

const TAB = 10;
const URL_ = "https://loja.test:8443/vitrine?token=1";
const OFF = { network: "off", cpu: 1 };
const SLOW = { network: "slow4g", cpu: 4 };
let mock;

function setup(options = {}) {
  mock = createChromeMock({ executeScriptResult: () => ({ sample: performanceSample() }), ...options });
  globalThis.chrome = mock;
}
const measure = (extra = {}) => startMeasurement({ tabId: TAB, url: URL_, mode: "reload", runs: 1, simulation: OFF, ...extra });
const flush = async () => { for (let index = 0; index < 20; index += 1) await new Promise((resolve) => { setTimeout(resolve, 0); }); };
const kindOf = (measurement) => measurement.promise.then(() => "ok", (error) => error.kind);

function expectPageBackToNormal() {
  expect(mock.__testUtils.getRegisteredScripts()).toEqual([]);
  expect(mock.__testUtils.isDebuggerAttached(TAB)).toBe(false);
  expect(mock.__testUtils.getDetachListenerCount()).toBe(0);
  expect(mock.__testUtils.getTabListenerCount()).toBe(0);
}

afterEach(() => { delete globalThis.chrome; vi.useRealTimers(); });

describe("recarregar e medir", () => {
  it("registra a coleta em document_start no mundo isolado antes de recarregar, e tira no fim", async () => {
    setup();
    const order = [];
    mock.tabs.reload.mockImplementationOnce((tabId, options, callback) => {
      order.push(mock.__testUtils.getRegisteredScripts()[0]);
      callback();
      Promise.resolve().then(() => { mock.__testUtils.emitTabUpdated(tabId, { status: "loading" }); mock.__testUtils.emitTabUpdated(tabId, { status: "complete" }); });
    });
    await measure().promise;
    expect(order[0]).toMatchObject({ id: COLLECTOR_SCRIPT_ID, runAt: "document_start", world: "ISOLATED", persistAcrossSessions: false, allFrames: false, matches: ["https://loja.test/*"], js: ["src/scripts/performance-collector.js"] });
    expect(mock.tabs.reload.mock.calls[0][1]).toEqual({ bypassCache: true });
    expectPageBackToNormal();
  });

  it("mede o número pedido de vezes e só a última continua acompanhando o INP", async () => {
    const options = [];
    setup({ executeScriptResult: (details) => { options.push(details.args[1]); return { sample: performanceSample() }; } });
    const steps = [];
    const samples = await measure({ runs: 3, onStep: (step) => steps.push(`${step.state}-${step.run}`) }).promise;
    expect(samples).toHaveLength(3);
    expect(options.map((item) => item.watch)).toEqual([false, false, true]);
    expect(options.every((item) => item.settle)).toBe(true);
    expect(steps).toEqual(["loading-1", "done-1", "loading-2", "done-2", "loading-3", "done-3"]);
    expect(mock.debugger.attach).not.toHaveBeenCalled();
  });

  it("volta ao topo antes de recarregar, porque o Chrome restaura a rolagem e muda o LCP e o CLS", async () => {
    setup({ completeReload: false });
    const order = [];
    globalThis.scrollTo = (options) => order.push(options);
    mock.scripting.executeScript.mockImplementationOnce((details, callback) => { details.func(); callback([{}]); });
    mock.tabs.reload.mockImplementationOnce(() => order.push("reload"));
    const measurement = measure();
    measurement.promise.catch(() => {});
    await flush();
    expect(order).toEqual([{ top: 0, left: 0, behavior: "instant" }, "reload"]);
    measurement.cancel();
    delete globalThis.scrollTo;
  });

  it("tolera a leitura que falha porque a página redirecionou", async () => {
    let calls = 0;
    setup({ executeScriptResult: () => { calls += 1; return calls === 1 ? undefined : { sample: performanceSample() }; } });
    expect(await measure().promise).toHaveLength(1);
  });

  it("segundo plano descarta a medição inteira", async () => {
    setup({ executeScriptResult: () => ({ sample: performanceSample({ hidden: true }) }) });
    expect(await kindOf(measure({ runs: 3 }))).toBe("hidden");
    expect(mock.tabs.reload).toHaveBeenCalledTimes(1);
    expectPageBackToNormal();
  });

  it("página que o Chrome não deixa ler", async () => {
    setup({ scriptingExecuteScript: false });
    expect(await kindOf(measure())).toBe("page");
    expectPageBackToNormal();
    expect(await kindOf(measure({ url: "chrome://extensions" }))).toBe("page");
  });

  it("página que nunca termina de carregar para com aviso próprio", async () => {
    vi.useFakeTimers();
    setup({ completeReload: false });
    const kind = kindOf(measure());
    await vi.advanceTimersByTimeAsync(125000);
    expect(await kind).toBe("timeout");
    expectPageBackToNormal();
  });
});

describe("analisar sem recarregar", () => {
  it("não recarrega, não registra coleta e não liga a simulação", async () => {
    let options;
    setup({ executeScriptResult: (details) => { options = details.args[1]; return { sample: performanceSample() }; } });
    expect(await measure({ mode: "current", runs: 5, simulation: SLOW }).promise).toHaveLength(1);
    expect(options).toEqual({ settle: false, watch: true });
    expect(mock.tabs.reload).not.toHaveBeenCalled();
    expect(mock.scripting.registerContentScripts).not.toHaveBeenCalled();
    expect(mock.debugger.attach).not.toHaveBeenCalled();
  });
});

describe("parar", () => {
  it("durante o carregamento: rejeita na hora, desliga a simulação e avisa a coleta", async () => {
    setup({ completeReload: false });
    const measurement = measure({ simulation: SLOW });
    const kind = kindOf(measurement);
    await flush();
    expect(mock.__testUtils.isDebuggerAttached(TAB)).toBe(true);
    measurement.cancel();
    expect(await kind).toBe("cancelled");
    await flush();
    expectPageBackToNormal();
    const last = mock.scripting.executeScript.mock.calls.at(-1)[0];
    expect(last.target).toEqual({ tabId: TAB });
    const release = vi.fn();
    globalThis.__fakedataPerformance = { release };
    last.func();
    expect(release).toHaveBeenCalled();
    delete globalThis.__fakedataPerformance;
  });

  it("cancelar pede o detach na mesma volta do evento (painel fechando)", async () => {
    setup({ completeReload: false });
    const measurement = measure({ simulation: SLOW });
    measurement.promise.catch(() => {});
    await flush();
    measurement.cancel();
    expect(mock.__testUtils.isDebuggerAttached(TAB)).toBe(false);
    expect(mock.scripting.unregisterContentScripts).toHaveBeenCalled();
  });

  it("no meio do registro da coleta: nada fica registrado", async () => {
    for (const ticks of [0, 1, 2, 3, 4, 5, 6]) {
      setup({ completeReload: false });
      const measurement = measure();
      const kind = kindOf(measurement);
      for (let index = 0; index < ticks; index += 1) await Promise.resolve();
      measurement.cancel();
      expect(await kind).toBe("cancelled");
      await flush();
      expect(mock.__testUtils.getRegisteredScripts()).toEqual([]);
    }
  });

  it("antes de a conexão com o depurador responder também não fica nada ligado", async () => {
    setup();
    let answer;
    mock.debugger.attach.mockImplementationOnce((target, version, callback) => { answer = callback; });
    const measurement = measure({ simulation: SLOW });
    const kind = kindOf(measurement);
    await flush();
    measurement.cancel();
    expect(await kind).toBe("cancelled");
    mock.debugger.detach.mockClear();
    answer();
    expect(mock.debugger.detach).toHaveBeenCalled();
    expect(mock.tabs.reload).not.toHaveBeenCalled();
  });
});

describe("simulação de rede e celular", () => {
  it("liga rede e processador na aba, e desfaz antes de desconectar", async () => {
    setup();
    await measure({ simulation: SLOW, runs: 2 }).promise;
    const calls = mock.__testUtils.getDebuggerCalls();
    expect(calls.map((call) => call.method || call.type)).toEqual([
      "attach", "Network.enable", "Network.emulateNetworkConditions", "Emulation.setCPUThrottlingRate",
      "Network.emulateNetworkConditions", "Emulation.setCPUThrottlingRate", "detach"
    ]);
    expect(calls[2].params).toMatchObject({ offline: false, latency: 562.5, downloadThroughput: 180000, uploadThroughput: 84375 });
    expect(calls[3].params).toEqual({ rate: 4 });
    expect(calls[4].params).toMatchObject({ latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    expect(calls[5].params).toEqual({ rate: 1 });
    expectPageBackToNormal();
  });

  it("Cancelar na faixa do Chrome interrompe, sem resultado parcial", async () => {
    setup({ completeReload: false });
    const kind = kindOf(measure({ simulation: SLOW }));
    await flush();
    mock.__testUtils.emitDebuggerDetach(TAB);
    expect(await kind).toBe("interrupted");
    await flush();
    expectPageBackToNormal();
  });

  it("depurador ocupado ou comando recusado têm erro próprio", async () => {
    setup({ debuggerAttachError: "Another debugger is already attached" });
    expect(await kindOf(measure({ simulation: SLOW }))).toBe("attach");
    expectPageBackToNormal();
    setup({ debuggerCommandError: "nope" });
    expect(await kindOf(measure({ simulation: SLOW }))).toBe("attach");
    expectPageBackToNormal();
  });

  it.each([["com", SLOW], ["sem", OFF]])("sem chrome.debugger (manifest antigo em uso), %s simulação: erro próprio, sem recarregar a página", async (_label, simulation) => {
    setup();
    delete mock.debugger;
    expect(await kindOf(measure({ simulation }))).toBe("outdated");
    expect(mock.tabs.reload).not.toHaveBeenCalled();
    expect(mock.__testUtils.getRegisteredScripts()).toEqual([]);
    expect(mock.__testUtils.getTabListenerCount()).toBe(0);
  });

  it("erro na leitura também desliga a simulação", async () => {
    setup({ scriptingExecuteScript: false });
    expect(await kindOf(measure({ simulation: SLOW }))).toBe("page");
    expectPageBackToNormal();
  });
});

describe("aba fechada", () => {
  it("interrompe e limpa", async () => {
    setup({ completeReload: false });
    const kind = kindOf(measure());
    await flush();
    mock.__testUtils.emitTabRemoved(99);
    mock.__testUtils.emitTabRemoved(TAB);
    expect(await kind).toBe("closed");
    await flush();
    expectPageBackToNormal();
  });
});

describe("checkTypedContent", () => {
  it("diz sim, não ou que não deu para conferir", async () => {
    setup({ executeScriptResult: () => ({ typed: true }) });
    expect(await checkTypedContent(TAB)).toBe("yes");
    setup({ executeScriptResult: () => ({ typed: false }) });
    expect(await checkTypedContent(TAB)).toBe("no");
    setup({ scriptingExecuteScript: false });
    expect(await checkTypedContent(TAB)).toBe("unknown");
    setup({ executeScriptResult: () => undefined });
    expect(await checkTypedContent(TAB)).toBe("unknown");
  });
});

describe("sobras de um painel que travou", () => {
  const orphan = () => {
    mock.__testUtils.registerScript({ id: COLLECTOR_SCRIPT_ID });
    mock.__testUtils.setSessionData({ [SIMULATION_KEY]: { tabId: TAB } });
    mock.debugger.attach({ tabId: TAB }, "1.3", () => {});
  };
  afterEach(() => { delete navigator.locks; });

  it("tira o registro e solta a simulação que esta extensão deixou", async () => {
    setup();
    orphan();
    await recoverFromCrash();
    await flush();
    expect(mock.__testUtils.getRegisteredScripts()).toEqual([]);
    expect(mock.__testUtils.isDebuggerAttached(TAB)).toBe(false);
    expect(mock.__testUtils.getSessionData()[SIMULATION_KEY]).toBeUndefined();
  });

  it("com outra janela da extensão aberta, só desfaz a lentidão: pode haver uma análise de acessibilidade", async () => {
    setup();
    orphan();
    mock.runtime.getContexts = vi.fn(() => Promise.resolve([{}, {}]));
    await recoverFromCrash();
    await flush();
    expect(mock.__testUtils.isDebuggerAttached(TAB)).toBe(true);
    expect(mock.__testUtils.getDebuggerCalls().filter((call) => call.type === "command").map((call) => call.params)).toContainEqual({ rate: 1 });
    expect(mock.__testUtils.getSessionData()[SIMULATION_KEY]).toEqual({ tabId: TAB });
  });

  it("não mexe em nada com uma medição em curso em outra janela", async () => {
    setup();
    orphan();
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: vi.fn((_name, _options, callback) => Promise.resolve(callback(null))) } });
    await recoverFromCrash();
    expect(mock.__testUtils.getRegisteredScripts()).toHaveLength(1);
    expect(mock.__testUtils.isDebuggerAttached(TAB)).toBe(true);
  });

  it("sem marca de simulação, nunca chama o depurador", async () => {
    setup();
    await recoverFromCrash();
    expect(mock.debugger.detach).not.toHaveBeenCalled();
    expect(mock.debugger.sendCommand).not.toHaveBeenCalled();
  });

  it("a marca existe só enquanto a simulação está ligada, e a trava só durante a medição", async () => {
    setup({ completeReload: false });
    let held = false;
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name, _options, callback) => { held = true; await callback({}); held = false; } } });
    const measurement = measure({ simulation: SLOW });
    measurement.promise.catch(() => {});
    await flush();
    expect(held).toBe(true);
    expect(mock.__testUtils.getSessionData()[SIMULATION_KEY]).toEqual({ tabId: TAB });
    measurement.cancel();
    await flush();
    expect(held).toBe(false);
    expect(mock.__testUtils.getSessionData()[SIMULATION_KEY]).toBeUndefined();
  });

  it("trava concedida só depois do fim da medição é solta na hora", async () => {
    setup();
    let released = false;
    let answer;
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_name, _options, callback) => { answer = () => Promise.resolve(callback({})).then(() => { released = true; }); return new Promise(() => {}); } } });
    await measure().promise;
    answer();
    await flush();
    expect(released).toBe(true);
  });

  it("parar antes de conectar não pede detach (poderia derrubar outra análise)", async () => {
    setup();
    mock.debugger.attach.mockImplementationOnce(() => {});
    const measurement = measure({ simulation: SLOW });
    measurement.promise.catch(() => {});
    await flush();
    expect(mock.debugger.attach).toHaveBeenCalled();
    measurement.cancel();
    expect(mock.debugger.detach).not.toHaveBeenCalled();
  });
});

describe("watchInteractions", () => {
  it("entrega cada INP novo até parar", () => {
    setup();
    const received = [];
    const stop = watchInteractions(TAB, (inp) => received.push(inp));
    const [port] = mock.__testUtils.getPorts();
    expect(port).toMatchObject({ tabId: TAB, name: PERFORMANCE_INP_PORT });
    port.emit({ inp: { value: 200, interactions: 1 } });
    port.emit({ outra: 1 });
    expect(received).toEqual([{ value: 200, interactions: 1 }]);
    stop();
    expect(port.connected).toBe(false);
    port.emit({ inp: { value: 900, interactions: 2 } });
    expect(received).toHaveLength(1);
  });

  it("página que já saiu não quebra o painel", () => {
    setup();
    mock.tabs.connect.mockImplementationOnce(() => { throw new Error("Extension context invalidated."); });
    expect(() => watchInteractions(TAB, () => {})()).not.toThrow();
  });
});
