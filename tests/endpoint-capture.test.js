import { describe, expect, it } from "vitest";
import {
  BODY_LIMIT,
  applyCredentialMode,
  buildCurl,
  filterRequests,
  groupRequests,
  normalizePath,
  sanitizeCapturedRequest
} from "../src/scripts/domain/endpoint-capture.js";

function raw(overrides = {}) {
  return {
    type: "fetch",
    method: "GET",
    url: "https://api.example.test/users?page=1",
    headers: [["Accept", "application/json"]],
    body: null,
    status: 200,
    durationMs: 120,
    responseContentType: "application/json",
    tokenPaths: [],
    ...overrides
  };
}

function record(overrides = {}) {
  return sanitizeCapturedRequest(raw(overrides));
}

describe("sanitizeCapturedRequest", () => {
  it("rejeita formatos inválidos vindos da página", () => {
    expect(sanitizeCapturedRequest(null)).toBeNull();
    expect(sanitizeCapturedRequest("GET /")).toBeNull();
    expect(record({ method: "HACK" })).toBeNull();
    expect(record({ url: "javascript:alert(1)" })).toBeNull();
    expect(record({ url: "/relativa" })).toBeNull();
    expect(record({ url: 42 })).toBeNull();
    expect(record({ type: "img" })).toBeNull();
    expect(record({ headers: "x" })).toBeNull();
    expect(record({ headers: [["só-nome"]] })).toBeNull();
    expect(record({ body: { objeto: true } })).toBeNull();
    expect(record({ url: `https://a.test/${"x".repeat(9000)}` })).toBeNull();
  });

  it("mantém os dados úteis, normaliza o método e descarta números inválidos", () => {
    const result = record({
      method: "post",
      body: '{"nome":"Ana"}',
      headers: [["Content-Type", "application/json"]],
      status: "x",
      durationMs: -5
    });
    expect(result).toMatchObject({
      type: "fetch",
      method: "POST",
      url: "https://api.example.test/users?page=1",
      status: 0,
      durationMs: 0,
      bodyMode: "json",
      bodyTruncated: false
    });
    expect(JSON.parse(result.body)).toEqual({ nome: "Ana" });
    expect(result.sensitive).toEqual([]);
  });

  it("mascara Authorization, Cookie, X-Api-Key e headers com token sem guardar o valor", () => {
    const result = record({
      headers: [
        ["Authorization", "Bearer eyJhbGciOi.segredo.real"],
        ["Cookie", "sessao=abc123"],
        ["X-Api-Key", "chave-secreta"],
        ["X-CSRF-Token", "csrf-real"],
        ["Accept", "application/json"]
      ]
    });
    const headers = Object.fromEntries(result.headers);
    expect(headers.Authorization).toBe("Bearer {{authToken}}");
    expect(headers.Cookie).toBe("{{cookie}}");
    expect(headers["X-Api-Key"]).toBe("{{apiKey}}");
    expect(headers["X-CSRF-Token"]).toBe("{{xCsrfToken}}");
    expect(headers.Accept).toBe("application/json");
    expect(JSON.stringify(result)).not.toMatch(/segredo|abc123|chave-secreta|csrf-real/);
    expect(result.sensitive.map((item) => item.variable)).toEqual(["authToken", "cookie", "apiKey", "xCsrfToken"]);
  });

  it("mascara Set-Cookie e Proxy-Authorization", () => {
    const result = record({ headers: [["Set-Cookie", "sid=real-cookie"], ["Proxy-Authorization", "Basic cHJveHk="]] });
    expect(result.headers).toEqual([["Set-Cookie", "{{setCookie}}"], ["Proxy-Authorization", "{{proxyAuthorization}}"]]);
    expect(JSON.stringify(result)).not.toMatch(/real-cookie|cHJveHk/);
  });

  it("usa variáveis próprias para Basic e para Authorization sem esquema", () => {
    expect(record({ headers: [["authorization", "Basic dXNlcjpzZW5oYQ=="]] }).headers[0][1]).toBe("Basic {{basicAuth}}");
    expect(record({ headers: [["Authorization", "tokencru"]] }).headers[0][1]).toBe("{{authorization}}");
  });

  it("mascara tokens da query string e remove usuário/senha e fragmento da URL", () => {
    const result = record({ url: "https://user:pass@api.example.test/busca?q=carro&access_token=real123&apiKey=k#topo" });
    expect(result.url).toBe("https://api.example.test/busca?q=carro&access_token={{accessToken}}&apiKey={{apiKey}}");
    expect(result.sensitive).toEqual([
      { location: "query", name: "access_token", variable: "accessToken" },
      { location: "query", name: "apiKey", variable: "apiKey" }
    ]);
  });

  it("mascara senha e tokens no corpo JSON, inclusive aninhados", () => {
    const result = record({
      method: "POST",
      headers: [["Content-Type", "application/json; charset=utf-8"]],
      body: JSON.stringify({ email: "qa@teste.com", password: "123456", meta: { refresh_token: "r-real" }, itens: [{ senha: "x" }] })
    });
    expect(JSON.parse(result.body)).toEqual({
      email: "qa@teste.com",
      password: "{{password}}",
      meta: { refresh_token: "{{refreshToken}}" },
      itens: [{ senha: "{{senha}}" }]
    });
    expect(result.sensitive.filter((item) => item.location === "body").map((item) => item.name))
      .toEqual(["password", "refresh_token", "senha"]);
  });

  it("mascara campos sensíveis em corpo urlencoded", () => {
    const result = record({
      method: "POST",
      headers: [["Content-Type", "application/x-www-form-urlencoded"]],
      body: "username=ana&password=segredo&client_secret=cs"
    });
    expect(result.bodyMode).toBe("urlencoded");
    expect(result.body).toBe("username=ana&password={{password}}&client_secret={{clientSecret}}");
  });

  it("mascara campos sensíveis em multipart e mantém o nome dos arquivos", () => {
    const result = record({
      method: "POST",
      body: null,
      formData: [
        { key: "nome", value: "Ana", type: "text" },
        { key: "senha", value: "123", type: "text" },
        { key: "foto", value: "rosto.png", type: "file" }
      ]
    });
    expect(result.bodyMode).toBe("formdata");
    expect(result.formData).toEqual([
      { key: "nome", value: "Ana", type: "text" },
      { key: "senha", value: "{{senha}}", type: "text" },
      { key: "foto", value: "rosto.png", type: "file" }
    ]);
  });

  it("corta o corpo grande e marca como truncado", () => {
    const result = record({ method: "POST", body: "a".repeat(BODY_LIMIT + 10) });
    expect(result.body).toHaveLength(BODY_LIMIT);
    expect(result.bodyTruncated).toBe(true);
    expect(result.bodyMode).toBe("text");
  });

  it("guarda só caminhos de token válidos da resposta, nunca valores", () => {
    const result = record({ tokenPaths: ["data.accessToken", "x; alert(1)", 5, "token"] });
    expect(result.tokenPaths).toEqual(["data.accessToken", "token"]);
  });
});

describe("normalizePath", () => {
  it("troca segmentos dinâmicos por variáveis com nome do recurso", () => {
    expect(normalizePath("/api/users/123/orders/550e8400-e29b-41d4-a716-446655440000")).toEqual({
      template: "/api/users/:userId/orders/:orderId",
      variables: [
        { key: "userId", value: "123" },
        { key: "orderId", value: "550e8400-e29b-41d4-a716-446655440000" }
      ]
    });
  });

  it("reconhece hashes e ids longos e evita nomes repetidos", () => {
    expect(normalizePath("/5f1d7c2e9b3a4c6d8e0f1a2b/7/8").template).toBe("/:id/:id2/:id3");
    expect(normalizePath("/files/abc123def456ghi789jkl012").template).toBe("/files/:fileId");
    expect(normalizePath("/status").template).toBe("/status");
    expect(normalizePath("/").template).toBe("/");
  });
});

describe("filterRequests", () => {
  const list = [
    record({ url: "https://app.example.test/api/users" }),
    record({ url: "https://app.example.test/static/app.js" }),
    record({ url: "https://www.google-analytics.com/g/collect?v=2" }),
    record({ url: "https://api.outra.test/v1/itens" })
  ];

  it("ignora arquivos estáticos e analytics por padrão", () => {
    expect(filterRequests(list).map((item) => item.url)).toEqual([
      "https://app.example.test/api/users",
      "https://api.outra.test/v1/itens"
    ]);
  });

  it("pode manter tudo ou só o domínio da página", () => {
    expect(filterRequests(list, { ignoreStatic: false, ignoreAnalytics: false })).toHaveLength(4);
    expect(filterRequests(list, { sameOriginOnly: true, origin: "https://app.example.test" }).map((item) => item.url))
      .toEqual(["https://app.example.test/api/users"]);
  });
});

describe("groupRequests", () => {
  it("agrupa a mesma chamada com ids diferentes e conta as repetições", () => {
    const groups = groupRequests([
      record({ id: "a", url: "https://api.example.test/users/1" }),
      record({ id: "b", url: "https://api.example.test/users/2?x=1" }),
      record({ id: "c", method: "DELETE", url: "https://api.example.test/users/2" }),
      record({ id: "d", url: "https://aaa.test/ping" })
    ].map((item, index) => ({ ...item, id: String(index) })));
    expect(groups.map((group) => [group.method, group.host, group.pathTemplate, group.count])).toEqual([
      ["GET", "aaa.test", "/ping", 1],
      ["GET", "api.example.test", "/users/:userId", 2],
      ["DELETE", "api.example.test", "/users/:userId", 1]
    ]);
    expect(groups[1].ids).toEqual(["0", "1"]);
    expect(groups[1].sample.url).toBe("https://api.example.test/users/1");
    expect(groups[1].pathVariables).toEqual([{ key: "userId", value: "1" }]);
  });

  it("usa a amostra mais recente que tem token na resposta", () => {
    const groups = groupRequests([
      { ...record({ method: "POST", url: "https://a.test/login" }), id: "1" },
      { ...record({ method: "POST", url: "https://a.test/login", tokenPaths: ["token"] }), id: "2" }
    ]);
    expect(groups[0].sample.tokenPaths).toEqual(["token"]);
  });
});

describe("applyCredentialMode", () => {
  const masked = record({
    method: "POST",
    url: "https://a.test/login?token=abc&q=1",
    headers: [["Authorization", "Bearer x"], ["Accept", "*/*"], ["Content-Type", "application/json"]],
    body: '{"user":"ana","password":"p"}'
  });

  it("mantém os placeholders no modo mascarar", () => {
    expect(applyCredentialMode(masked, "mask")).toEqual(masked);
  });

  it("remove headers e parâmetros sensíveis e esvazia campos do corpo no modo remover", () => {
    const removed = applyCredentialMode(masked, "remove");
    expect(removed.headers).toEqual([["Accept", "*/*"], ["Content-Type", "application/json"]]);
    expect(removed.url).toBe("https://a.test/login?q=1");
    expect(JSON.parse(removed.body)).toEqual({ user: "ana", password: "" });
    expect(masked.headers).toHaveLength(3);
  });

  it("remove campos sensíveis de urlencoded e multipart", () => {
    const form = record({ method: "POST", headers: [["Content-Type", "application/x-www-form-urlencoded"]], body: "a=1&password=x" });
    expect(applyCredentialMode(form, "remove").body).toBe("a=1&password=");
    const multipart = record({ method: "POST", formData: [{ key: "senha", value: "1", type: "text" }] });
    expect(applyCredentialMode(multipart, "remove").formData).toEqual([{ key: "senha", value: "", type: "text" }]);
  });
});

describe("buildCurl", () => {
  it("monta o cURL com método, headers e corpo escapados", () => {
    const curl = buildCurl(record({
      method: "POST",
      url: "https://api.example.test/items?q=it's",
      headers: [["Content-Type", "application/json"], ["Authorization", "Bearer x"]],
      body: `{"nome":"D'Ávila"}`
    }));
    expect(curl).toBe([
      "curl -X POST 'https://api.example.test/items?q=it%27s'",
      "  -H 'Content-Type: application/json'",
      "  -H 'Authorization: Bearer {{authToken}}'",
      `  --data-raw '{"nome":"D'\\''Ávila"}'`
    ].join(" \\\n"));
  });

  it("omite -X no GET e aplica o modo remover", () => {
    const curl = buildCurl(record({ headers: [["Cookie", "a=1"]] }), "remove");
    expect(curl).toBe("curl 'https://api.example.test/users?page=1'");
  });

  it("usa --form-string nos campos de texto (o curl leria @arquivo e <arquivo em --form) e --form nos arquivos", () => {
    const curl = buildCurl(record({ method: "POST", formData: [{ key: "a", value: "@/etc/passwd", type: "text" }, { key: "f", value: "x.png", type: "file" }] }));
    expect(curl).toContain("--form-string 'a=@/etc/passwd'");
    expect(curl).toContain("--form 'f=@x.png'");
  });

  it("liga --globoff quando a URL tem {{variável}} ou colchetes, para o curl não tratar como glob", () => {
    const masked = buildCurl(record({ url: "https://api.example.test/busca?token=abc" }));
    expect(masked.split(" \\\n")[0]).toBe("curl --globoff 'https://api.example.test/busca?token={{token}}'");
    const plain = buildCurl(record({ url: "https://api.example.test/busca?q=1", headers: [] }));
    expect(plain).toBe("curl 'https://api.example.test/busca?q=1'");
  });

  it("escapa aspas simples, $, crases e quebras de linha sem deixar o shell interpretar", () => {
    const curl = buildCurl(record({ method: "POST", url: "https://api.example.test/x", headers: [], body: "a'b $(rm -rf /) `id`\nfim" }));
    expect(curl).toBe("curl -X POST 'https://api.example.test/x' \\\n  --data-raw 'a'\\''b $(rm -rf /) `id`\nfim'");
  });
});
