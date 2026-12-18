import { describe, expect, it } from "vitest";
import { MAPPING_TYPES } from "../src/scripts/data/mapping-types.js";
import { USER_AGENTS } from "../src/scripts/data/person-data.js";
import {
  createGeneratorData,
  generateMappedValue,
  gerarApiKey,
  gerarNomeUsuario,
  gerarSenha,
  gerarTokenJwt,
  gerarUserAgent
} from "../src/scripts/generators.js";

const estado = { sigla: "SP", nome: "São Paulo", cidades: ["São Paulo"], ddds: ["11"] };

function contexto() {
  return createGeneratorData({ getState: () => estado }).person.context();
}

function decodificar(parte) {
  return JSON.parse(Buffer.from(parte, "base64url").toString("utf8"));
}

describe("dados de acesso / rede - geradores", () => {
  it("gera nome de usuário normalizado e único por sufixo", () => {
    const usuario = gerarNomeUsuario("Ana Beatriz", "Silva Costa");

    expect(usuario).toMatch(/^ana\.silva\d{1,3}$/);
    expect(gerarNomeUsuario()).toMatch(/^user\.teste\d{1,3}$/);
    expect(gerarNomeUsuario("José", "Ação")).toMatch(/^jose\.acao\d{1,3}$/);
  });

  it("gera senha forte respeitando as regras configuráveis", () => {
    const padrao = gerarSenha();
    expect(padrao).toHaveLength(12);
    expect(padrao).toMatch(/[A-Z]/);
    expect(padrao).toMatch(/[a-z]/);
    expect(padrao).toMatch(/\d/);
    expect(padrao).toMatch(/[!@#$%&*?\-_=+]/);
  });

  it("gera token JWT simulado com header, payload e assinatura", () => {
    const token = gerarTokenJwt();
    const partes = token.split(".");

    expect(partes).toHaveLength(3);
    expect(decodificar(partes[0])).toEqual({ alg: "HS256", typ: "JWT" });
    const payload = decodificar(partes[1]);
    expect(payload.sub).toMatch(/^[0-9a-f-]{36}$/);
    expect(payload.exp - payload.iat).toBe(3600);
    expect(partes[2]).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("gera JWT e valores mapeados sem depender de Buffer (ambiente do navegador)", () => {
    const bufferOriginal = globalThis.Buffer;
    let token;
    let cpf;
    try {
      // O popup e o content script rodam no navegador, onde Buffer não existe.
      globalThis.Buffer = undefined;
      token = gerarTokenJwt();
      cpf = generateMappedValue("cpf", {});
    } finally {
      globalThis.Buffer = bufferOriginal;
    }

    const partes = token.split(".");
    expect(partes).toHaveLength(3);
    expect(decodificar(partes[0])).toEqual({ alg: "HS256", typ: "JWT" });
    expect(decodificar(partes[1]).sub).toMatch(/^[0-9a-f-]{36}$/);
    expect(cpf).toMatch(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
  });

  it("gera API key no formato de ambiente de teste", () => {
    const chave = gerarApiKey();

    expect(chave).toMatch(/^sk_test_[A-Za-z0-9]{32}$/);
    expect(gerarApiKey()).not.toBe(chave);
  });

  it("gera user agent a partir do catálogo suportado", () => {
    expect(USER_AGENTS).toContain(gerarUserAgent());
  });

  it("expõe os campos de acesso no contexto da pessoa", () => {
    const ctx = contexto();
    const data = createGeneratorData({ getState: () => estado });
    const values = Object.fromEntries(data.person.fields.map(([label, create]) => [label, create(ctx)]));

    expect(values.Usuário).toBe(ctx.usuario);
    expect(values.Usuário).toMatch(/^[a-z]+\.[a-z]+\d{1,3}$/);
    expect(values["Token JWT"].split(".")).toHaveLength(3);
    expect(values["API key"]).toMatch(/^sk_test_/);
    expect(USER_AGENTS).toContain(values["User agent"]);
  });

  it("mapeia todos os tipos de acesso / rede", () => {
    const ctx = contexto();
    const esperado = {
      username: /^[a-z]+\.[a-z]+\d{1,3}$/,
      jwt: /^[\w-]+\.[\w-]+\.[\w-]{43}$/,
      apiKey: /^sk_test_[A-Za-z0-9]{32}$/,
      userAgent: /.+/,
      password: /^.{12}$/
    };

    Object.entries(esperado).forEach(([type, pattern]) => {
      expect(String(generateMappedValue(type, ctx))).toMatch(pattern);
    });
    ["username", "jwt", "apiKey", "userAgent"].forEach((type) => {
      expect(MAPPING_TYPES.some(([value]) => value === type)).toBe(true);
    });
  });
});
