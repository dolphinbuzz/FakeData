// Mapeamento de endpoints — gravador no mundo MAIN da página (script clássico, não é módulo).
//
// Injetado só enquanto o usuário mantém o mapeamento de endpoints ativo (registro dinâmico com
// chrome.scripting.registerContentScripts, world: "MAIN", run_at: document_start). Envolve
// fetch e XMLHttpRequest para anotar método, URL, headers definidos pela página e corpo da
// requisição, e repassa ao content script coletor (endpoint-collector.js) por
// window.postMessage. Não tem acesso a chrome.* e não guarda nada.
//
// Da resposta, só saem daqui o status, o Content-Type, o NOME dos campos que parecem token
// (ex.: "data.accessToken", para sugerir o script que guarda o token) e a ESTRUTURA do JSON
// (nomes e tipos dos campos, para o Swagger e a documentação). Nenhum valor é enviado, e nome
// de campo que é um dado (CPF, e-mail, id) também não.
(() => {
  "use strict";

  const INSTALLED = Symbol.for("fakedata.endpointRecorder");
  if (window[INSTALLED]) return;
  Object.defineProperty(window, INSTALLED, { value: true });

  // Mesmo identificador conferido pelo coletor (endpoint-collector.js).
  const SOURCE = "fakedata-endpoint-recorder";
  // Mesmo limite de BODY_LIMIT em domain/endpoint-capture.js (16 KB).
  const BODY_LIMIT = 16 * 1024;
  const MAX_JSON_RESPONSE = 1024 * 1024;
  const MAX_READ_MS = 10000;
  const TOKEN_KEY = /^(access_?token|id_?token|refresh_?token|auth_?token|token|jwt|bearer|session_?token)$/i;

  const now = () => (window.performance && typeof window.performance.now === "function" ? window.performance.now() : Date.now());
  const tag = (value) => Object.prototype.toString.call(value);

  function absoluteUrl(url) {
    try {
      return new URL(String(url), document.baseURI).href;
    } catch (_error) {
      return String(url);
    }
  }

  function emit(request) {
    try {
      window.postMessage({ source: SOURCE, request }, window.location.origin);
    } catch (_error) {
      // A página pode ter trocado postMessage; a captura nunca quebra a página.
    }
  }

  function limitText(text) {
    return text.length > BODY_LIMIT ? { body: text.slice(0, BODY_LIMIT), bodyTruncated: true } : { body: text };
  }

  // Converte o corpo da requisição em texto (ou lista de campos, no multipart).
  function serializeBody(body) {
    if (body == null) return { body: null };
    if (typeof body === "string") return limitText(body);
    const type = tag(body);
    if (type === "[object URLSearchParams]") {
      return { ...limitText(body.toString()), impliedType: "application/x-www-form-urlencoded;charset=UTF-8" };
    }
    if (type === "[object FormData]") {
      const formData = [];
      body.forEach((value, key) => {
        formData.push(typeof value === "string"
          ? { key: String(key), value: value.slice(0, BODY_LIMIT), type: "text" }
          : { key: String(key), value: String((value && value.name) || "arquivo"), type: "file" });
      });
      return { body: null, formData: formData.slice(0, 200) };
    }
    if (type === "[object Blob]" || type === "[object File]") return { body: `[binário: ${body.size} bytes]` };
    if (type === "[object ArrayBuffer]" || ArrayBuffer.isView(body)) return { body: `[binário: ${body.byteLength} bytes]` };
    return { body: null };
  }

  // Caminhos (até 3 níveis) dos campos com nome de token e valor texto. Só os nomes, e nunca
  // por dentro de um mapa ou de uma chave que é um dado (UUID, CPF): a chave iria no caminho.
  function findTokenPaths(value, prefix = "", depth = 0, found = []) {
    if (!value || typeof value !== "object" || Array.isArray(value) || depth > 2 || found.length >= 5) return found;
    const keys = Object.keys(value);
    if (isMapObject(value, keys)) return found;
    keys.filter((key) => !isDataName(key)).forEach((key) => {
      const path = prefix ? `${prefix}.${key}` : key;
      const item = value[key];
      if (TOKEN_KEY.test(key) && typeof item === "string" && item.length >= 8) found.push(path);
      else findTokenPaths(item, path, depth + 1, found);
    });
    return found.slice(0, 5);
  }

  // ---------- estrutura da resposta ----------
  // Cópia de isDataName/describeValue de domain/endpoint-shape.js: este script é clássico e
  // roda no mundo da página, sem import. tests/endpoint-shape.test.js confere que são iguais.
  const MAX_DEPTH = 8;
  const MAX_FIELDS = 60;
  const MAX_NODES = 400;
  const MAX_ITEMS = 100;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const DATE_TIME = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,9})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

  // Nome de campo que é um dado (CPF, e-mail, UUID, número, id): não sai da página.
  function isDataName(name) {
    if (name === "__proto__" || name.length > 40) return true;
    if (/^@odata\.[A-Za-z.]+$/.test(name)) return false;
    if (!/^[@$]?[\p{L}_$][\p{L}0-9_$-]*$/u.test(name)) return true;
    if (/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(name)) return true;
    if (name.length >= 20 && /\d/.test(name)) return true;
    if (/^[0-9a-f]{12,}$/i.test(name) && /\d/.test(name)) return true;
    // Id aleatório com maiúsculas e minúsculas misturadas (cus_NffrFeUfNV2Hib): pedaços curtos demais.
    const parts = name.match(/[A-Z]?[a-z]+|[A-Z]+|\d+/g) || [];
    if (name.length >= 12 && parts.length >= 5 && parts.join("").length < parts.length * 3) return true;
    return (name.match(/\d/g) || []).length >= 4 || (name.match(/\d+/g) || []).length >= 3;
  }

  function kindOf(value) {
    if (value === null) return "null";
    if (Array.isArray(value)) return "array";
    if (typeof value === "string") {
      if (DATE.test(value)) return "date";
      if (DATE_TIME.test(value)) return "date-time";
      return UUID.test(value) ? "uuid" : "string";
    }
    if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
    return typeof value === "boolean" ? "boolean" : "object";
  }

  function newNode(parent, budget) {
    if (budget.nodes <= 0) {
      parent.cut = true;
      return null;
    }
    budget.nodes -= 1;
    return { types: [] };
  }

  // Objeto usado como mapa com chaves que parecem nomes de campo ({ maria: {...}, joao: {...} }):
  // três ou mais irmãos com a mesma cara, ou vinte ou mais só com números ou booleanos. Visto no
  // próprio valor, antes de unir com os vizinhos, para que as chaves nem entrem na estrutura.
  function isNameMap(value, keys) {
    const items = keys.map((key) => value[key]);
    if (keys.length >= 20 && items.every((item) => item === null || typeof item === "number" || typeof item === "boolean")) return true;
    if (keys.length < 3) return false;
    const counts = new Map();
    for (const item of items) {
      const fields = new Set();
      (Array.isArray(item) ? item.slice(0, MAX_ITEMS) : [item]).forEach((entry) => {
        if (entry && typeof entry === "object" && !Array.isArray(entry)) Object.keys(entry).forEach((name) => fields.add(name));
      });
      if (!fields.size) return false;
      fields.forEach((name) => counts.set(name, (counts.get(name) || 0) + 1));
    }
    const shared = [...counts.values()].filter((count) => count === items.length).length;
    return shared > 0 && shared * 2 >= counts.size;
  }

  // Objeto usado como mapa: maioria das chaves com cara de dado, ou irmãos com a mesma cara.
  function isMapObject(value, keys) {
    return keys.filter(isDataName).length * 2 > keys.length || isNameMap(value, keys);
  }

  function observeObject(node, value, depth, budget) {
    const first = !node.props;
    if (first) node.props = [];
    const keys = Object.keys(value);
    const isMap = isMapObject(value, keys);
    const seen = new Set();
    keys.forEach((key) => {
      if (isMap || isDataName(key)) {
        const extra = node.extra || newNode(node, budget);
        if (!extra) return;
        node.extra = extra;
        observe(extra, value[key], depth + 1, budget);
        return;
      }
      seen.add(key);
      let entry = node.props.find(([name]) => name === key);
      if (!entry) {
        const created = node.props.length < MAX_FIELDS ? newNode(node, budget) : null;
        if (!created) {
          node.cut = true;
          return;
        }
        if (!first) created.optional = true;
        entry = [key, created];
        node.props.push(entry);
      }
      observe(entry[1], value[key], depth + 1, budget);
    });
    node.props.forEach(([name, item]) => {
      if (!seen.has(name)) item.optional = true;
    });
  }

  function observe(node, value, depth, budget) {
    const kind = kindOf(value);
    if (!node.types.includes(kind)) node.types.push(kind);
    if (kind !== "array" && kind !== "object") return;
    if (depth >= MAX_DEPTH) {
      node.cut = true;
      return;
    }
    if (kind === "object") {
      observeObject(node, value, depth, budget);
      return;
    }
    if (!value.length) return;
    const items = node.items || newNode(node, budget);
    if (!items) return;
    node.items = items;
    value.slice(0, MAX_ITEMS).forEach((item) => observe(items, item, depth + 1, budget));
  }

  const NOTHING_INSPECTED = { tokenPaths: [], responseShape: null };

  // O que se aproveita de uma resposta JSON já interpretada: só nomes e tipos.
  function inspectJson(json) {
    const responseShape = { types: [] };
    observe(responseShape, json, 0, { nodes: MAX_NODES });
    return { tokenPaths: findTokenPaths(json), responseShape };
  }

  function inspectText(text) {
    return text.length <= MAX_JSON_RESPONSE ? inspectJson(JSON.parse(text)) : NOTHING_INSPECTED;
  }

  function isJson(contentType) {
    return /^\s*(?:application\/json|[\w.+-]+\/[\w.+-]+\+json)\s*(?:;|$)/i.test(contentType || "");
  }

  // Avisa quando a página desiste da resposta. O clone só é solto quando os dois lados cancelam.
  function onPageCancel(body, listener) {
    const hook = (target) => {
      const cancel = target.cancel;
      target.cancel = function cancelAndNotify() {
        listener();
        return cancel.apply(this, arguments);
      };
      return target;
    };
    hook(body);
    const getReader = body.getReader;
    body.getReader = function getReaderAndHook() {
      return hook(getReader.apply(this, arguments));
    };
  }

  // Lê a cópia da resposta aos poucos: para em 1 MB, no prazo ou quando a página cancela, sem
  // prender a conexão. O que não for lido até o fim não é inspecionado.
  async function readJson(response) {
    const { body } = response.clone();
    if (!body) return NOTHING_INSPECTED;
    const reader = body.getReader();
    let stopped = false;
    const stop = () => {
      stopped = true;
      reader.cancel().catch(() => {});
    };
    const timer = setTimeout(stop, MAX_READ_MS);
    try {
      onPageCancel(response.body, stop);
      const decoder = new TextDecoder();
      let text = "";
      let size = 0;
      for (let step = await reader.read(); !step.done; step = await reader.read()) {
        size += step.value.byteLength;
        if (size > MAX_JSON_RESPONSE) stop();
        if (stopped) return NOTHING_INSPECTED;
        text += decoder.decode(step.value, { stream: true });
      }
      return stopped ? NOTHING_INSPECTED : inspectText(text + decoder.decode());
    } finally {
      clearTimeout(timer);
    }
  }

  function normalizeFetchHeaders(source, target) {
    if (!source) return;
    const add = (name, value) => {
      const key = String(name).toLowerCase();
      const index = target.findIndex(([existing]) => existing === key);
      if (index === -1) target.push([key, String(value)]);
      else target[index] = [key, String(value)];
    };
    if (typeof source.forEach === "function" && !Array.isArray(source)) {
      source.forEach((value, name) => add(name, value));
    } else if (Array.isArray(source)) {
      source.forEach((pair) => add(pair[0], pair[1]));
    } else if (typeof source === "object") {
      Object.keys(source).forEach((name) => add(name, source[name]));
    }
  }

  function isRequestObject(input) {
    return Boolean(input) && typeof input === "object" && typeof input.url === "string" && typeof input.method === "string";
  }

  function withImpliedType(request, impliedType) {
    if (impliedType && !request.headers.some(([name]) => name.toLowerCase() === "content-type")) {
      request.headers.push(["content-type", impliedType]);
    }
  }

  // ---------- fetch ----------
  const originalFetch = window.fetch;
  if (typeof originalFetch === "function") {
    window.fetch = function fetch(input, init) {
      let pending = null;
      try {
        const options = init || {};
        const fromRequest = isRequestObject(input);
        const headers = [];
        if (fromRequest) normalizeFetchHeaders(input.headers, headers);
        normalizeFetchHeaders(options.headers, headers);
        const method = String(options.method || (fromRequest ? input.method : "GET"));
        const request = { type: "fetch", method, url: absoluteUrl(fromRequest ? input.url : input), headers };
        let bodyPromise;
        if (options.body != null) {
          bodyPromise = Promise.resolve(serializeBody(options.body));
        } else if (fromRequest && !/^(GET|HEAD)$/i.test(method) && typeof input.clone === "function") {
          // Lê de uma cópia antes do fetch original consumir o corpo.
          bodyPromise = input.clone().text().then(limitText, () => ({ body: null }));
        } else {
          bodyPromise = Promise.resolve({ body: null });
        }
        pending = { request, bodyPromise, startedAt: now() };
      } catch (_error) {
        pending = null;
      }

      const result = originalFetch.apply(this, arguments);
      if (!pending) return result;

      const finish = (response) => {
        const durationMs = Math.round(now() - pending.startedAt);
        const contentType = response && response.headers && typeof response.headers.get === "function"
          ? response.headers.get("content-type") || ""
          : "";
        const length = response && response.headers && typeof response.headers.get === "function"
          ? Number(response.headers.get("content-length") || 0)
          : 0;
        const inspected = response && isJson(contentType) && length <= MAX_JSON_RESPONSE && typeof response.clone === "function"
          ? readJson(response).catch(() => NOTHING_INSPECTED)
          : Promise.resolve(NOTHING_INSPECTED);
        Promise.all([pending.bodyPromise, inspected]).then(([serialized, details]) => {
          const { impliedType, ...bodyFields } = serialized;
          const request = { ...pending.request, ...bodyFields, status: response ? response.status : 0, durationMs, responseContentType: contentType, ...details };
          withImpliedType(request, impliedType);
          emit(request);
        }).catch(() => {});
      };
      Promise.resolve(result).then(finish, () => finish(null));
      return result;
    };
  }

  // ---------- XMLHttpRequest ----------
  const Xhr = window.XMLHttpRequest;
  if (typeof Xhr === "function" && Xhr.prototype) {
    const proto = Xhr.prototype;
    const originalOpen = proto.open;
    const originalSend = proto.send;
    const originalSetRequestHeader = proto.setRequestHeader;
    const states = new WeakMap();

    proto.open = function open(method, url) {
      try {
        states.set(this, { type: "xhr", method: String(method), url: absoluteUrl(url), headers: [] });
      } catch (_error) {
        // Sem captura para esta requisição.
      }
      return originalOpen.apply(this, arguments);
    };

    proto.setRequestHeader = function setRequestHeader(name, value) {
      const state = states.get(this);
      if (state) state.headers.push([String(name), String(value)]);
      return originalSetRequestHeader.apply(this, arguments);
    };

    proto.send = function send(body) {
      const state = states.get(this);
      if (state) {
        try {
          const { impliedType, ...bodyFields } = serializeBody(body);
          Object.assign(state, bodyFields);
          withImpliedType(state, impliedType);
          state.startedAt = now();
          const xhr = this;
          xhr.addEventListener("loadend", () => {
            const contentType = xhr.getResponseHeader("content-type") || "";
            let details = NOTHING_INSPECTED;
            try {
              if (isJson(contentType)) {
                if (xhr.responseType === "json") details = inspectJson(xhr.response);
                else if (xhr.responseType === "" || xhr.responseType === "text") details = inspectText(xhr.responseText);
              }
            } catch (_error) {
              details = NOTHING_INSPECTED;
            }
            const { startedAt, ...request } = state;
            emit({ ...request, status: xhr.status, durationMs: Math.round(now() - startedAt), responseContentType: contentType, ...details });
          });
        } catch (_error) {
          // A captura nunca impede o envio.
        }
      }
      return originalSend.apply(this, arguments);
    };
  }
})();
