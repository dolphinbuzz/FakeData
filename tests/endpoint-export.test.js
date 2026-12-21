import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { groupRequests, sanitizeCapturedRequest } from "../src/scripts/domain/endpoint-capture.js";
import {
  POSTMAN_SCHEMA_URL,
  buildBrunoFiles,
  buildPostmanCollection,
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
      variable: [{ key: "userId", value: "42" }]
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

  it("usa a URL completa em outras origens, omite teste de status sem status e exporta multipart", () => {
    const upload = findItem(collection.item, "POST /upload");
    expect(upload.request.url).toMatchObject({ raw: "https://cdn.outra.test:8443/upload", protocol: "https", host: ["cdn", "outra", "test"], port: "8443" });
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
    expect(removed.variable.map((variable) => variable.key)).toEqual(["baseUrl", "authToken"]);
  });
});

describe("buildBrunoFiles", () => {
  const files = buildBrunoFiles(groups, options);
  const byPath = Object.fromEntries(files.map((file) => [file.path, file.content]));

  it("gera a pasta da collection com bruno.json, ambiente e um .bru por endpoint", () => {
    expect(Object.keys(byPath).sort()).toEqual([
      "FakeData - app.example.test/app.example.test/auth/POST api auth login.bru",
      "FakeData - app.example.test/app.example.test/users/GET api users userId.bru",
      "FakeData - app.example.test/bruno.json",
      "FakeData - app.example.test/cdn.outra.test-8443/POST upload.bru",
      "FakeData - app.example.test/environments/FakeData.bru"
    ]);
    expect(JSON.parse(byPath["FakeData - app.example.test/bruno.json"])).toEqual({
      version: "1",
      name: "FakeData - app.example.test",
      type: "collection",
      ignore: ["node_modules", ".git"]
    });
  });

  it("ambiente com baseUrl e as credenciais como variáveis secretas vazias", () => {
    expect(byPath["FakeData - app.example.test/environments/FakeData.bru"]).toBe([
      "vars {",
      "  baseUrl: https://app.example.test",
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
    expect(byPath["FakeData - app.example.test/app.example.test/users/GET api users userId.bru"]).toBe([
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
      "  userId: 42",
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
      "docs {",
      "  Capturada 2 vezes pelo FakeData (status 200, 150 ms).",
      "}",
      ""
    ].join("\n"));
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
    expect(upload).toContain("url: https://cdn.outra.test:8443/upload\n  body: multipartForm");
    expect(upload).toContain("body:multipart-form {\n  nome: Ana\n  arquivo: @file()\n}");
  });

  it("não quebra o .bru com quebras de linha em headers", () => {
    const [group] = groupRequests([captured({ url: "https://x.test/a", headers: [["X-Info", "linha1\nlinha2"]] })]);
    const [, , file] = buildBrunoFiles([group], { name: "C", baseOrigin: "https://x.test" });
    expect(file.content).toContain("  X-Info: linha1 linha2");
  });
});

function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries = [];
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const crc = view.getUint32(offset + 14, true);
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extraLength;
    const data = bytes.subarray(start, start + size);
    entries.push({ name, crc, data, flags, method });
    offset = start + size;
  }
  const centralCount = [];
  while (view.getUint32(offset, true) === 0x02014b50) {
    const nameLength = view.getUint16(offset + 28, true);
    const extra = view.getUint16(offset + 30, true);
    const comment = view.getUint16(offset + 32, true);
    centralCount.push(view.getUint32(offset + 42, true));
    offset += 46 + nameLength + extra + comment;
  }
  expect(view.getUint32(offset, true)).toBe(0x06054b50);
  expect(view.getUint16(offset + 10, true)).toBe(entries.length);
  return { entries, localOffsets: centralCount };
}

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
