// Coleta da aba Performance (ADR 022). Script clássico, no mundo isolado da extensão: a página
// não o enxerga. Na recarga entra em document_start, antes dos scripts da página; em "Analisar
// sem recarregar" entra depois e lê o que o navegador guardou (buffered).
//
// Só guarda as entradas do navegador em memória. Quem reduz e devolve é o
// performance-page-audit.js, que chama stop() no fim. Se ninguém ler (painel fechado no meio),
// a coleta se desliga sozinha.
(() => {
  const KEY = "__fakedataPerformance";
  const ABANDONED_MS = 3 * 60 * 1000;
  const MAX_ENTRIES = 5000;
  // hasOwn: um elemento com este id na página vira propriedade herdada de window.
  if (Object.hasOwn(globalThis, KEY)) {
    globalThis[KEY].reopen();
    return;
  }

  const data = { lcp: null, shifts: [], longTasks: [], frames: [], interactions: [], resources: [], fcp: null, restored: false, lastActivity: 0 };
  const observers = [];
  let interactionsOnly = false;
  const INTERACTION_TYPES = ["event", "first-input"];

  function clearEntries() {
    Object.assign(data, { lcp: null, shifts: [], longTasks: [], frames: [], resources: [] });
  }

  function push(list, entry) {
    if (list.length < MAX_ENTRIES) list.push(entry);
  }

  const handlers = {
    "largest-contentful-paint": (entry) => { data.lcp = entry; },
    paint: (entry) => { if (entry.name === "first-contentful-paint") data.fcp = entry.startTime; },
    "layout-shift": (entry) => push(data.shifts, entry),
    longtask: (entry) => push(data.longTasks, entry),
    "long-animation-frame": (entry) => push(data.frames, entry),
    resource: (entry) => push(data.resources, entry),
    event: (entry) => addInteraction(entry),
    "first-input": (entry) => addInteraction(entry)
  };

  // Do evento só interessam a duração e o id da interação; o alvo não é guardado.
  function addInteraction(entry) {
    if (!entry.interactionId && entry.entryType !== "first-input") return;
    push(data.interactions, { interactionId: entry.interactionId || 0, duration: entry.duration, entryType: entry.entryType });
    collector.listeners.forEach((listener) => listener());
  }

  function onPageShow(event) {
    if (event.persisted) data.restored = true;
  }

  const collector = {
    data,
    // Um por janela da extensão que acompanha o INP.
    listeners: new Set(),
    // Outra janela vai medir a mesma página: relê o que o navegador guardou.
    reopen() {
      if (!interactionsOnly) return;
      interactionsOnly = false;
      observe(Object.keys(handlers).filter((type) => !INTERACTION_TYPES.includes(type)));
    },
    // Depois do resultado só o INP continua: os outros observadores param e as listas esvaziam.
    keepOnlyInteractions() {
      clearTimeout(timer);
      interactionsOnly = true;
      observers.filter(({ type }) => !INTERACTION_TYPES.includes(type)).forEach(({ observer }) => observer.disconnect());
      clearEntries();
    },
    // Fim de uma leitura ou de uma janela: só desliga tudo se nenhuma outra acompanha o INP.
    release() {
      if (collector.listeners.size) collector.keepOnlyInteractions();
      else collector.stop();
    },
    stop() {
      clearTimeout(timer);
      observers.forEach(({ observer }) => observer.disconnect());
      window.removeEventListener("pageshow", onPageShow);
      collector.listeners.clear();
      collector.stopped = true;
      clearEntries();
      data.interactions = [];
      if (globalThis[KEY] === collector) delete globalThis[KEY];
    },
    stopped: false
  };
  const timer = setTimeout(() => collector.stop(), ABANDONED_MS);
  globalThis[KEY] = collector;

  function observe(types) {
    types.forEach((type) => {
      try {
        const observer = new PerformanceObserver((list) => {
          data.lastActivity = performance.now();
          list.getEntries().forEach(handlers[type]);
        });
        observer.observe(type === "event" ? { type, buffered: true, durationThreshold: 16 } : { type, buffered: true });
        observers.push({ type, observer });
      } catch {
        // Tipo de entrada que este navegador não tem: a medida fica sem valor, nunca zero.
      }
    });
  }
  observe(Object.keys(handlers));
  window.addEventListener("pageshow", onPageShow);
})();
