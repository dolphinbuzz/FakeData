import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MODEL_YEARS } from "../src/scripts/data/vehicle-catalog.js";
import { MAPPING_TYPES } from "../src/scripts/data/mapping-types.js";
import {
  cnpj,
  cpf,
  createGeneratorData,
  digits,
  gerarAno,
  gerarChassi,
  gerarEmailPessoa,
  gerarNomeFiliacao,
  gerarPlaca,
  gerarRenavam,
  gerarSite,
  generateMappedValue,
  letters,
  normalizar,
  pad,
  randomInt,
  validarCNPJ,
  validarCPF,
  validarChassi,
  validarPlaca,
  validarRenavam
} from "../src/scripts/generators.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("geradores", () => {
  it("gera CPFs válidos formatados e sem máscara", () => {
    expect(validarCPF(cpf())).toBe(true);
    expect(validarCPF(cpf(false))).toBe(true);
    expect(validarCPF("111.111.111-11")).toBe(false);
  });

  it("gera CNPJs válidos nos formatos numérico e alfanumérico", () => {
    expect(validarCNPJ(cnpj())).toBe(true);
    expect(validarCNPJ(cnpj(false, true))).toBe(true);
    expect(validarCNPJ("00.000.000/0000-00")).toBe(false);
    expect(validarCNPJ("12.345.678/0001-90")).toBe(false);
  });

  it("pontua o CNPJ alfanumérico como XX.XXX.XXX/XXXX-DV (IN RFB 2.229/2024)", () => {
    // 12 posições alfanuméricas maiúsculas (raiz + ordem) e 2 dígitos verificadores numéricos.
    const mascara = /^[A-Z0-9]{2}\.[A-Z0-9]{3}\.[A-Z0-9]{3}\/[A-Z0-9]{4}-\d{2}$/;
    for (let i = 0; i < 200; i += 1) {
      const formatado = cnpj(true, true);
      expect(formatado).toMatch(mascara);
      expect(validarCNPJ(formatado)).toBe(true);
      const semPontuacao = cnpj(false, true);
      expect(semPontuacao).toMatch(/^[A-Z0-9]{12}\d{2}$/);
      expect(validarCNPJ(semPontuacao)).toBe(true);
    }
  });

  it("cria dados sem depender do DOM", () => {
    const state = { sigla: "SP", nome: "São Paulo", cidades: ["São Paulo"], ddds: ["11"] };
    const data = createGeneratorData({ getState: () => state, ddds: ["11"] });
    const context = data.person.context();
    const result = Object.fromEntries(data.person.fields.map(([label, create]) => [label, create(context)]));

    for (const value of Object.values(result)) {
      expect(value).toBeTruthy();
    }
    expect(result.Estado).toBe("SP - São Paulo");
    expect(result.Nome).toBe(`${context.nome} ${context.sobrenome}`);
    expect(context.sobrenome.split(/\s+/)).toHaveLength(2);
    expect(context.sobrenome.split(/\s+/)[0]).not.toBe(context.sobrenome.split(/\s+/)[1]);
    expect(result.Telefone).toMatch(/^\(11\) 9\d{4}-\d{4}$/);
    expect(generateMappedValue("city", context, "", { ddds: ["11"] })).toBe("São Paulo");
    const companyData = createGeneratorData({ getState: () => state, ddds: ["11"] });
    for (const definition of [companyData.vehicle, companyData.company]) {
      const generatedContext = definition.context();
      definition.fields.forEach(([, create]) => expect(create(generatedContext)).toBeTruthy());
    }
  });

  it("gera ano coerente com o modelo default do veículo", () => {
    const data = createGeneratorData();
    const context = data.vehicle.context();
    const [primeiroAno, ultimoAno] =
      DEFAULT_MODEL_YEARS[`${context.marca}|${context.modelo}`.toLocaleLowerCase()];
    const anoField = data.vehicle.fields.find(([label]) => label === "Ano");

    expect(context.ano).toBeGreaterThanOrEqual(primeiroAno);
    expect(context.ano).toBeLessThanOrEqual(ultimoAno);
    expect(anoField[1](context)).toBe(`${context.ano}/${context.ano + 1}`);
  });

  it("usa gerarAno quando o catálogo do gerador não tem faixa de ano", () => {
    // O catálogo do usuário fica depois do padrão: 0,999 sorteia a marca personalizada.
    vi.spyOn(Math, "random").mockReturnValue(0.999);
    const data = createGeneratorData({
      getVehicleCatalog: () => [{ marca: "Marca X", modelos: ["Modelo Y"] }],
    });
    const context = data.vehicle.context();
    const anoField = data.vehicle.fields.find(([label]) => label === "Ano");

    vi.restoreAllMocks();
    expect(context.marca).toBe("Marca X");
    expect(context.ano).toBeUndefined();
    expect(anoField[1](context)).toMatch(/^20\d{2}\/20\d{2}$/);
  });

  it("reaproveita o ano do veículo em generateMappedValue", () => {
    const context = createGeneratorData().person.context();
    const vehicleContext = { marca: "Toyota", modelo: "Corolla", ano: 2024 };

    expect(generateMappedValue("year", context, "", { vehicleContext })).toBe("2024/2025");
  });

  it("deriva o ano do modelo quando o vehicleContext não traz ano", () => {
    const context = createGeneratorData().person.context();
    const value = generateMappedValue("year", context, "", {
      vehicleContext: { marca: "Toyota", modelo: "Corolla" },
    });

    const [ano] = value.split("/");
    expect(Number(ano)).toBeGreaterThanOrEqual(2020);
    expect(Number(ano)).toBeLessThanOrEqual(2026);
  });

  it("usa gerarAno em generateMappedValue quando o catálogo não tem ano", () => {
    const context = createGeneratorData().person.context();
    const value = generateMappedValue("year", context, "", {
      getVehicleCatalog: () => [{ marca: "Marca X", modelos: ["Modelo Y"] }],
    });

    expect(value).toMatch(/^20\d{2}\/20\d{2}$/);
  });

  it("expõe títulos, rótulos e campos estáveis para os três geradores", () => {
    const data = createGeneratorData();

    expect(data.person.title).toBe("Pessoa gerada");
    expect(data.person.label).toBe("Pessoa");
    expect(data.person.fields.map(([label]) => label)).toEqual([
      "Nome",
      "CPF",
      "RG",
      "Sexo",
      "E-mail",
      "Telefone",
      "Data nasc.",
      "Mãe",
      "Pai",
      "CEP",
      "Endereço",
      "Número",
      "Bairro",
      "Cidade",
      "Estado",
      "Profissão",
      "Renda mensal",
      "Telefone fixo",
      "WhatsApp",
      "Segundo e-mail",
      "Nacionalidade",
      "Naturalidade",
      "Estado civil",
      "Tipo sanguíneo",
      "Peso / Altura",
      "CNH",
      "Categoria CNH",
      "Emissão CNH",
      "Validade CNH",
      "PIS/PASEP",
      "CTPS",
      "Título de eleitor",
      "Data de admissão",
      "Banco",
      "Agência",
      "Conta",
      "Saldo",
      "Chave Pix",
      "Cartão (teste)",
      "Bandeira",
      "Validade cartão",
      "CVV",
      "Senha",
      "Usuário",
      "Token JWT",
      "API key",
      "User agent",
      "Valor com máscara",
      "UUID",
      "IP",
      "MAC",
      "Latitude",
      "Longitude",
      "CPF inválido"
    ]);

    expect(data.vehicle.title).toBe("Veículo gerado");
    expect(data.vehicle.label).toBe("Veículo");
    expect(data.vehicle.fields.map(([label]) => label)).toEqual([
      "Marca",
      "Modelo",
      "Placa",
      "Chassi",
      "Ano",
      "Renavam",
      "Cor",
      "UF",
      "Combustível",
      "Câmbio",
      "Portas",
      "Motorização",
      "Quilometragem",
      "Valor FIPE",
      "Data de fabricação",
      "Primeiro licenciamento",
      "IPVA",
      "DPVAT",
      "Seguro"
    ]);

    expect(data.company.title).toBe("Empresa gerada");
    expect(data.company.label).toBe("Empresa");
    expect(data.company.fields.map(([label]) => label)).toEqual([
      "Razão social",
      "CNPJ",
      "Inscrição Estadual",
      "Data de abertura",
      "E-mail",
      "Site",
      "Telefone",
      "Segmento",
      "CEP",
      "Endereço",
      "Número",
      "Bairro",
      "Cidade",
      "Estado",
      "Nome fantasia",
      "CNAE",
      "Regime tributário",
      "Porte",
      "Capital social",
      "Funcionários",
      "Inscrição municipal",
      "Alvará de funcionamento",
      "Status cadastral",
      "Sócios",
      "Responsável legal",
      "CNPJ inválido"
    ]);
  });

  it("oferece um tipo de mapeamento para cada campo gerado", () => {
    const typeByLabel = {
      Nome: "name",
      CPF: "cpf",
      RG: "rg",
      Sexo: "gender",
      "E-mail": "email",
      Telefone: "phone",
      "Data nasc.": "birthDate",
      Mãe: "mother",
      Pai: "father",
      CEP: "cep",
      Endereço: "address",
      Número: "number",
      Bairro: "neighborhood",
      Cidade: "city",
      Estado: "state",
      Profissão: "profession",
      "Renda mensal": "income",
      Marca: "brand",
      Modelo: "model",
      Placa: "plate",
      Chassi: "chassi",
      Ano: "year",
      Renavam: "renavam",
      Cor: "color",
      UF: "state",
      "Razão social": "company",
      CNPJ: "cnpj",
      "Inscrição Estadual": "stateRegistration",
      "Data de abertura": "openingDate",
      Site: "website",
      Segmento: "segment",
      "Telefone fixo": "fixedPhone",
      WhatsApp: "whatsapp",
      "Segundo e-mail": "secondaryEmail",
      Nacionalidade: "nationality",
      Naturalidade: "birthPlace",
      "Estado civil": "maritalStatus",
      "Tipo sanguíneo": "bloodType",
      "Peso / Altura": "weightHeight",
      CNH: "cnh",
      "Categoria CNH": "cnhCategory",
      "Emissão CNH": "cnhIssueDate",
      "Validade CNH": "cnhExpiryDate",
      "PIS/PASEP": "pis",
      CTPS: "ctps",
      "Título de eleitor": "voterId",
      "Data de admissão": "admissionDate",
      Banco: "bank",
      Agência: "bankAgency",
      Conta: "bankAccount",
      Saldo: "bankBalance",
      "Chave Pix": "pixKey",
      "Cartão (teste)": "creditCard",
      Bandeira: "cardBrand",
      "Validade cartão": "cardExpiry",
      CVV: "cardCvv",
      Senha: "password",
      Usuário: "username",
      "Token JWT": "jwt",
      "API key": "apiKey",
      "User agent": "userAgent",
      "Valor com máscara": "maskedValue",
      UUID: "uuid",
      IP: "ip",
      MAC: "mac",
      Latitude: "latitude",
      Longitude: "longitude",
      "CPF inválido": "invalidCpf",
      "Combustível": "fuel",
      "Câmbio": "transmission",
      Portas: "doors",
      "Motorização": "engine",
      Quilometragem: "mileage",
      "Valor FIPE": "fipeValue",
      "Data de fabricação": "manufactureDate",
      "Primeiro licenciamento": "firstLicenseDate",
      IPVA: "ipva",
      DPVAT: "dpvat",
      Seguro: "insurance",
      "Nome fantasia": "tradeName",
      CNAE: "cnae",
      "Regime tributário": "taxRegime",
      Porte: "companySize",
      "Capital social": "shareCapital",
      Funcionários: "employeeCount",
      "Inscrição municipal": "municipalRegistration",
      "Alvará de funcionamento": "businessLicense",
      "Status cadastral": "registrationStatus",
      Sócios: "partners",
      "Responsável legal": "legalRepresentative",
      "CNPJ inválido": "invalidCnpj"
    };
    const data = createGeneratorData();

    Object.values(data).forEach((definition) => {
      definition.fields.forEach(([label]) => {
        const type = typeByLabel[label];
        expect(type, `tipo de mapeamento para "${label}"`).toBeTruthy();
        expect(MAPPING_TYPES.some(([value]) => value === type), `tipo "${type}"`).toBe(true);
      });
    });
  });

  it("gera nomes variados com dois sobrenomes distintos", () => {
    const names = Array.from({ length: 60 }, () => {
      const context = createGeneratorData().person.context();
      const parts = context.sobrenome.split(/\s+/);
      return { ...context, parts };
    });

    expect(new Set(names.map(({ nome }) => nome)).size).toBeGreaterThan(1);
    expect(names.every(({ parts }) => parts.length === 2 && parts[0] !== parts[1])).toBe(true);
    expect(names.every(({ nome, parts }) => `${nome} ${parts.join(" ")}`.split(/\s+/).length >= 3)).toBe(true);
  });

  it("não repete sobrenomes equivalentes ignorando maiúsculas e acentos", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const filiation = gerarNomeFiliacao().trim().split(/\s+/);
    expect(filiation.at(-1)).not.toBe(filiation.at(-2));
  });

  it("mantém e-mails válidos com sobrenomes compostos", () => {
    const email = gerarEmailPessoa("Ana Beatriz", "Silva Costa");
    expect(email).toMatch(/^ana\.silva\.costa\d+@[a-z.]+$/);
    const filiations = Array.from({ length: 30 }, () => gerarNomeFiliacao().trim().split(/\s+/));
    expect(filiations.every((filiation) => filiation.length >= 4)).toBe(true);
    expect(filiations.every((filiation) => filiation.at(-1) !== filiation.at(-2))).toBe(true);
  });

  it("mantém contratos de utilitários e formatos de veículo", () => {
    expect(digits(8)).toMatch(/^\d{8}$/);
    expect(letters(8)).toMatch(/^[A-Z]{8}$/);
    expect(randomInt(4, 4)).toBe(4);
    expect(pad(7)).toBe("07");
    expect(normalizar("João Áureo")).toBe("joao aureo");
    expect(gerarPlaca()).toMatch(/^[A-Z]{3}(?:\d[A-Z]\d{2}|-\d{4})$/);
    expect(validarPlaca("ABC1D23")).toBe(true);
    expect(validarPlaca("ABC-1234")).toBe(true);
    expect(validarPlaca("XYZ9K88")).toBe(true);
    expect(validarPlaca("ABC1234")).toBe(true);
    expect(validarPlaca("")).toBe(false);
    expect(validarPlaca(null)).toBe(false);
    expect(validarPlaca("ABC123")).toBe(false);
    expect(validarPlaca("ABC1D234")).toBe(false);
    expect(validarPlaca("abc1d23")).toBe(true);
    expect(validarPlaca("ABC-123")).toBe(false);
    expect(gerarAno()).toMatch(/^20\d{2}\/20\d{2}$/);
    expect(gerarChassi()).toMatch(/^[A-HJ-NPR-Z0-9]{17}$/);
    expect(gerarSite("São Paulo Teste")).toMatch(/^https:\/\/www\.saopauloteste\d{1,2}\.com\.br$/);
  });

  it("gera chassis VIN válidos com dígito verificador ISO 3779", () => {
    const chassis = Array.from({ length: 30 }, gerarChassi);
    const replacement = chassis[0][8] === "1" ? "2" : "1";

    expect(chassis.every(validarChassi)).toBe(true);
    expect(chassis.every((value) => !/[IOQ]/.test(value))).toBe(true);
    expect(validarChassi(`${chassis[0].slice(0, 8)}${replacement}${chassis[0].slice(9)}`)).toBe(false);
    expect(validarChassi("1M8GDM9AXKP042788")).toBe(true);
    expect(validarChassi("1M8GDM9A0KP042788")).toBe(false);
  });

  it("gera RENAVAMs válidos: 11 dígitos, sem pontuação, DV módulo 11", () => {
    const renavams = Array.from({ length: 30 }, () => gerarRenavam());

    expect(renavams.every(validarRenavam)).toBe(true);
    expect(renavams.every((v) => /^\d{11}$/.test(v))).toBe(true);
    expect(validarRenavam("12345678901")).toBe(false);
  });

  it("gera o Renavam da ficha de veículo sempre sem pontuação", () => {
    const renavam = createGeneratorData({}).vehicle.fields.find(([label]) => label === "Renavam")[1]();
    expect(renavam).toMatch(/^\d{11}$/);
    expect(validarRenavam(renavam)).toBe(true);
  });

  it("rejeita documentos inválidos e aceita entradas mascaradas", () => {
    expect(validarCPF("123")).toBe(false);
    expect(validarCPF(null)).toBe(false);
    expect(validarCPF("529.982.247-25")).toBe(true);
    expect(validarCNPJ("")).toBe(false);
    expect(validarCNPJ("04.252.011/0001-10")).toBe(true);
    expect(validarCNPJ("04.252.011/0001-11")).toBe(false);
    expect(validarRenavam("")).toBe(false);
    expect(validarRenavam("123")).toBe(false);
    expect(validarRenavam("000.000.000-00")).toBe(false);
    expect(validarRenavam("123.456.789-01")).toBe(false);
  });

  it("mapeia tipos especiais e usa fallback para tipos desconhecidos", () => {
    const context = {
      nome: "Ana",
      sobrenome: "Teste",
      mae: "Maria",
      pai: "Joao",
      cep: "01000-000",
      endereco: "Rua A",
      numero: "10",
      bairro: "Centro",
      cidade: "São Paulo",
      estado: { sigla: "SP", nome: "São Paulo", cidades: ["São Paulo"], ddds: ["11"] }
    };
    expect(generateMappedValue("text", context, "checkbox")).toEqual(expect.any(Boolean));
    expect(generateMappedValue("text", context, "radio")).toBe(true);
    expect(generateMappedValue("unknown", context)).toMatch(/^(acme|qa-lab|teste|sandbox|exemplo)\d{2}$/);
    expect(generateMappedValue("chassi", context)).toMatch(/^[A-HJ-NPR-Z0-9]{17}$/);
    expect(generateMappedValue("renavam", context)).toMatch(/^\d{11}$/);
    expect(generateMappedValue("renavam", context)).toMatch(/^\d{11}$/);
    expect(generateMappedValue("brand", context, "", {
      vehicleContext: { marca: "Troller", modelo: "T4" }
    })).toBe("Troller");
    expect(generateMappedValue("model", context, "", {
      vehicleContext: { marca: "Troller", modelo: "T4" }
    })).toBe("T4");
  });

  it("gera valores para todos os campos que não tinham tipo mapeável", () => {
    const context = createGeneratorData().person.context();

    expect(["Preto", "Branco", "Prata", "Azul", "Vermelho", "Cinza", "Verde"])
      .toContain(generateMappedValue("color", context));
    expect(generateMappedValue("color", context, "color")).toMatch(/^#[\dA-F]{6}$/i);
    expect(generateMappedValue("stateRegistration", context)).toMatch(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
    const openingDate = generateMappedValue("openingDate", context);
    expect(openingDate).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(Number(openingDate.slice(-4))).toBeGreaterThanOrEqual(1980);
    expect(Number(openingDate.slice(-4))).toBeLessThanOrEqual(2025);
    expect([
      "Tecnologia", "Varejo", "Consultoria", "Educação", "Saúde",
      "Logística", "Construção", "Alimentos", "Finanças", "Marketing"
    ]).toContain(generateMappedValue("segment", context));
  });
});
