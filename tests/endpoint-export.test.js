import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readZip } from "./helpers/zip-reader.js";
import { groupRequests, sanitizeCapturedRequest } from "../src/scripts/domain/endpoint-capture.js";
import { applyEndpointEdits, buildEditedRequest } from "../src/scripts/domain/endpoint-edit.js";
import {
  POSTMAN_SCHEMA_URL,
  buildBrunoFiles,
  buildEnvironmentVariables,
  buildPostmanCollection,
  buildPostmanEnvironment,
  buildPostmanFiles,
  createZip
} from "../src/scripts/domain/endpoint-export.js";

let nextId = 0;
function captured(overrides) {
  nextId += 1;
  return {
    ...sanitizeCapturedRequest({
      type: "fetch",
      method: "GET",
      headers: [],
      body: null,
      status: 200,
      durationMs: 150,
      tokenPaths: [],
      ...overrides
    }),
    id: String(nextId)
  };
}

const requests = [
  captured({
    method: "POST",
    url: "https://app.example.test/api/auth/login",
    headers: [["Content-Type", "application/json"]],
    body: '{"email":"qa@teste.com","password":"123"}',
    tokenPaths: ["data.accessToken"]
  }),
  captured({
    url: "https://app.example.test/api/users/42?page=2&token=abc",
    headers: [["Authorization", "Bearer real"], ["Accept", "application/json"]]
  }),
  captured({ url: "https://app.example.test/api/users/7?page=1&token=def" }),
  captured({
    method: "POST",
    url: "https://cdn.outra.test:8443/upload",
    formData: [{ key: "nome", value: "Ana", type: "text" }, { key: "arquivo", value: "a.png", type: "file" }],
    status: 0,
    durationMs: 900
  })
];
const groups = groupRequests(requests);
const options = { name: "FakeData - app.example.test", baseOrigin: "https://app.example.test" };

function findItem(items, name) {
  for (const item of items) {
    if (item.name === name) return item;
    if (item.item) {
      const found = findItem(item.item, name);
      if (found) return found;
    }
  }
  return null;
}

// Confere a estrutura exigida pelo schema Postman Collection v2.1.0 (campos obrigatórios e
// tipos de info, item/pasta, request, url, header, body, event e variable). Devolve os erros.
const POSTMAN_METHODS = ["GET", "PUT", "POST", "PATCH", "DELETE", "COPY", "HEAD", "OPTIONS", "LINK", "UNLINK", "PURGE", "LOCK", "UNLOCK", "PROPFIND", "VIEW"];
const POSTMAN_BODY_MODES = ["raw", "urlencoded", "formdata", "file", "graphql"];
function validatePostmanV21(collection) {
  const errors = [];
  const fail = (path, message) => errors.push(`${path}: ${message}`);
  const isKeyValueList = (list) => Array.isArray(list) && list.every((entry) => entry && typeof entry.key === "string" && (entry.value === undefined || typeof entry.value === "string"));
  if (!collection.info || typeof collection.info.name !== "string") fail("info", "name obrigatório");
  if (collection.info?.schema !== "https://schema.getpostman.com/json/collection/v2.1.0/collection.json") fail("info.schema", "URL do schema v2.1.0");
  if (!Array.isArray(collection.item)) fail("item", "deve ser lista");
  if (collection.variable && !isKeyValueList(collection.variable)) fail("variable", "lista de {key, value}");
  function visit(items, path) {
    items.forEach((entry, index) => {
      const here = `${path}[${index}]`;
      if (typeof entry.name !== "string") fail(here, "name obrigatório");
      if (Array.isArray(entry.item)) {
        if (entry.request) fail(here, "pasta não tem request");
        visit(entry.item, `${here}.item`);
        return;
      }
      const request = entry.request;
      if (!request || typeof request !== "object") return fail(here, "item sem request");
      if (!POSTMAN_METHODS.includes(request.method)) fail(`${here}.request.method`, request.method);
      const url = request.url;
      if (!url || typeof url.raw !== "string") fail(`${here}.request.url`, "raw obrigatório");
      if (url && !Array.isArray(url.host)) fail(`${here}.request.url.host`, "lista");
      if (url && !Array.isArray(url.path)) fail(`${here}.request.url.path`, "lista");
      if (url?.query && !isKeyValueList(url.query)) fail(`${here}.request.url.query`, "lista de {key, value}");
      if (url?.variable && !isKeyValueList(url.variable)) fail(`${here}.request.url.variable`, "lista de {key, value}");
      if (!isKeyValueList(request.header)) fail(`${here}.request.header`, "lista de {key, value}");
      if (request.body && !POSTMAN_BODY_MODES.includes(request.body.mode)) fail(`${here}.request.body.mode`, request.body.mode);
      if (request.body?.mode && request.body[request.body.mode] === undefined) fail(`${here}.request.body`, "sem o campo do modo");
      (entry.event || []).forEach((event, eventIndex) => {
        if (!["test", "prerequest"].includes(event.listen)) fail(`${here}.event[${eventIndex}].listen`, event.listen);
        if (!Array.isArray(event.script?.exec) || !event.script.exec.every((line) => typeof line === "string")) fail(`${here}.event[${eventIndex}].script.exec`, "lista de strings");
      });
      if (entry.response && !Array.isArray(entry.response)) fail(`${here}.response`, "lista");
    });
  }
  if (Array.isArray(collection.item)) visit(collection.item, "item");
  return errors;
}

describe("buildPostmanCollection", () => {
  const collection = buildPostmanCollection(groups, options);

  it("segue a estrutura do schema Postman Collection v2.1.0, nos dois modos de credencial", () => {
    expect(validatePostmanV21(collection)).toEqual([]);
    expect(validatePostmanV21(buildPostmanCollection(groups, { ...options, credentialMode: "remove" }))).toEqual([]);
    // O validador acusa uma collection quebrada (o teste não passa por acaso).
    expect(validatePostmanV21({ info: { name: "x" }, item: [{ name: "a", request: { method: "GET", url: {}, header: [] } }] }).length).toBeGreaterThan(0);
  });

  it("gera uma collection v2.1 com pasta por domínio e subpasta por recurso", () => {
    expect(collection.info).toMatchObject({ name: "FakeData - app.example.test", schema: POSTMAN_SCHEMA_URL });
    expect(collection.item.map((folder) => folder.name)).toEqual(["app.example.test", "cdn.outra.test:8443"]);
    expect(collection.item[0].item.map((folder) => folder.name)).toEqual(["auth", "users"]);
    expect(JSON.parse(JSON.stringify(collection))).toEqual(collection);
  });

  it("usa {{baseUrl}} para a origem da página, variáveis de path e query mascarada", () => {
    const item = findItem(collection.item, "GET /api/users/:userId");
    expect(item.request.url).toEqual({
      raw: "{{baseUrl}}/api/users/:userId?page=2&token={{token}}",
      host: ["{{baseUrl}}"],
      path: ["api", "users", ":userId"],
      query: [{ key: "page", value: "2" }, { key: "token", value: "{{token}}" }],
      variable: [{ key: "userId", value: "{{userId}}" }]
    });
    expect(item.request.header).toEqual([
      { key: "Authorization", value: "Bearer {{authToken}}", type: "text" },
      { key: "Accept", value: "application/json", type: "text" }
    ]);
    expect(item.request.description).toContain("Capturada 2 vezes");
  });

  it("declara as variáveis usadas sem nenhum valor real", () => {
    expect(collection.variable).toEqual([
      { key: "baseUrl", value: "https://app.example.test" },
      { key: "baseUrlCdnOutraTest8443", value: "https://cdn.outra.test:8443" },
      { key: "userId", value: "42" },
      { key: "authToken", value: "" },
      { key: "password", value: "" },
      { key: "token", value: "" }
    ]);
    expect(JSON.stringify(collection)).not.toMatch(/Bearer real|token=abc|token=def|"123"/);
  });

  it("sugere testes de status e tempo e o script que guarda o token do login", () => {
    const login = findItem(collection.item, "POST /api/auth/login");
    const script = login.event.find((event) => event.listen === "test").script;
    expect(script.type).toBe("text/javascript");
    const code = script.exec.join("\n");
    expect(code).toContain("pm.response.to.have.status(200)");
    expect(code).toContain("pm.expect(pm.response.responseTime).to.be.below(1000)");
    expect(code).toContain('["data","accessToken"]');
    expect(code).toContain('.set("authToken", token)');
    expect(login.request.body).toEqual({
      mode: "raw",
      raw: '{\n  "email": "qa@teste.com",\n  "password": "{{password}}"\n}',
      options: { raw: { language: "json" } }
    });
  });

  it("usa uma variável de URL base por origem, omite teste de status sem status e exporta multipart", () => {
    const upload = findItem(collection.item, "POST /upload");
    expect(upload.request.url).toEqual({ raw: "{{baseUrlCdnOutraTest8443}}/upload", host: ["{{baseUrlCdnOutraTest8443}}"], path: ["upload"] });
    const code = upload.event[0].script.exec.join("\n");
    expect(code).not.toContain("have.status");
    expect(code).toContain("below(2700)");
    expect(upload.request.body).toEqual({
      mode: "formdata",
      formdata: [{ key: "nome", value: "Ana", type: "text" }, { key: "arquivo", type: "file", src: [] }]
    });
  });

  it("no modo remover tira o header e o parâmetro sensíveis", () => {
    const removed = buildPostmanCollection(groups, { ...options, credentialMode: "remove" });
    const item = findItem(removed.item, "GET /api/users/:userId");
    expect(item.request.header.map((header) => header.key)).toEqual(["Accept"]);
    expect(item.request.url.raw).toBe("{{baseUrl}}/api/users/:userId?page=2");
    // authToken continua: é a variável que o script do login preenche, não um valor capturado.
    expect(removed.variable.map((variable) => variable.key)).toEqual(["baseUrl", "baseUrlCdnOutraTest8443", "userId", "authToken"]);
  });
});

describe("buildBrunoFiles", () => {
  const files = buildBrunoFiles(groups, options);
  const byPath = Object.fromEntries(files.map((file) => [file.path, file.content]));

  it("gera a pasta da collection com bruno.json, ambiente e um .bru por endpoint", () => {
    expect(Object.keys(byPath).sort()).toEqual([
      "FakeData - app.example.test/app.example.test/auth/POST api auth login.bru",
      "FakeData - app.example.test/app.example.test/auth/folder.bru",
      "FakeData - app.example.test/app.example.test/folder.bru",
      "FakeData - app.example.test/app.example.test/users/GET api users userId.bru",
      "FakeData - app.example.test/app.example.test/users/folder.bru",
      "FakeData - app.example.test/bruno.json",
      "FakeData - app.example.test/cdn.outra.test-8443/POST upload.bru",
      "FakeData - app.example.test/cdn.outra.test-8443/folder.bru",
      "FakeData - app.example.test/collection.bru",
      "FakeData - app.example.test/environments/app.example.test.bru"
    ]);
    expect(JSON.parse(byPath["FakeData - app.example.test/bruno.json"])).toEqual({
      version: "1",
      name: "FakeData - app.example.test",
      type: "collection",
      ignore: ["node_modules", ".git"]
    });
  });

  it("ambiente com as URLs base, os IDs do path e as credenciais como variáveis secretas vazias", () => {
    expect(byPath["FakeData - app.example.test/environments/app.example.test.bru"]).toBe([
      "vars {",
      "  baseUrl: https://app.example.test",
      "  baseUrlCdnOutraTest8443: https://cdn.outra.test:8443",
      "  userId: 42",
      "}",
      "vars:secret [",
      "  authToken,",
      "  password,",
      "  token",
      "]",
      ""
    ].join("\n"));
  });

  it("escreve o .bru com meta, método, query, path, headers e testes", () => {
    const file = byPath["FakeData - app.example.test/app.example.test/users/GET api users userId.bru"];
    // A documentação (bloco docs, sempre o último) é conferida em endpoint-docs.test.js.
    expect(file.slice(0, file.indexOf("docs {"))).toBe([
      "meta {",
      "  name: GET /api/users/:userId",
      "  type: http",
      "  seq: 1",
      "}",
      "",
      "get {",
      "  url: {{baseUrl}}/api/users/:userId?page=2&token={{token}}",
      "  body: none",
      "  auth: none",
      "}",
      "",
      "params:query {",
      "  page: 2",
      "  token: {{token}}",
      "}",
      "",
      "params:path {",
      "  userId: {{userId}}",
      "}",
      "",
      "headers {",
      "  Authorization: Bearer {{authToken}}",
      "  Accept: application/json",
      "}",
      "",
      "tests {",
      '  test("status 200", function () {',
      "    expect(res.getStatus()).to.equal(200);",
      "  });",
      "",
      '  test("tempo de resposta abaixo de 1000 ms", function () {',
      "    expect(res.getResponseTime()).to.be.below(1000);",
      "  });",
      "}",
      "",
      ""
    ].join("\n"));
    expect(file).toMatch(/\ndocs \{\n[\s\S]*Capturada 2 vezes pelo FakeData \(status 200, 150 ms\)\.[\s\S]*\n\}\n$/);
  });

  it("login ganha corpo JSON indentado e script que guarda o token no ambiente", () => {
    const login = byPath["FakeData - app.example.test/app.example.test/auth/POST api auth login.bru"];
    expect(login).toContain("post {\n  url: {{baseUrl}}/api/auth/login\n  body: json\n  auth: none\n}");
    expect(login).toContain('body:json {\n  {\n    "email": "qa@teste.com",\n    "password": "{{password}}"\n  }\n}');
    expect(login).toContain("script:post-response {");
    expect(login).toContain('bru.setEnvVar("authToken", token)');
    expect(login).toContain('["data","accessToken"]');
  });

  it("multipart usa body:multipart-form com @file()", () => {
    const upload = byPath["FakeData - app.example.test/cdn.outra.test-8443/POST upload.bru"];
    expect(upload).toContain("url: {{baseUrlCdnOutraTest8443}}/upload\n  body: multipartForm");
    expect(upload).toContain("body:multipart-form {\n  nome: Ana\n  arquivo: @file()\n}");
  });

  it("não quebra o .bru com quebras de linha em headers", () => {
    const [group] = groupRequests([captured({ url: "https://x.test/a", headers: [["X-Info", "linha1\nlinha2"]] })]);
    const file = buildBrunoFiles([group], { name: "C", baseOrigin: "https://x.test" }).find((entry) => entry.path.endsWith("GET a.bru"));
    expect(file.content).toContain("  X-Info: linha1 linha2");
  });
});

// ---------- Ambientes ----------

// Massa com várias origens, credenciais de tipos diferentes, ids no path e refresh token.
const richRequests = [
  ...requests,
  captured({
    method: "POST",
    url: "https://app.example.test/api/auth/refresh",
    headers: [["Cookie", "sid=real-cookie"], ["X-API-Key", "real-key"]],
    body: "refresh_token=real-refresh&grant=1",
    tokenPaths: ["refreshToken"]
  }),
  captured({ url: "https://app.example.test/api/users/42/orders/9001?apiKey=real-query" }),
  captured({ method: "DELETE", url: "http://api.terceira.test/v1/items/123e4567-e89b-12d3-a456-426614174000" })
];
const richGroups = groupRequests(richRequests);
const REAL_SECRETS = /real-cookie|real-key|real-refresh|real-query|Bearer real|token=abc|"123"/;

// Variáveis {{x}} usadas e variáveis gravadas por scripts (set/setEnvVar).
function usedVariables(text) {
  const used = new Set([...text.matchAll(/\{\{([^{}]+)\}\}/g)].map((match) => match[1]));
  [...text.matchAll(/\.set\(\\?"([^"\\]+)\\?"|bru\.setEnvVar\("([^"]+)"/g)].forEach((match) => used.add(match[1] || match[2]));
  return used;
}

// Lê o ambiente .bru: bloco vars (chave: valor) e lista vars:secret.
function parseBruEnvironment(content) {
  const vars = {};
  const secret = [];
  const varsBlock = content.match(/^vars \{\n([\s\S]*?)^\}/m);
  if (varsBlock) {
    varsBlock[1].split("\n").filter(Boolean).forEach((line) => {
      const match = line.match(/^ {2}([^\s:]+): (.*)$/);
      if (!match) throw new Error(`linha inválida no vars: ${JSON.stringify(line)}`);
      vars[match[1]] = match[2];
    });
  }
  const secretBlock = content.match(/^vars:secret \[\n([\s\S]*?)^\]/m);
  if (secretBlock) {
    secretBlock[1].split("\n").filter(Boolean).forEach((line) => {
      const match = line.match(/^ {2}([\w-]+),?$/);
      if (!match) throw new Error(`linha inválida no vars:secret: ${JSON.stringify(line)}`);
      secret.push(match[1]);
    });
  }
  return { vars, secret };
}

describe("buildEnvironmentVariables", () => {
  it("lista URLs base (página primeiro), IDs do path (ordem alfabética) com o valor capturado e segredos vazios", () => {
    expect(buildEnvironmentVariables(richGroups, options)).toEqual([
      { key: "baseUrl", value: "https://app.example.test", secret: false },
      { key: "baseUrlApiTerceiraTest", value: "http://api.terceira.test", secret: false },
      { key: "baseUrlCdnOutraTest8443", value: "https://cdn.outra.test:8443", secret: false },
      { key: "itemId", value: "123e4567-e89b-12d3-a456-426614174000", secret: false },
      { key: "orderId", value: "9001", secret: false },
      { key: "userId", value: "42", secret: false },
      { key: "apiKey", value: "", secret: true },
      { key: "authToken", value: "", secret: true },
      { key: "cookie", value: "", secret: true },
      { key: "password", value: "", secret: true },
      { key: "refreshToken", value: "", secret: true },
      { key: "token", value: "", secret: true }
    ]);
  });

  it("no modo remover deixa de fora as credenciais capturadas, mas mantém as que os scripts preenchem", () => {
    const keys = buildEnvironmentVariables(richGroups, { ...options, credentialMode: "remove" }).map((variable) => variable.key);
    expect(keys).toEqual(["baseUrl", "baseUrlApiTerceiraTest", "baseUrlCdnOutraTest8443", "itemId", "orderId", "userId", "authToken", "refreshToken"]);
  });

  it("dá nome pelo host a todas as origens quando a página não aparece e desempata o mesmo host", () => {
    const mixed = groupRequests([
      captured({ url: "https://api.x.test/a" }),
      captured({ url: "http://api.x.test/b" })
    ]);
    expect(buildEnvironmentVariables(mixed, { name: "C", baseOrigin: "https://app.x.test" }).map(({ key, value }) => [key, value])).toEqual([
      ["baseUrlApiXTest", "http://api.x.test"],
      ["baseUrlApiXTest2", "https://api.x.test"]
    ]);
  });

  it("um segredo com o mesmo nome de um ID do path continua secreto e vazio", () => {
    const clash = groupRequests([captured({ url: "https://app.example.test/sessions/77?sessionId=real-query" })]);
    expect(buildEnvironmentVariables(clash, options)).toEqual([
      { key: "baseUrl", value: "https://app.example.test", secret: false },
      { key: "sessionId", value: "", secret: true }
    ]);
  });
});

describe("buildPostmanEnvironment e buildPostmanFiles", () => {
  it("gera o ambiente no formato do Postman com o nome do site e segredos vazios do tipo secret", () => {
    const environment = buildPostmanEnvironment(groups, options);
    expect(environment).toEqual({
      name: "app.example.test",
      values: [
        { key: "baseUrl", value: "https://app.example.test", type: "default", enabled: true },
        { key: "baseUrlCdnOutraTest8443", value: "https://cdn.outra.test:8443", type: "default", enabled: true },
        { key: "userId", value: "42", type: "default", enabled: true },
        { key: "authToken", value: "", type: "secret", enabled: true },
        { key: "password", value: "", type: "secret", enabled: true },
        { key: "token", value: "", type: "secret", enabled: true }
      ],
      _postman_variable_scope: "environment"
    });
  });

  it("empacota collection e ambiente com os nomes que o Postman reconhece, em JSON válido", () => {
    const files = buildPostmanFiles(groups, { ...options, fileBase: "fakedata-endpoints-app" });
    expect(files.map((file) => file.path)).toEqual([
      "fakedata-endpoints-app.postman_collection.json",
      "fakedata-endpoints-app.postman_environment.json"
    ]);
    expect(JSON.parse(files[0].content)).toEqual(buildPostmanCollection(groups, options));
    expect(JSON.parse(files[1].content)).toEqual(buildPostmanEnvironment(groups, options));
  });
});

describe("consistência entre collection e ambiente", () => {
  const cases = [
    ["massa simples, mascarar", groups, options],
    ["massa simples, remover", groups, { ...options, credentialMode: "remove" }],
    ["várias origens e credenciais, mascarar", richGroups, options],
    ["várias origens e credenciais, remover", richGroups, { ...options, credentialMode: "remove" }]
  ];

  it.each(cases)("Postman (%s): toda variável usada existe no ambiente e vice-versa", (_label, input, exportOptions) => {
    const collection = buildPostmanCollection(input, exportOptions);
    const environment = buildPostmanEnvironment(input, exportOptions);
    const keys = environment.values.map((variable) => variable.key);
    expect([...usedVariables(JSON.stringify(collection))].sort()).toEqual([...keys].sort());
    expect(collection.variable.map((variable) => variable.key)).toEqual(keys);
    expect(JSON.stringify(environment)).not.toMatch(REAL_SECRETS);
    environment.values.filter((variable) => variable.type === "secret").forEach((variable) => expect(variable.value).toBe(""));
  });

  it.each(cases)("Bruno (%s): toda variável usada existe no ambiente e vice-versa", (_label, input, exportOptions) => {
    const files = buildBrunoFiles(input, exportOptions);
    const environmentFiles = files.filter((file) => file.path.includes("/environments/"));
    expect(environmentFiles).toHaveLength(1);
    const { vars, secret } = parseBruEnvironment(environmentFiles[0].content);
    const requestText = files.filter((file) => file.path.endsWith(".bru") && !file.path.includes("/environments/")).map((file) => file.content).join("\n");
    expect([...usedVariables(requestText)].sort()).toEqual([...Object.keys(vars), ...secret].sort());
    expect(environmentFiles[0].content).not.toMatch(REAL_SECRETS);
    expect(secret.filter((name) => name in vars)).toEqual([]);
  });

  it("o ambiente do Bruno não quebra com valores especiais e o nome do arquivo é o do site", () => {
    const special = groupRequests([captured({ url: "https://localhost:3001/api/x" })]);
    const files = buildBrunoFiles(special, { name: "C", baseOrigin: "https://localhost:3001", environmentName: "loc}al\n:host" });
    const environment = files.find((file) => file.path.includes("/environments/"));
    expect(environment.path).toBe("C/environments/loc}al -host.bru");
    expect(parseBruEnvironment(environment.content).vars).toEqual({ baseUrl: "https://localhost:3001" });
    expect(buildPostmanEnvironment(special, { name: "C", baseOrigin: "https://localhost:3001" }).name).toBe("localhost:3001");
    // Sem origem da página, o ambiente leva o nome da collection.
    expect(buildPostmanEnvironment(special, { name: "C" }).name).toBe("C");
  });
});

describe("createZip", () => {
  it("empacota os arquivos sem compressão, com CRC32 correto e nomes UTF-8", () => {
    const zip = createZip([
      { path: "Coleção/bruno.json", content: '{"a":1}' },
      { path: "Coleção/GET ação.bru", content: "meta {\n  name: ação\n}\n" }
    ], new Date(2026, 11, 20, 10, 30, 0));
    const { entries, localOffsets } = readZip(zip);
    expect(entries.map((entry) => entry.name)).toEqual(["Coleção/bruno.json", "Coleção/GET ação.bru"]);
    entries.forEach((entry) => {
      expect(entry.method).toBe(0);
      expect(entry.flags & 0x0800).toBe(0x0800);
      expect(entry.crc).toBe(crc32(entry.data));
    });
    expect(new TextDecoder().decode(entries[1].data)).toBe("meta {\n  name: ação\n}\n");
    expect(localOffsets[0]).toBe(0);
  });
});

describe("exportação com cURL editado", () => {
  const usersKey = groups.find((group) => group.pathTemplate === "/api/users/:userId").key;
  const loginKey = groups.find((group) => group.pathTemplate === "/api/auth/login").key;
  const usersEdit = buildEditedRequest([
    "curl --globoff -X PUT 'https://app.example.test/api/users/{{clienteId}}?page=2&token={{token}}'",
    "-H 'Authorization: Bearer {{meuToken}}'",
    "-H 'X-Tenant: {{tenantId}}'",
    "-H 'Content-Type: application/json'",
    `--data-raw '{"nome":"Editado","senha":"digitada-real"}'`
  ].join(" "), groups[0].sample).request;
  const loginEdit = buildEditedRequest(
    `curl -X POST 'https://app.example.test/api/auth/login' -H 'Content-Type: application/json' --data-raw '{"email":"editado@teste.com","password":"{{password}}"}'`,
    groups[0].sample
  ).request;
  const edits = { [usersKey]: { request: usersEdit }, [loginKey]: { request: loginEdit } };
  const editedGroups = applyEndpointEdits(groups, edits);

  it("Postman usa a versão editada (método, URL, headers e corpo)", () => {
    const collection = buildPostmanCollection(editedGroups, options);
    const users = findItem(collection.item, "PUT /api/users/{{clienteId}}");
    expect(users.request.method).toBe("PUT");
    expect(users.request.url.raw).toBe("{{baseUrl}}/api/users/{{clienteId}}?page=2&token={{token}}");
    expect(users.request.header).toEqual([
      { key: "Authorization", value: "Bearer {{meuToken}}", type: "text" },
      { key: "X-Tenant", value: "{{tenantId}}", type: "text" },
      { key: "Content-Type", value: "application/json", type: "text" }
    ]);
    expect(JSON.parse(users.request.body.raw)).toEqual({ nome: "Editado", senha: "{{senha}}" });
    expect(findItem(collection.item, "POST /api/auth/login").request.body.raw).toContain("editado@teste.com");
    expect(JSON.stringify(collection)).not.toContain("digitada-real");
  });

  it("variáveis novas do cURL editado entram no ambiente: credenciais como segredo, as demais vazias", () => {
    const environment = buildEnvironmentVariables(editedGroups, options);
    expect(environment).toEqual([
      { key: "baseUrl", value: "https://app.example.test", secret: false },
      { key: "baseUrlCdnOutraTest8443", value: "https://cdn.outra.test:8443", secret: false },
      { key: "clienteId", value: "", secret: false },
      { key: "tenantId", value: "", secret: false },
      { key: "authToken", value: "", secret: true },
      { key: "meuToken", value: "", secret: true },
      { key: "password", value: "", secret: true },
      { key: "senha", value: "", secret: true },
      { key: "token", value: "", secret: true }
    ]);
  });

  it("Bruno usa a versão editada", () => {
    const files = buildBrunoFiles(editedGroups, options);
    const users = files.find((file) => file.path.endsWith("PUT api users {{clienteId}}.bru"));
    expect(users.content).toContain("put {\n  url: {{baseUrl}}/api/users/{{clienteId}}?page=2&token={{token}}\n  body: json");
    expect(users.content).toContain("  Authorization: Bearer {{meuToken}}\n  X-Tenant: {{tenantId}}");
    expect(users.content).toContain('"senha": "{{senha}}"');
    expect(JSON.stringify(files)).not.toContain("digitada-real");
  });

  it("no modo remover tira as credenciais da versão editada, mantendo variáveis comuns", () => {
    const removeOptions = { ...options, credentialMode: "remove" };
    const users = findItem(buildPostmanCollection(editedGroups, removeOptions).item, "PUT /api/users/{{clienteId}}");
    expect(users.request.header.map((header) => header.key)).toEqual(["X-Tenant", "Content-Type"]);
    expect(users.request.url.raw).toBe("{{baseUrl}}/api/users/{{clienteId}}?page=2");
    expect(buildEnvironmentVariables(editedGroups, removeOptions).map((variable) => variable.key))
      .toEqual(["baseUrl", "baseUrlCdnOutraTest8443", "clienteId", "tenantId", "authToken"]);
  });

  const editedCases = [
    ["editado, mascarar", editedGroups, options],
    ["editado, remover", editedGroups, { ...options, credentialMode: "remove" }]
  ];

  it.each(editedCases)("Postman (%s): toda variável usada existe no ambiente e vice-versa", (_label, input, exportOptions) => {
    const collection = buildPostmanCollection(input, exportOptions);
    const environment = buildPostmanEnvironment(input, exportOptions);
    const keys = environment.values.map((variable) => variable.key);
    expect([...usedVariables(JSON.stringify(collection))].sort()).toEqual([...keys].sort());
    expect(collection.variable.map((variable) => variable.key)).toEqual(keys);
    environment.values.filter((variable) => variable.type === "secret").forEach((variable) => expect(variable.value).toBe(""));
  });

  it.each(editedCases)("Bruno (%s): toda variável usada existe no ambiente e vice-versa", (_label, input, exportOptions) => {
    const files = buildBrunoFiles(input, exportOptions);
    const environmentFile = files.find((file) => file.path.includes("/environments/"));
    const { vars, secret } = parseBruEnvironment(environmentFile.content);
    const requestText = files.filter((file) => file.path.endsWith(".bru") && !file.path.includes("/environments/")).map((file) => file.content).join("\n");
    expect([...usedVariables(requestText)].sort()).toEqual([...Object.keys(vars), ...secret].sort());
    expect(secret.filter((name) => name in vars)).toEqual([]);
  });

  it("ignora variáveis dinâmicas do Postman/Bruno ({{$guid}}) ao montar o ambiente", () => {
    const key = groups[0].key;
    const edit = buildEditedRequest("curl https://app.example.test/api/auth/login -H 'X-Request-Id: {{$guid}}'", groups[0].sample).request;
    const keys = buildEnvironmentVariables(applyEndpointEdits(groups, { [key]: { request: edit } }), options).map((variable) => variable.key);
    expect(keys).not.toContain("$guid");
  });
});
