// Credencial e dado pessoal onde não deveriam estar: nome de campo do token, texto digitado
// pela pessoa e caminho da URL.
import { describe, expect, it } from "vitest";
import { call, options } from "./helpers/endpoint-sample.js";
import { buildCurl, groupRequests, sanitizeCapturedRequest } from "../src/scripts/domain/endpoint-capture.js";
import { cleanEndpointDocs } from "../src/scripts/domain/endpoint-edit.js";
import { buildApiDocs } from "../src/scripts/domain/endpoint-docs.js";
import { endpointExports } from "../src/scripts/ui/endpoint-exports.js";

const REMOVED = "[credencial removida]";
const clean = (description) => cleanEndpointDocs({ description });

describe("caminho do campo de token (tokenPaths)", () => {
  const paths = (tokenPaths) => sanitizeCapturedRequest({ type: "fetch", method: "GET", url: "https://a.test/x", headers: [], tokenPaths }).tokenPaths;

  it("mensagem forjada com dado no caminho é descartada; data.accessToken fica", () => {
    expect(paths([
      "users.f47ac10b-58cc-4372-a567-0e02b2c3d479.token", "t.cpf_52998224725.access_token", "ana@pessoa.com.token",
      "u.cus_NffrFeUfNV2Hib.token", "data.accessToken"
    ])).toEqual(["data.accessToken"]);
  });

  it("um caminho com dado não tira a vaga de um caminho bom", () => {
    const forged = Array.from({ length: 5 }, (_, index) => `u.cpf_5299822472${index}.token`);
    expect(paths([...forged, "token"])).toEqual(["token"]);
  });
});

describe("credencial digitada no nome ou na descrição", () => {
  // Montadas em pedaços para o verificador de segredos do hook não confundir com as de verdade.
  const secret = "Segredo9Xyz";
  it.each([
    [`X-API-Key: ${secret}`, `X-API-Key: ${REMOVED}`],
    ["senha: x", `senha: ${REMOVED}`],
    ["senha: flamengo", `senha: ${REMOVED}`],
    ["senha=123456", `senha=${REMOVED}`],
    ["**senha:** `flamengo`", `**senha:** ${REMOVED}`],
    ["senha (homologação): flamengo", `senha (homologação): ${REMOVED}`],
    ["chave da API: flamengo", `chave da API: ${REMOVED}`],
    [`Cookie: session=${secret}; tema=escuro\nfim`, `Cookie: ${REMOVED}\nfim`],
    [`Set-Cookie: sid=${secret}; Path=/`, `Set-Cookie: ${REMOVED}`],
    [`Authorization: Bearer "${secret}"`, `Authorization: ${REMOVED}`],
    [`Authorization: Custom ${secret}`, `Authorization: ${REMOVED}`],
    [`Authorization: Digest username="ana", response="${secret}"`, `Authorization: ${REMOVED}`],
    [`Authorization: Bearer ${secret}, depois chame /perfil`, `Authorization: ${REMOVED}, depois chame /perfil`],
    [`Proxy-Authorization: Basic ${secret}`, `Proxy-Authorization: ${REMOVED}`],
    [`-H 'X-Auth-Token: ${secret}'`, `-H 'X-Auth-Token: ${REMOVED}'`],
    [`{"password":"${secret}"}`, `{"password":${REMOVED}}`],
    [`{"password": "a\\"b c", "user": "ana"}`, `{"password": ${REMOVED}, "user": "ana"}`],
    ['{"senha":123456}', `{"senha":${REMOVED}}`],
    [`https://u:p@h.test/?token=x&pagina=2`, `https://${REMOVED}@h.test/?token=${REMOVED}&pagina=2`],
    ["https://h.test/a?user[password]=x#topo", `https://h.test/a?user[password]=${REMOVED}#topo`],
    ["Use Bearer 'abc'", `Use Bearer ${REMOVED}`],
    [`Use Bearer “${secret}”`, `Use Bearer ${REMOVED}`],
    [`Use Token ${secret}`, `Use Token ${REMOVED}`],
    ["curl -u ana:flamengo https://h.test", `curl -u ${REMOVED} https://h.test`],
    [`x ${"ghp" + "_"}${"aB3".repeat(12)} y`, `x ${REMOVED} y`],
    [`x ${"github" + "_pat_"}${"aB3".repeat(12)} y`, `x ${REMOVED} y`],
    [`x ${"sk" + "_live_"}${"aB3".repeat(8)} y`, `x ${REMOVED} y`],
    [`x ${"sk" + "-proj-"}${"aB3".repeat(8)} y`, `x ${REMOVED} y`],
    [`x ${"AK" + "IA"}${"ABCD".repeat(4)} y`, `x ${REMOVED} y`],
    [`x ${"xo" + "xb-"}${"123456789-".repeat(2)}ab y`, `x ${REMOVED} y`],
    ["a senha: obrigatória, token: flamengo", `a senha: obrigatória, token: ${REMOVED}`],
    [`{"Authorization":"Bearer ${secret}","a":1}`, `{"Authorization":${REMOVED},"a":1}`],
    [`{"Authorization": "Custom ${secret}"}`, `{"Authorization": ${REMOVED}}`],
    [`Cookie: "sid=${secret}"`, `Cookie: ${REMOVED}`],
    ["senha: {{senha}}flamengo", `senha: ${REMOVED}`],
    ["token: senha: flamengo", `token: senha: ${REMOVED}`]
  ])("retira %j", (text, expected) => {
    expect(clean(text)).toEqual({ name: "", description: expected, masked: true });
    // Aplicar de novo (na leitura do storage) não muda nada.
    expect(clean(expected)).toEqual({ name: "", description: expected, masked: false });
  });

  it("vale também para o nome", () => {
    expect(cleanEndpointDocs({ name: "Login senha=flamengo" })).toEqual({ name: `Login senha=${REMOVED}`, description: "", masked: true });
  });

  it("o corte no limite de tamanho não deixa parte da credencial", () => {
    const { description } = clean(`${"d ".repeat(990)}senha: ${secret.repeat(10)}`);
    expect(description).not.toContain("Segredo");
  });

  it.each([
    "a senha: obrigatória", "token: string", "senha: obrigatória, com 8 caracteres ou mais", '{"password":"string"}',
    "password (string): required", "token: string | null", "Token: gerado no login", "Authorization: Bearer do login",
    "Authorization: obrigatório", "Authorization: Bearer {{authToken}}", "Cookie: enviado pelo navegador", "senha: {{senha}}", "senha: {{ senha }}, depois", '{"Authorization":"Bearer {{authToken}}"}', "Authorization: Token {{authToken}}.",
    "https://h.test/?token={{token}}", "/reset?token=<token>", "senha: ****", "Autenticação: OAuth2 com JWT",
    "Basic authentication", "Token temporário do cadastro", "Bearer token", "Troca a senha e devolve o token.",
    "https://token.exemplo.test:8080/api", "key: nome do campo", "autores: lista", "status: ativo", "https://h.test/ana@pessoa.com"
  ])("mantém o texto comum %j", (text) => {
    expect(clean(text)).toEqual({ name: "", description: text, masked: false });
  });

  it("texto longo e hostil é tratado em tempo curto", () => {
    const start = performance.now();
    ["senha".repeat(2000), "a:".repeat(5000), "token: ".repeat(1500), "https://".repeat(1200), '"'.repeat(9000)].forEach(clean);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("credencial no caminho da URL", () => {
  const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJh";
  const urls = {
    reset: "https://app.exemplo.test/reset/Ab3dEf6hIj",
    jwt: `https://app.exemplo.test/entrar/${JWT}/fim`,
    convite: "https://app.exemplo.test/convite/AbCdEfGhIj",
    uuid: "https://app.exemplo.test/password-reset/f47ac10b-58cc-4372-a567-0e02b2c3d479"
  };

  it("vira variável já na captura, e o ambiente a deixa vazia e secreta", () => {
    expect(Object.values(urls).map((url) => call({ url }).url)).toEqual([
      "https://app.exemplo.test/reset/{{resetToken}}", "https://app.exemplo.test/entrar/{{entrarToken}}/fim",
      "https://app.exemplo.test/convite/{{conviteToken}}", "https://app.exemplo.test/password-reset/{{passwordResetToken}}"
    ]);
    expect(buildCurl(call({ url: urls.reset }))).toContain("/reset/{{resetToken}}'");
  });

  it("dois tokens no mesmo endpoint formam um grupo só e somem dos 6 formatos", async () => {
    const groups = groupRequests([call({ url: urls.reset }), call({ url: "https://app.exemplo.test/reset/Zz9yXw8vUt" }), ...[urls.jwt, urls.convite, urls.uuid].map((url) => call({ url }))]);
    expect(groups.find((group) => group.pathTemplate === "/reset/{{resetToken}}").count).toBe(2);
    for (const credentialMode of ["mask", "remove"]) {
      for (const build of Object.values(endpointExports)) {
        const { content } = build(groups, { ...options, credentialMode });
        const text = typeof content === "string" ? content : new TextDecoder().decode(content);
        expect(text).toContain("resetToken");
        expect(text).not.toMatch(/Ab3dEf6hIj|Zz9yXw8vUt|eyJ|AbCdEfGhIj|f47ac10b/);
      }
    }
  });

  it("id, slug e rota comum ficam como estavam", () => {
    ["/api/users/42", "/api/users/f47ac10b-58cc-4372-a567-0e02b2c3d479", "/api/token/refresh", "/reset/password", "/convites/42",
      "/verify/emailAddress", "/produtos/tenis-corrida-2024-edicao", "/api/v1.0/getUserByIdAndName", "/auth/oauth2callback"]
      .forEach((path) => expect(call({ url: `https://a.test${path}` })).toMatchObject({ url: `https://a.test${path}`, sensitive: [] }));
  });

  it("texto aleatório sem palavra que indique credencial vira {valor} nos documentos", () => {
    const docs = buildApiDocs(groupRequests([call({ url: "https://a.test/x/AbCdEfGhIjKlMn" })]), options);
    expect(docs.endpoints[0].path).toBe("/x/{valor}");
  });
});

describe("parâmetros demais", () => {
  it("500 chamadas com milhares de parâmetros são documentadas em pouco tempo e com teto", () => {
    const groups = groupRequests(Array.from({ length: 500 }, (_, index) =>
      call({ url: `https://a.test/x?${Array.from({ length: 1300 }, (_item, position) => `p${(index * 7 + position).toString(36).replace(/\d/g, "z")}`).join("&")}` })));
    const start = performance.now();
    const [endpoint] = buildApiDocs(groups, options).endpoints;
    expect(performance.now() - start).toBeLessThan(5000);
    expect(endpoint.query.length).toBeLessThanOrEqual(100);
  });

  it("avisa que a lista foi cortada", () => {
    const query = Array.from({ length: 150 }, (_, index) => `p${String.fromCharCode(97 + (index % 26), 97 + Math.floor(index / 26))}=1`).join("&");
    expect(buildApiDocs(groupRequests([call({ url: `https://a.test/x?${query}` })]), options).warnings.join()).toContain("100 primeiros");
  });
});
