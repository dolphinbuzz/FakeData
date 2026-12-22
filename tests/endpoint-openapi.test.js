import yaml from "js-yaml";
import { describe, expect, it } from "vitest";
import { openApiErrors } from "./helpers/openapi-schema.js";
import { CANARIES, call, options, sampleGroups } from "./helpers/endpoint-sample.js";
import { groupRequests } from "../src/scripts/domain/endpoint-capture.js";
import { applyEndpointEdits, buildEditedRequest } from "../src/scripts/domain/endpoint-edit.js";
import { buildPostmanCollection } from "../src/scripts/domain/endpoint-export.js";
import { buildOpenApi, buildOpenApiFile } from "../src/scripts/domain/endpoint-openapi.js";

const groups = sampleGroups();
const api = buildOpenApi(groups, options);
const single = (request, response) => groupRequests([call(request, response)]);

describe("buildOpenApi", () => {
  it("segue o JSON Schema oficial do OpenAPI 3.0, nos dois modos de credencial", () => {
    expect(openApiErrors(api)).toEqual([]);
    expect(openApiErrors(buildOpenApi(groups, { ...options, credentialMode: "remove" }))).toEqual([]);
    // O validador acusa um documento quebrado (o teste não passa por acaso).
    expect(openApiErrors({ ...api, paths: { "/a": { get: {} } } }).length).toBeGreaterThan(0);
  });

  it("avisa que foi deduzido e pode estar incompleto", () => {
    expect(api.openapi).toBe("3.0.3");
    expect(api.info.description).toContain("deduzido");
    expect(api.info.description).toContain("Pode estar incompleto");
  });

  it("um servidor por origem, com a página primeiro, e o servidor certo em cada operação", () => {
    expect(api.servers).toEqual([{ url: "https://app.exemplo.test" }, { url: "https://arquivos.exemplo.test" }]);
    expect(api.paths["/upload"].post.servers).toEqual([{ url: "https://arquivos.exemplo.test" }]);
    const one = buildOpenApi(single({ url: "https://app.exemplo.test/a" }), options);
    expect(one.servers).toHaveLength(1);
    expect(one.paths["/a"].get.servers).toBeUndefined();
  });

  it("caminho com {pedidoId} e parâmetros tipados; obrigatório só o que veio em todas as chamadas", () => {
    const { parameters } = api.paths["/api/pedidos/{pedidoId}"].get;
    expect(parameters.map(({ in: location, name, required, schema }) => [location, name, required, schema.type])).toEqual([
      ["path", "pedidoId", true, "integer"], ["query", "incluir", true, "string"], ["query", "pagina", false, "integer"], ["header", "X-Tenant", false, "string"]
    ]);
  });

  it("une as chamadas: campo que nem sempre aparece fica fora de required, null vira nullable", () => {
    const { schema } = api.paths["/api/pedidos/{pedidoId}"].get.responses["200"].content["application/json"];
    expect(schema.required).toEqual(["id", "criadoEm", "cliente", "itens", "obs"]);
    expect(schema.properties.entrega).toEqual({ type: "string", format: "date" });
    expect(schema.properties.criadoEm).toEqual({ type: "string", format: "date-time" });
    expect(schema.properties.obs).toEqual({ type: "string", nullable: true });
    expect(schema.properties.cliente.required).toEqual(["nome", "cpf"]);
    expect(schema.properties.itens.items).toEqual({
      type: "object",
      properties: { sku: { type: "string" }, preco: { type: "number" }, brinde: { type: "boolean" } },
      required: ["sku", "preco"]
    });
    expect(schema.additionalProperties).toEqual({ type: "string" });
  });

  it("uma resposta por status observado, ou default quando não houve resposta", () => {
    const responses = api.paths["/api/pedidos/{pedidoId}"].get.responses;
    expect(Object.keys(responses)).toEqual(["200", "404"]);
    expect(responses["200"].description).toBe("Sucesso. Observada em 2 chamadas, de 80 a 120 ms.");
    expect(Object.keys(api.paths["/upload"].post.responses)).toEqual(["default"]);
  });

  it("corpo em JSON, urlencoded e multipart", () => {
    expect(api.paths["/api/pedidos"].post.requestBody.content["application/json"].schema.properties.itens.items.properties.quantidade).toEqual({ type: "integer" });
    expect(api.paths["/api/perfil"].put.requestBody.content["application/x-www-form-urlencoded"].schema.properties).toEqual({ nome: { type: "string" }, idade: { type: "integer" }, cpf: { type: "string" } });
    expect(api.paths["/upload"].post.requestBody.content["multipart/form-data"].schema.properties.foto).toEqual({ type: "string", format: "binary" });
  });

  it("segurança: Bearer, chave na query e no header, com uma alternativa por combinação vista", () => {
    expect(api.components.securitySchemes).toEqual({
      bearerAuth: { type: "http", scheme: "bearer" },
      tokenQuery: { type: "apiKey", in: "query", name: "token" },
      xApiKeyHeader: { type: "apiKey", in: "header", name: "X-API-Key" }
    });
    expect(api.paths["/api/pedidos/{pedidoId}"].get.security).toEqual([{ tokenQuery: [], bearerAuth: [] }, {}]);
    expect(api.paths["/api/login"].post.security).toEqual([]);
    const basic = buildOpenApi(single({ url: "https://a.test/x", headers: [["Authorization", "Basic Y2FuYXJpbw=="]] }), options);
    expect(basic.components.securitySchemes).toEqual({ basicAuth: { type: "http", scheme: "basic" } });
  });

  it("no modo Remover não cita credenciais e a senha do exemplo sai vazia", () => {
    const removed = buildOpenApi(groups, { ...options, credentialMode: "remove" });
    expect(removed.components).toBeUndefined();
    expect(JSON.stringify(removed)).not.toMatch(/bearerAuth|X-API-Key|"token"|\{\{/);
    expect(removed.paths["/api/login"].post.requestBody.content["application/json"].example.senha).toBe("");
  });

  it("as tags são as pastas da collection", () => {
    const folders = buildPostmanCollection(groups, options).item.flatMap((host) => host.item.some((entry) => entry.item) ? host.item.map((folder) => `${host.name} / ${folder.name}`) : [host.name]);
    expect(api.tags.map((tag) => tag.name).sort()).toEqual(folders.sort());
  });

  it("os exemplos são coerentes, iguais a cada exportação e nunca trazem o que foi capturado", () => {
    const text = JSON.stringify(api);
    expect(text).not.toMatch(CANARIES);
    expect(buildOpenApi(sampleGroups(), options)).toEqual(api);
    const login = api.paths["/api/login"].post.requestBody.content["application/json"].example;
    const order = api.paths["/api/pedidos/{pedidoId}"].get.responses["200"].content["application/json"].example;
    expect(login).toEqual({ email: order.cliente.email, senha: "{{senha}}" });
    expect(order.cliente.cpf).toMatch(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
    expect(api.paths["/api/login"].post.responses["200"].content["application/json"].example.accessToken).toBe("valor-de-exemplo");
  });

  it("dado no caminho, na query e no formulário não vira nome nem rota", () => {
    const data = buildOpenApi(groupRequests([
      call({ url: "https://a.test/clientes/canario@pessoa.com/notas?52998224725=1&filtro[nome]=x" }),
      call({ url: "https://a.test/clientes/529.982.247-25/notas" }),
      call({ url: "https://a.test/busca/Canario%20Silva" })
    ]), options);
    expect(Object.keys(data.paths)).toEqual(["/busca/{valor}", "/clientes/{valor}/notas"]);
    expect(data.paths["/clientes/{valor}/notas"].get.parameters.map((item) => item.name)).toEqual(["valor", "filtro[nome]"]);
    expect(JSON.stringify(data)).not.toMatch(CANARIES);
    expect(openApiErrors(data)).toEqual([]);
  });

  it("mesmo método e caminho em dois sites vira uma operação com os dois servidores", () => {
    const merged = buildOpenApi(groupRequests([
      call({ url: "https://a.test/itens/1" }, { id: 1 }),
      call({ url: "https://b.test/itens/2" }, { id: "x", nome: "y" })
    ]), { ...options, baseOrigin: "https://b.test" });
    const { get } = merged.paths["/itens/{itenId}"];
    expect(get.servers).toEqual([{ url: "https://a.test" }, { url: "https://b.test" }]);
    expect(get.responses["200"].content["application/json"].schema).toEqual({
      type: "object", properties: { id: { oneOf: [{ type: "integer" }, { type: "string" }] }, nome: { type: "string" } }, required: ["id"]
    });
    expect(openApiErrors(merged)).toEqual([]);
  });

  it("caminhos que só diferem no nome do parâmetro usam o mesmo nome", () => {
    const pair = groupRequests([call({ url: "https://a.test/itens/1" }), call({ method: "PUT", url: "https://a.test/itens/2" })]);
    const { request } = buildEditedRequest("curl -X PUT 'https://a.test/itens/{{codigo}}'", pair[1].sample);
    const merged = buildOpenApi(applyEndpointEdits(pair, { [pair[1].key]: { request } }), options);
    expect(Object.keys(merged.paths)).toEqual(["/itens/{itenId}"]);
    expect(merged.paths["/itens/{itenId}"].put.parameters[0].name).toBe("itenId");
  });

  it("corpo cortado, binário, texto e resposta sem estrutura não quebram o documento", () => {
    const odd = buildOpenApi(groupRequests([
      call({ method: "POST", url: "https://a.test/grande", headers: JSON_TYPE, body: `{"a":"${"x".repeat(20000)}"}` }),
      call({ method: "POST", url: "https://a.test/bin", headers: [["Content-Type", "image/png"]], body: "[binário: 10 bytes]" }),
      call({ method: "POST", url: "https://a.test/texto", body: "CANARIO livre" }),
      call({ url: "https://a.test/html", responseContentType: "text/html" }),
      call({ url: "https://a.test/tipo", responseContentType: "<script>CANARIO" })
    ]), options);
    expect(openApiErrors(odd)).toEqual([]);
    expect(odd.paths["/grande"].post.requestBody.content).toEqual({ "application/json": { schema: {} } });
    expect(odd.paths["/bin"].post.requestBody.content).toEqual({ "image/png": { schema: { type: "string", format: "binary" } } });
    expect(odd.paths["/texto"].post.requestBody.content).toEqual({ "text/plain": { schema: { type: "string" } } });
    expect(odd.paths["/html"].get.responses["200"].content).toEqual({ "text/html": { schema: {} } });
    expect(odd.paths["/tipo"].get.responses["200"].content).toBeUndefined();
  });
});
const JSON_TYPE = [["Content-Type", "application/json"]];

describe("nome e descrição da pessoa", () => {
  const key = groups.find((group) => group.pathTemplate === "/api/pedidos").key;
  const named = applyEndpointEdits(groups, { [key]: { name: 'Criar: "pedido" # 1', description: "Linha 1\n- item\n<img src=x onerror=alert(1)>\n---\na: b" } });

  it("vão para summary e description, com o Markdown neutralizado", () => {
    const { summary, description } = buildOpenApi(named, options).paths["/api/pedidos"].post;
    expect(summary).toBe('Criar: "pedido" # 1');
    expect(description).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(description).not.toContain("<img");
  });

  it("o YAML e o JSON trazem o mesmo documento, com a extensão certa", () => {
    const document = buildOpenApi(named, options);
    const asYaml = buildOpenApiFile(named, options, "yaml");
    const asJson = buildOpenApiFile(named, options, "json");
    expect([asYaml.path, asJson.path]).toEqual(["arquivo-openapi.yaml", "arquivo-openapi.json"]);
    expect(yaml.load(asYaml.content)).toEqual(document);
    expect(JSON.parse(asJson.content)).toEqual(document);
  });
});
