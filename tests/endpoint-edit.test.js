import { describe, expect, it } from "vitest";
import { BODY_LIMIT, buildCurl, groupRequests, sanitizeCapturedRequest } from "../src/scripts/domain/endpoint-capture.js";
import {
  applyEndpointEdits,
  buildEditedRequest,
  cleanEndpointDocs,
  ENDPOINT_DESCRIPTION_LIMIT,
  ENDPOINT_EDIT_PREFIX,
  ENDPOINT_NAME_LIMIT
} from "../src/scripts/domain/endpoint-edit.js";

let nextId = 0;
function captured(overrides) {
  nextId += 1;
  return {
    ...sanitizeCapturedRequest({ type: "fetch", method: "GET", headers: [], status: 200, durationMs: 120, tokenPaths: [], ...overrides }),
    id: String(nextId),
    capturedAt: nextId
  };
}

describe("buildEditedRequest", () => {
  const sample = captured({ method: "POST", url: "https://app.test/api/login", headers: [["Content-Type", "application/json"]], body: '{"email":"a@b.c","password":"x"}' });

  it("aceita o cURL editado e devolve a requisição no formato da captura", () => {
    const result = buildEditedRequest(`curl -X PUT 'https://app.test/api/login?v=2' -H 'Content-Type: application/json' -H 'X-Trace: 1' --data-raw '{"email":"novo@b.c","password":"{{password}}"}'`, sample);
    expect(result).toEqual({
      ok: true,
      masked: [],
      request: {
        method: "PUT",
        url: "https://app.test/api/login?v=2",
        headers: [["Content-Type", "application/json"], ["X-Trace", "1"]],
        body: '{"email":"novo@b.c","password":"{{password}}"}',
        bodyMode: "json",
        bodyTruncated: false,
        formData: null,
        sensitive: [{ location: "body", name: "password", variable: "password" }]
      }
    });
  });

  it("mascara como na captura o que parece segredo e lista o que foi trocado", () => {
    const result = buildEditedRequest([
      "curl 'https://app.test/api/x?token=abc123&page=1'",
      "-H 'Authorization: Bearer eyJ.real.jwt'",
      "-H 'Cookie: sid=real'",
      "-H 'X-Api-Key: chave-real'",
      "-H 'Content-Type: application/json'",
      `--data-raw '{"senha":"segredo","nome":"Ana"}'`
    ].join(" "), sample);
    expect(result.ok).toBe(true);
    expect(result.request.url).toBe("https://app.test/api/x?token={{token}}&page=1");
    expect(result.request.headers).toEqual([
      ["Authorization", "Bearer {{authToken}}"],
      ["Cookie", "{{cookie}}"],
      ["X-Api-Key", "{{apiKey}}"],
      ["Content-Type", "application/json"]
    ]);
    expect(result.request.body).toBe('{"senha":"{{senha}}","nome":"Ana"}');
    expect(result.masked.map((item) => `${item.location}:${item.name}→${item.variable}`)).toEqual([
      "query:token→token",
      "header:Authorization→authToken",
      "header:Cookie→cookie",
      "header:X-Api-Key→apiKey",
      "body:senha→senha"
    ]);
    expect(JSON.stringify(result)).not.toMatch(/abc123|eyJ|sid=real|chave-real|segredo/);
  });

  it("mantém credenciais já escritas como {{variável}}, com o nome escolhido pelo usuário", () => {
    const result = buildEditedRequest("curl --globoff 'https://app.test/api/users/{{userId}}' -H 'Authorization: Bearer {{meuToken}}' -u 'qa:x'", sample);
    expect(result.ok).toBe(true);
    expect(result.request.url).toBe("https://app.test/api/users/{{userId}}");
    expect(result.request.headers).toEqual([["Authorization", "Bearer {{meuToken}}"], ["Authorization", "Basic {{basicAuth}}"]]);
    expect(result.request.sensitive.map((item) => item.variable)).toEqual(["meuToken", "basicAuth"]);
    expect(result.masked.map((item) => item.variable)).toEqual(["basicAuth"]);
  });

  it("mascara campos sensíveis de formulário e urlencoded", () => {
    const form = buildEditedRequest("curl https://app.test/up --form-string 'token=real' --form 'arquivo=@a.png' --form-string 'nome=Ana'", sample);
    expect(form.request.formData).toEqual([
      { key: "token", value: "{{token}}", type: "text" },
      { key: "arquivo", value: "a.png", type: "file" },
      { key: "nome", value: "Ana", type: "text" }
    ]);
    const urlencoded = buildEditedRequest("curl https://app.test/f -H 'Content-Type: application/x-www-form-urlencoded' -d 'password=real&a=1'", sample);
    expect(urlencoded.request.body).toBe("password={{password}}&a=1");
    expect(urlencoded.request.bodyMode).toBe("urlencoded");
  });

  it("recusa cURL inválido, método não suportado e corpo acima do limite", () => {
    expect(buildEditedRequest("curl -H 'A: 1'", sample)).toEqual({ ok: false, error: "O cURL está sem URL." });
    expect(buildEditedRequest("curl -X TRACE https://app.test", sample).error).toMatch(/Método TRACE não suportado/);
    expect(buildEditedRequest(`curl https://app.test --data-raw '${"x".repeat(BODY_LIMIT + 1)}'`, sample).error).toMatch(/16 KB/);
  });

  it("mantém a marca de corpo cortado só se o corpo não mudou", () => {
    const truncated = captured({ method: "POST", url: "https://app.test/up", body: "y".repeat(BODY_LIMIT + 10) });
    expect(buildEditedRequest(buildCurl(truncated), truncated).request.bodyTruncated).toBe(true);
    expect(buildEditedRequest("curl https://app.test/up --data-raw 'curto'", truncated).request.bodyTruncated).toBe(false);
  });
});

describe("applyEndpointEdits", () => {
  const requests = [
    captured({ url: "https://app.test/api/users/42", headers: [["Accept", "application/json"]] }),
    captured({ url: "https://app.test/api/users/7" }),
    captured({ method: "POST", url: "https://app.test/api/orders", tokenPaths: ["token"] })
  ];
  const groups = groupRequests(requests);

  it("sem edição devolve os grupos como estão", () => {
    expect(applyEndpointEdits(groups, {})).toEqual(groups);
  });

  it("troca a amostra do grupo pela versão editada e recalcula método, origem e path", () => {
    const usersKey = groups.find((group) => group.pathTemplate === "/api/users/:userId").key;
    const edited = buildEditedRequest("curl -X PATCH 'https://api.nova.test:8443/v2/clientes/99?x=1' -H 'X-Novo: 1'", groups[0].sample).request;
    const result = applyEndpointEdits(groups, { [usersKey]: { request: edited } });
    const group = result.find((item) => item.key === usersKey);
    expect(group).toMatchObject({
      key: usersKey,
      edited: true,
      method: "PATCH",
      origin: "https://api.nova.test:8443",
      host: "api.nova.test:8443",
      pathTemplate: "/v2/clientes/:clienteId",
      pathVariables: [{ key: "clienteId", value: "99" }],
      count: 2,
      ids: requests.slice(0, 2).map((request) => request.id)
    });
    expect(group.sample).toMatchObject({ method: "PATCH", url: "https://api.nova.test:8443/v2/clientes/99?x=1", headers: [["X-Novo", "1"]], status: 200, durationMs: 120 });
    // A ordem da lista não muda com a edição.
    expect(result.map((item) => item.key)).toEqual(groups.map((item) => item.key));
  });

  it("preserva os dados da captura que não estão no cURL (status, tempo, token da resposta)", () => {
    const ordersKey = groups.find((group) => group.pathTemplate === "/api/orders").key;
    const edited = buildEditedRequest("curl -X POST https://app.test/api/orders -d 'a=1'", groups[0].sample).request;
    const group = applyEndpointEdits(groups, { [ordersKey]: { request: edited } }).find((item) => item.key === ordersKey);
    expect(group.sample.tokenPaths).toEqual(["token"]);
    expect(group.sample.body).toBe("a=1");
  });

  it("{{variável}} no path vira segmento literal do template", () => {
    const key = groups[0].key;
    const edited = buildEditedRequest("curl --globoff 'https://app.test/api/users/{{userId}}'", groups[0].sample).request;
    const group = applyEndpointEdits(groups, { [key]: { request: edited } })[0];
    expect(group.pathTemplate).toBe("/api/users/{{userId}}");
    expect(group.pathVariables).toEqual([]);
  });

  it("ignora edição corrompida (URL inválida)", () => {
    const key = groups[0].key;
    expect(applyEndpointEdits(groups, { [key]: { request: { url: "nada" } } })[0]).toBe(groups[0]);
  });

  it("usa um prefixo próprio no storage.session", () => {
    expect(ENDPOINT_EDIT_PREFIX).toBe("fakedata-endpoint-edit:");
  });
});

describe("nome e descrição do endpoint", () => {
  const [group] = groupRequests([{ ...sanitizeCapturedRequest({ type: "fetch", method: "GET", url: "https://x.test/a" }), id: "1" }]);

  it("valem com e sem edição do cURL", () => {
    expect(applyEndpointEdits([group], { [group.key]: { name: "Listar", description: "Lista tudo." } })[0]).toEqual({ ...group, name: "Listar", description: "Lista tudo." });
    const { request } = buildEditedRequest("curl -X PUT https://x.test/b", group.sample);
    expect(applyEndpointEdits([group], { [group.key]: { request, name: "Trocar" } })[0]).toMatchObject({ method: "PUT", pathTemplate: "/b", name: "Trocar", description: "", edited: true });
  });

  it("tira caracteres de controle, junta o nome numa linha e respeita os limites", () => {
    expect(cleanEndpointDocs({ name: "  Lista\nde\tpedidos ", description: "um\r\ndois\u0000\u202e" })).toEqual({ name: "Lista de pedidos", description: "um\ndois", masked: false });
    const long = cleanEndpointDocs({ name: "n".repeat(500), description: "d".repeat(9000) });
    expect([long.name.length, long.description.length]).toEqual([ENDPOINT_NAME_LIMIT, ENDPOINT_DESCRIPTION_LIMIT]);
    expect(cleanEndpointDocs()).toEqual({ name: "", description: "", masked: false });
  });

  it("tira credencial colada na descrição, mas mantém a variável", () => {
    const { description, masked } = cleanEndpointDocs({ description: "Use Bearer abc123def456 ou eyJhbGciOi.eyJzdWIi.assinatura. Certo: Bearer {{authToken}}" });
    expect(masked).toBe(true);
    expect(description).toBe("Use Bearer [credencial removida] ou [credencial removida]. Certo: Bearer {{authToken}}");
  });
});
