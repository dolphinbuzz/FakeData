// Simulação de rede ou processador lento numa aba, com chrome.debugger (ADR 022). Só liga
// quando a pessoa escolhe. stop() desfaz e desconecta na mesma volta do evento, para funcionar
// também quando o painel está fechando.
const PROTOCOL_VERSION = "1.3";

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

// Devolve { ready, stop }. ready resolve com a simulação ligada, ou rejeita com o motivo.
export function startSimulation(tabId, { network, cpu }, onInterrupted) {
  const target = { tabId };
  let attached = false;
  let stopped = false;

  function onDetach(source) {
    if (!source || source.tabId !== tabId || stopped) return;
    attached = false;
    stop();
    onInterrupted();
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
    }
    // Sem resposta do attach ainda: pede o detach mesmo assim, porque o painel pode estar fechando.
    detach();
    attached = false;
  }

  const ready = new Promise((resolve, reject) => {
    chrome.debugger.onDetach.addListener(onDetach);
    chrome.debugger.attach(target, PROTOCOL_VERSION, () => {
      const message = lastErrorMessage();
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
    });
  });
  return { ready, stop };
}
