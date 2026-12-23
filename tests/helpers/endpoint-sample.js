// Captura de exemplo da documentação dos endpoints. Todo valor "de verdade" leva CANARIO (ou é
// um dos números abaixo): nenhum deles pode aparecer num documento gerado.
import { groupRequests, sanitizeCapturedRequest } from "../../src/scripts/domain/endpoint-capture.js";
import { describeValue } from "../../src/scripts/domain/endpoint-shape.js";

export const CANARIES = /canario|529\.?982|77123|real-token|Y2FuYXJpbw/i;
export const options = { name: "FakeData - app.exemplo.test", baseOrigin: "https://app.exemplo.test", fileBase: "arquivo" };

let next = 0;
export function call(request, response) {
  next += 1;
  const record = sanitizeCapturedRequest({
    type: "fetch", method: "GET", headers: [], status: 200, durationMs: 100,
    responseContentType: response === undefined ? "" : "application/json; charset=utf-8",
    responseShape: response === undefined ? null : describeValue(response),
    ...request
  });
  return { ...record, id: String(next) };
}

const API = "https://app.exemplo.test/api";
const JSON_HEADERS = [["Content-Type", "application/json"]];
const BEARER = ["Authorization", "Bearer real-token"];

export function sampleGroups() {
  return groupRequests([
    call({ method: "POST", url: `${API}/login`, headers: JSON_HEADERS, body: '{"email":"canario@pessoa.com","senha":"CANARIO"}' }, { accessToken: "CANARIO", expiresIn: 77123 }),
    call({ url: `${API}/pedidos/77123?incluir=CANARIO&token=CANARIO`, headers: [BEARER, ["X-Tenant", "CANARIO"]], durationMs: 80 }, {
      id: 77123, criadoEm: "2024-01-01T10:00:00Z", entrega: "2024-02-01", cliente: { nome: "CANARIO", cpf: "529.982.247-25" },
      itens: [{ sku: "CANARIO", preco: 77123.5 }, { sku: "CANARIO", preco: 1, brinde: true }], obs: null, "529.982.247-25": "CANARIO"
    }),
    call({ url: `${API}/pedidos/7?incluir=CANARIO&pagina=2&token=CANARIO`, headers: [BEARER], durationMs: 120 }, { id: 7, criadoEm: "2024-01-01T10:00:00Z", cliente: { nome: "CANARIO", cpf: "1", email: "canario@x.com" }, itens: [], obs: "CANARIO" }),
    call({ url: `${API}/pedidos/999?incluir=x`, status: 404 }, { erro: "CANARIO" }),
    call({ method: "POST", url: `${API}/pedidos`, headers: [...JSON_HEADERS, BEARER], status: 201, body: JSON.stringify({ clienteId: 77123, itens: [{ sku: "CANARIO", quantidade: 2 }], cupom: null, "529.982.247-25": 1 }) }, { id: 1 }),
    call({ method: "PUT", url: `${API}/perfil`, headers: [["Content-Type", "application/x-www-form-urlencoded"], ["X-API-Key", "CANARIO"]], body: "nome=CANARIO&idade=33&cpf=52998224725" }, [1, 2]),
    call({ method: "POST", url: "https://arquivos.exemplo.test/upload", formData: [{ key: "foto", value: "canario.png", type: "file" }, { key: "legenda", value: "CANARIO", type: "text" }], status: 0 })
  ]);
}
