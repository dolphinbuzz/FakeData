// Mapeamento de endpoints — gravador no mundo MAIN da página (script clássico, não é módulo).
//
// Injetado só enquanto o usuário mantém o mapeamento de endpoints ativo (registro dinâmico com
// chrome.scripting.registerContentScripts, world: "MAIN", run_at: document_start). Envolve
// fetch e XMLHttpRequest para anotar método, URL, headers definidos pela página e corpo da
// requisição, e repassa ao content script coletor (endpoint-collector.js) por
// window.postMessage. Não tem acesso a chrome.* e não guarda nada.
//
// Da resposta, só lê status, Content-Type e o NOME dos campos que parecem token (ex.:
// "data.accessToken"), para sugerir o script que guarda o token; o valor nunca é enviado.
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

  // Caminhos (até 3 níveis) dos campos com nome de token e valor texto. Só os nomes.
  function findTokenPaths(value, prefix = "", depth = 0, found = []) {
    if (!value || typeof value !== "object" || Array.isArray(value) || depth > 2 || found.length >= 5) return found;
    Object.keys(value).forEach((key) => {
      const path = prefix ? `${prefix}.${key}` : key;
      const item = value[key];
      if (TOKEN_KEY.test(key) && typeof item === "string" && item.length >= 8) found.push(path);
      else findTokenPaths(item, path, depth + 1, found);
    });
    return found.slice(0, 5);
  }

  function isJson(contentType) {
    return /json/i.test(contentType || "");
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
        const tokenPromise = response && isJson(contentType) && length <= MAX_JSON_RESPONSE && typeof response.clone === "function"
          ? response.clone().json().then((json) => findTokenPaths(json), () => [])
          : Promise.resolve([]);
        Promise.all([pending.bodyPromise, tokenPromise]).then(([serialized, tokenPaths]) => {
          const { impliedType, ...bodyFields } = serialized;
          const request = { ...pending.request, ...bodyFields, status: response ? response.status : 0, durationMs, responseContentType: contentType, tokenPaths };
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
            let tokenPaths = [];
            try {
              if (isJson(contentType)) {
                if (xhr.responseType === "json") tokenPaths = findTokenPaths(xhr.response);
                else if ((xhr.responseType === "" || xhr.responseType === "text") && xhr.responseText.length <= MAX_JSON_RESPONSE) {
                  tokenPaths = findTokenPaths(JSON.parse(xhr.responseText));
                }
              }
            } catch (_error) {
              tokenPaths = [];
            }
            const { startedAt, ...request } = state;
            emit({ ...request, status: xhr.status, durationMs: Math.round(now() - startedAt), responseContentType: contentType, tokenPaths });
          });
        } catch (_error) {
          // A captura nunca impede o envio.
        }
      }
      return originalSend.apply(this, arguments);
    };
  }
})();
