// Simulação de rede ou processador lento numa aba, com chrome.debugger (ADR 022). Só liga
// quando a pessoa escolhe. stop() desfaz e desconecta na mesma volta do evento, para funcionar
// também quando o painel está fechando.
const PROTOCOL_VERSION = "1.3";
// Marca, em storage.session, a aba com simulação ligada: se o painel travar, o próximo que
// abrir sabe que a conexão que ficou é desta extensão (releaseOrphanSimulation).
export const SIMULATION_KEY = "fakedata-perf-simulation";

// Mesmos números das opções "Slow 4G" e "3G" do DevTools (latência em ms, bytes por segundo).
const NETWORK_CONDITIONS = Object.freeze({
  slow4g: { latency: 562.5, downloadThroughput: 180000, uploadThroughput: 84375 },
  "3g": { latency: 2000, downloadThroughput: 50000, uploadThroughput: 50000 }
});
const NORMAL_NETWORK = { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };

function lastErrorMessage() {
  const error = chrome.runtime.lastError;
  return error ? String(error.message || error) : "";
}

function reset(tabId, method, params) {
  return new Promise((resolve) => {
    chrome.debugger.sendCommand({ tabId }, method, params, () => {
      void lastErrorMessage();
      resolve();
    });
  });
}

// Desfaz a simulação deixada por um painel que travou. A conexão com o depurador é da extensão
// inteira: com outra janela aberta, ela pode ser de uma análise de acessibilidade, então só a
// lentidão é desfeita e a marca fica para a próxima abertura.
export async function releaseOrphanSimulation({ alone }) {
  const stored = await new Promise((resolve) => {
    chrome.storage.session.get({ [SIMULATION_KEY]: null }, (result) => resolve(lastErrorMessage() ? null : result[SIMULATION_KEY]));
  });
  if (!stored || !Number.isInteger(stored.tabId)) return;
  await reset(stored.tabId, "Network.emulateNetworkConditions", NORMAL_NETWORK);
  await reset(stored.tabId, "Emulation.setCPUThrottlingRate", { rate: 1 });
  if (!alone) return;
  chrome.debugger.detach({ tabId: stored.tabId }, () => void lastErrorMessage());
  chrome.storage.session.remove(SIMULATION_KEY, () => void lastErrorMessage());
}

// Devolve { ready, stop }. ready resolve com a simulação ligada, ou rejeita com o motivo.
export function startSimulation(tabId, { network, cpu }, onInterrupted) {
  const target = { tabId };
  let attached = false;
  let attaching = true;
  let stopped = false;

  function onDetach(source) {
    if (!source || source.tabId !== tabId || stopped) return;
    attached = false;
    stop();
    onInterrupted();
  }

  function forget() {
    chrome.storage.session.remove(SIMULATION_KEY, () => void lastErrorMessage());
  }

  function detach() {
    try {
      chrome.debugger.detach(target, () => void lastErrorMessage());
    } catch {
      // Contexto da extensão encerrado: o Chrome desfaz a conexão.
    }
  }

  function send(method, params) {
    return new Promise((resolve, reject) => {
      chrome.debugger.sendCommand(target, method, params, () => {
        const message = lastErrorMessage();
        if (message) reject(new Error(message));
        else resolve();
      });
    });
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    chrome.debugger.onDetach.removeListener(onDetach);
    if (attached) {
      if (network !== "off") send("Network.emulateNetworkConditions", NORMAL_NETWORK).catch(() => {});
      if (cpu !== 1) send("Emulation.setCPUThrottlingRate", { rate: 1 }).catch(() => {});
      detach();
    }
    // Attach ainda sem resposta: quem solta é o callback dele. Pedir o detach aqui derrubaria a
    // conexão de outra análise; se o painel fechar antes, a marca resolve na próxima abertura.
    if (!attaching) forget();
    attached = false;
  }

  const ready = new Promise((resolve, reject) => {
    chrome.debugger.onDetach.addListener(onDetach);
    chrome.storage.session.set({ [SIMULATION_KEY]: { tabId } }, () => {
      void lastErrorMessage();
      if (stopped) {
        forget();
        reject(new Error("Simulação parada."));
        return;
      }
      chrome.debugger.attach(target, PROTOCOL_VERSION, onAttached);
    });

    function onAttached() {
      attaching = false;
      const message = lastErrorMessage();
      if (message || stopped) forget();
      if (message) {
        stopped = true;
        chrome.debugger.onDetach.removeListener(onDetach);
        reject(new Error(message));
        return;
      }
      if (stopped) {
        detach();
        reject(new Error("Simulação parada."));
        return;
      }
      attached = true;
      (async () => {
        if (network !== "off") {
          await send("Network.enable", {});
          await send("Network.emulateNetworkConditions", { offline: false, ...NETWORK_CONDITIONS[network] });
        }
        if (cpu !== 1) await send("Emulation.setCPUThrottlingRate", { rate: cpu });
      })().then(resolve, (error) => {
        stop();
        reject(error);
      });
    }
  });
  return { ready, stop };
}
