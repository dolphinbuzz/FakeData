import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createContentPageDOM } from "./fixtures/dom-factory.js";

const SOURCE = "fakedata-endpoint-recorder";

// XHR falso: o jsdom tentaria ir à rede com o XMLHttpRequest real.
class FakeXhr {
  constructor() {
    this.listeners = {};
    this.sentHeaders = [];
    this.responseType = "";
    this.status = 0;
    this.responseText = "";
    this.responseHeaders = {};
  }
  open(method, url) {
    this.openedWith = [method, url];
  }
  setRequestHeader(name, value) {
    this.sentHeaders.push([name, value]);
  }
  send(body) {
    this.sentBody = body;
  }
  addEventListener(type, listener) {
    this.listeners[type] = listener;
  }
  getResponseHeader(name) {
    return this.responseHeaders[name.toLowerCase()] || null;
  }
  respond(status, text, contentType = "application/json") {
    this.status = status;
    this.responseText = text;
    this.response = this.responseType === "json" ? JSON.parse(text) : text;
    this.responseHeaders["content-type"] = contentType;
    this.listeners.loadend();
  }
}

let posted;

async function loadRecorder() {
  vi.resetModules();
  await import("../src/scripts/endpoint-recorder.js");
}

function flush() {
  return new Promise((resolveFlush) => setTimeout(resolveFlush, 0));
}

beforeEach(() => {
  createContentPageDOM({ url: "https://app.example.test/pagina" });
  posted = [];
  window.XMLHttpRequest = FakeXhr;
  window.postMessage = vi.fn((data, targetOrigin) => posted.push({ data, targetOrigin }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("endpoint-recorder (mundo MAIN)", () => {
  it("captura fetch com headers, corpo e caminho do token sem enviar o valor", async () => {
    const pageFetch = vi.fn(async () => new Response(JSON.stringify({ data: { accessToken: "segredo-de-verdade-123" } }), {
      status: 201,
      headers: { "content-type": "application/json" }
    }));
    window.fetch = pageFetch;
    await loadRecorder();

    const response = await window.fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer abc" },
      body: '{"email":"qa@teste.com"}'
    });
    await flush();

    expect(response.status).toBe(201);
    expect(pageFetch).toHaveBeenCalledWith("/api/login", expect.objectContaining({ method: "POST" }));
    expect(posted).toHaveLength(1);
    expect(posted[0].targetOrigin).toBe("https://app.example.test");
    expect(posted[0].data.source).toBe(SOURCE);
    expect(posted[0].data.request).toMatchObject({
      type: "fetch",
      method: "POST",
      url: "https://app.example.test/api/login",
      headers: [["content-type", "application/json"], ["authorization", "Bearer abc"]],
      body: '{"email":"qa@teste.com"}',
      status: 201,
      responseContentType: "application/json",
      tokenPaths: ["data.accessToken"]
    });
    expect(JSON.stringify(posted[0].data)).not.toContain("segredo-de-verdade-123");
  });

  it("lê método, headers e corpo de um Request e registra falha de rede com status 0", async () => {
    window.fetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await loadRecorder();

    const request = new Request("https://api.outra.test/itens", { method: "PUT", headers: { "X-Trace": "1" }, body: "a=1" });
    await expect(window.fetch(request)).rejects.toThrow("Failed to fetch");
    await flush();

    expect(posted[0].data.request).toMatchObject({
      method: "PUT",
      url: "https://api.outra.test/itens",
      body: "a=1",
      status: 0,
      tokenPaths: []
    });
    expect(posted[0].data.request.headers).toContainEqual(["x-trace", "1"]);
  });

  it("serializa URLSearchParams, FormData com arquivo e corpo binário", async () => {
    window.fetch = vi.fn(async () => new Response("ok", { status: 200, headers: { "content-type": "text/plain" } }));
    await loadRecorder();

    await window.fetch("/form", { method: "POST", body: new URLSearchParams({ a: "1", b: "2" }) });
    const form = new window.FormData();
    form.append("nome", "Ana");
    form.append("foto", new window.File(["x"], "rosto.png"));
    await window.fetch("/upload", { method: "POST", body: form });
    await window.fetch("/bin", { method: "POST", body: new Uint8Array([1, 2, 3]) });
    await flush();

    expect(posted[0].data.request.body).toBe("a=1&b=2");
    expect(posted[0].data.request.headers).toContainEqual(["content-type", "application/x-www-form-urlencoded;charset=UTF-8"]);
    expect(posted[1].data.request.formData).toEqual([
      { key: "nome", value: "Ana", type: "text" },
      { key: "foto", value: "rosto.png", type: "file" }
    ]);
    expect(posted[2].data.request.body).toBe("[binário: 3 bytes]");
  });

  it("corta corpos grandes antes de enviar ao content script", async () => {
    window.fetch = vi.fn(async () => new Response(null, { status: 204 }));
    await loadRecorder();
    await window.fetch("/grande", { method: "POST", body: "x".repeat(70000) });
    await flush();
    expect(posted[0].data.request.body).toHaveLength(16384);
    expect(posted[0].data.request.bodyTruncated).toBe(true);
  });

  it("captura XHR com headers definidos pela página e token em resposta texto", async () => {
    await loadRecorder();
    const xhr = new window.XMLHttpRequest();
    xhr.open("post", "/api/session");
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.send('{"senha":"1"}');
    expect(xhr.sentBody).toBe('{"senha":"1"}');
    xhr.respond(200, JSON.stringify({ token: "abcdefghijk" }));

    expect(posted[0].data.request).toMatchObject({
      type: "xhr",
      method: "post",
      url: "https://app.example.test/api/session",
      headers: [["Content-Type", "application/json"]],
      body: '{"senha":"1"}',
      status: 200,
      tokenPaths: ["token"]
    });
  });

  it("envia a estrutura da resposta e nenhum valor dela, em fetch e XHR", async () => {
    const answer = { cliente: { nome: "CANARIO-NOME", cpf: "529.982.247-25" }, saldos: { "maria@canario.com": 77123 } };
    const expected = {
      types: ["object"],
      props: [
        ["cliente", { types: ["object"], props: [["nome", { types: ["string"] }], ["cpf", { types: ["string"] }]] }],
        ["saldos", { types: ["object"], props: [], extra: { types: ["integer"] } }]
      ]
    };
    window.fetch = vi.fn(async () => new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } }));
    await loadRecorder();
    await expect((await window.fetch("/a")).json()).resolves.toEqual(answer);
    ["", "json"].forEach((responseType) => {
      const xhr = new window.XMLHttpRequest();
      xhr.responseType = responseType;
      xhr.open("GET", "/b");
      xhr.send();
      xhr.respond(200, JSON.stringify(answer));
    });
    await vi.waitFor(() => expect(posted).toHaveLength(3));
    posted.forEach(({ data }) => expect(data.request.responseShape).toEqual(expected));
    expect(JSON.stringify(posted)).not.toMatch(/CANARIO|canario|529|77123/);
  });

  it("resposta grande demais, vazia ou JSON inválido vai sem estrutura", async () => {
    const bodies = [JSON.stringify({ a: "x".repeat(1024 * 1024) }), "", "{quebrado"];
    let next = 0;
    window.fetch = vi.fn(async () => new Response(bodies[next++], { status: 200, headers: { "content-type": "application/json" } }));
    await loadRecorder();
    for (const _body of bodies) await window.fetch("/a");
    await vi.waitFor(() => expect(posted).toHaveLength(3));
    expect(posted.map(({ data }) => data.request.responseShape)).toEqual([null, null, null]);
  });

  it("lê token de XHR com responseType json e ignora resposta que não é JSON", async () => {
    await loadRecorder();
    const json = new window.XMLHttpRequest();
    json.responseType = "json";
    json.open("GET", "https://api.example.test/me");
    json.send();
    json.respond(200, JSON.stringify({ auth: { jwt: "123456789" } }));

    const html = new window.XMLHttpRequest();
    html.open("GET", "/pagina");
    html.send();
    html.respond(200, "<p>token</p>", "text/html");

    expect(posted[0].data.request.tokenPaths).toEqual(["auth.jwt"]);
    expect(posted[1].data.request.tokenPaths).toEqual([]);
  });

  it("campo de token dentro de mapa ou de chave que é um dado não sai da página", async () => {
    const T = "segredo-de-verdade-123";
    const bodies = [
      { users: { "f47ac10b-58cc-4372-a567-0e02b2c3d479": { token: T } } },
      { t: { cpf_52998224725: { access_token: T } } },
      { t: { "ana@pessoa.com": { token: T } } },
      { t: { ana: { token: T }, bia: { token: T }, caio: { token: T } } },
      { data: { accessToken: T } }
    ];
    let next = 0;
    window.fetch = vi.fn(async () => new Response(JSON.stringify(bodies[next++]), { headers: { "content-type": "application/json" } }));
    await loadRecorder();
    for (const _body of bodies) await window.fetch("/x");
    await vi.waitFor(() => expect(posted).toHaveLength(bodies.length));
    expect(posted.map(({ data }) => data.request.tokenPaths)).toEqual([[], [], [], [], ["data.accessToken"]]);
  });

  describe("leitura da resposta sem prender a conexão", () => {
    // Resposta em pedaços: grava quantos foram pedidos e se a origem foi cancelada.
    function streamed(contentType, { chunk = '{"a":1}', end = false } = {}) {
      const state = { pulled: 0, cancelled: false };
      const stream = new ReadableStream({
        pull(controller) {
          state.pulled += 1;
          controller.enqueue(new TextEncoder().encode(chunk));
          if (end) controller.close();
          else return new Promise((done) => setTimeout(done, 1));
        },
        cancel() {
          state.cancelled = true;
        }
      });
      window.fetch = vi.fn(async () => new Response(stream, { headers: { "content-type": contentType } }));
      return state;
    }

    it.each(["application/x-ndjson", "application/json-seq", "text/event-stream", "application/stream+json-lines"])("não lê %s", async (contentType) => {
      const state = streamed(contentType);
      await loadRecorder();
      const response = await window.fetch("/x");
      await vi.waitFor(() => expect(posted).toHaveLength(1));
      expect(posted[0].data.request.responseShape).toBeNull();
      await response.body.cancel();
      expect(state.cancelled).toBe(true);
    });

    it.each(["application/json; charset=utf-8", "application/problem+json", "application/vnd.api+json"])("lê %s", async (contentType) => {
      streamed(contentType, { end: true });
      await loadRecorder();
      const response = await window.fetch("/x");
      expect(await response.json()).toEqual({ a: 1 });
      await vi.waitFor(() => expect(posted).toHaveLength(1));
      expect(posted[0].data.request.responseShape.props).toEqual([["a", { types: ["integer"] }]]);
    });

    it("para de ler em 1 MB e a página continua recebendo o resto", async () => {
      const state = streamed("application/json", { chunk: "x".repeat(300 * 1024) });
      await loadRecorder();
      const response = await window.fetch("/x");
      await vi.waitFor(() => expect(posted).toHaveLength(1));
      expect(posted[0].data.request.responseShape).toBeNull();
      expect(state.pulled).toBeLessThan(10);
      const reader = response.body.getReader();
      for (let index = 0; index < 8; index += 1) expect((await reader.read()).done).toBe(false);
      await reader.cancel();
      expect(state.cancelled).toBe(true);
    });

    it.each([
      ["response.body.cancel()", (response) => response.body.cancel()],
      ["reader.cancel()", (response) => response.body.getReader().cancel()]
    ])("a página cancela com %s e a conexão é solta", async (_name, cancel) => {
      const state = streamed("application/json", { chunk: " " });
      await loadRecorder();
      await cancel(await window.fetch("/x"));
      expect(state.cancelled).toBe(true);
      await vi.waitFor(() => expect(posted).toHaveLength(1));
    });

    it("resposta que nunca termina é largada depois do prazo", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const state = { cancelled: false };
        window.fetch = vi.fn(async () => new Response(new ReadableStream({ cancel() { state.cancelled = true; } }), { headers: { "content-type": "application/json" } }));
        await loadRecorder();
        const response = await window.fetch("/x");
        await vi.advanceTimersByTimeAsync(10001);
        expect(posted).toHaveLength(1);
        await response.body.cancel();
        expect(state.cancelled).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("não instala duas vezes na mesma página", async () => {
    const pageFetch = vi.fn(async () => new Response("", { status: 200 }));
    window.fetch = pageFetch;
    await loadRecorder();
    await loadRecorder();
    await window.fetch("/uma");
    await flush();
    expect(posted).toHaveLength(1);
  });

  it("a mensagem usa o mesmo identificador que o content script coletor espera", () => {
    const recorder = readFileSync(resolve("src/scripts/endpoint-recorder.js"), "utf8");
    const collector = readFileSync(resolve("src/scripts/endpoint-collector.js"), "utf8");
    expect(recorder).toContain(`"${SOURCE}"`);
    expect(collector).toContain(`"${SOURCE}"`);
  });
});
