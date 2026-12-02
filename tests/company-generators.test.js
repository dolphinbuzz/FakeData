import { describe, expect, it } from "vitest";
import { MAPPING_TYPES } from "../src/scripts/data/mapping-types.js";
import { PORTES_EMPRESA, REGIMES_TRIBUTARIOS, STATUS_CADASTRAL } from "../src/scripts/data/company-data.js";
import {
  cnpjInvalido,
  createGeneratorData,
  generateMappedValue,
  gerarAlvaraFuncionamento,
  gerarCapitalSocial,
  gerarCnae,
  gerarInscricaoMunicipal,
  gerarNomeFantasia,
  gerarNumeroFuncionarios,
  gerarPorte,
  gerarRegimeTributario,
  gerarSocios,
  gerarStatusCadastral,
  validarCNPJ
} from "../src/scripts/generators.js";

const estado = { sigla: "SP", nome: "São Paulo", cidades: ["São Paulo"], ddds: ["11"] };

function contexto() {
  return createGeneratorData({ getState: () => estado }).company.context();
}

describe("empresa - geradores", () => {
  it("gera nome fantasia a partir da marca", () => {
    expect(gerarNomeFantasia("Horizonte")).toMatch(/^Horizonte \w+$/);
    expect(gerarNomeFantasia()).toMatch(/\w+ \w+$/);
  });

  it("gera CNAE com código e descrição", () => {
    expect(gerarCnae()).toMatch(/^\d{4}-\d\/\d{2} - .+$/);
  });

  it("gera regime tributário, porte e status cadastral das listas suportadas", () => {
    const regimes = Array.from({ length: 30 }, gerarRegimeTributario);
    const portes = Array.from({ length: 30 }, gerarPorte);
    const status = Array.from({ length: 30 }, gerarStatusCadastral);

    expect(regimes.every((valor) => REGIMES_TRIBUTARIOS.includes(valor))).toBe(true);
    expect(portes.every((valor) => PORTES_EMPRESA.includes(valor))).toBe(true);
    expect(status.every((valor) => STATUS_CADASTRAL.includes(valor))).toBe(true);
  });

  it("gera capital social e número de funcionários coerente com o porte", () => {
    expect(gerarCapitalSocial()).toMatch(/^R\$ [\d.]+,\d{2}$/);
    expect(Number(gerarNumeroFuncionarios("ME"))).toBeGreaterThanOrEqual(1);
    expect(Number(gerarNumeroFuncionarios("ME"))).toBeLessThanOrEqual(9);
    expect(Number(gerarNumeroFuncionarios("EPP"))).toBeGreaterThanOrEqual(10);
    expect(Number(gerarNumeroFuncionarios("EPP"))).toBeLessThanOrEqual(49);
    expect(Number(gerarNumeroFuncionarios("Ltda"))).toBeGreaterThanOrEqual(50);
    expect(Number(gerarNumeroFuncionarios("desconhecido"))).toBeLessThanOrEqual(9);
  });

  it("gera inscrição municipal e alvará", () => {
    expect(gerarInscricaoMunicipal()).toMatch(/^\d{7}-\d$/);
    expect(gerarAlvaraFuncionamento()).toMatch(/^ALV-\d{4}-\d{6}$/);
  });

  it("gera sócios com participações que somam 100%", () => {
    for (let index = 0; index < 20; index += 1) {
      const socios = gerarSocios();
      expect(socios.length).toBeGreaterThanOrEqual(1);
      expect(socios.length).toBeLessThanOrEqual(3);
      expect(socios.reduce((total, socio) => total + socio.participacao, 0)).toBe(100);
      expect(socios.every((socio) => socio.participacao >= 1)).toBe(true);
    }
  });

  it("mantém os campos da empresa coerentes", () => {
    const ctx = contexto();
    const data = createGeneratorData({ getState: () => estado });
    const values = Object.fromEntries(data.company.fields.map(([label, create]) => [label, create(ctx)]));

    expect(ctx.nomeFantasia.startsWith(ctx.nome)).toBe(true);
    expect(values["Nome fantasia"]).toBe(ctx.nomeFantasia);
    expect(values.CNAE).toBe(ctx.cnae);
    expect(values["Regime tributário"]).toBe(ctx.regimeTributario);
    expect(values.Porte).toBe(ctx.porte);
    expect(values["Capital social"]).toBe(ctx.capitalSocial);
    expect(values.Funcionários).toBe(ctx.funcionarios);
    expect(values["Inscrição municipal"]).toBe(ctx.inscricaoMunicipal);
    expect(values["Alvará de funcionamento"]).toBe(ctx.alvara);
    expect(values["Status cadastral"]).toBe(ctx.statusCadastral);
    expect(values.Sócios).toContain(ctx.responsavelLegal);
    expect(values["Responsável legal"]).toBe(ctx.responsavelLegal);
  });

  it("gera CNPJ inválido para testes negativos", () => {
    for (let index = 0; index < 20; index += 1) {
      const valor = generateMappedValue("invalidCnpj", contexto());
      expect(valor).toMatch(/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/);
      expect(validarCNPJ(valor)).toBe(false);
    }
    expect(validarCNPJ(cnpjInvalido(false))).toBe(false);
  });

  it("mapeia todos os novos tipos de empresa", () => {
    const ctx = contexto();
    const esperado = {
      tradeName: / \w+$/,
      cnae: /^\d{4}-\d\/\d{2} - /,
      taxRegime: /^(Simples Nacional|Lucro Presumido|Lucro Real)$/,
      companySize: /^(ME|EPP|Ltda)$/,
      shareCapital: /^R\$ /,
      employeeCount: /^\d+$/,
      municipalRegistration: /^\d{7}-\d$/,
      businessLicense: /^ALV-/,
      registrationStatus: /^(Ativa|Baixada|Suspensa|Inapta)$/,
      partners: /\(\d+%\)/,
      legalRepresentative: / /,
      invalidCnpj: /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/
    };

    Object.entries(esperado).forEach(([type, pattern]) => {
      expect(String(generateMappedValue(type, ctx))).toMatch(pattern);
    });
    expect(MAPPING_TYPES.some(([value]) => value === "cnae")).toBe(true);
    expect(MAPPING_TYPES.some(([value]) => value === "invalidCnpj")).toBe(true);
  });
});
