import { afterEach, describe, expect, it } from "vitest";
import { MAPPING_TYPES } from "../src/scripts/data/mapping-types.js";
import {
  cnpjInvalido,
  cpfInvalido,
  createGeneratorData,
  createGeneratorData as buildData,
  gerarApiKey,
  gerarCartaoCredito,
  gerarChavePix,
  gerarCnh,
  gerarCoordenadas,
  gerarCtps,
  gerarDataAdmissao,
  gerarDataNascimento,
  gerarDadosBancarios,
  gerarEmailPessoa,
  gerarIp,
  gerarMacAddress,
  gerarNacionalidade,
  gerarNaturalidade,
  gerarNomeUsuario,
  gerarPesoAltura,
  gerarPis,
  gerarSenha,
  gerarSegundoEmail,
  gerarTituloEleitor,
  gerarTokenJwt,
  gerarUuid,
  generateMappedValue,
  parseAgeRange,
  validarCNPJ,
  validarCPF,
  validarLuhn,
  validarPis,
  validarTituloEleitor
} from "../src/scripts/generators.js";
import { resetRandomSource, withSeed } from "../src/scripts/domain/random-source.js";

afterEach(() => {
  resetRandomSource();
});

function contexto() {
  return createGeneratorData({
    getState: () => ({ sigla: "SP", nome: "São Paulo", cidades: ["São Paulo", "Campinas"], ddds: ["11", "19"] })
  }).person.context();
}

function idade(dataTexto) {
  const [dia, mes, ano] = dataTexto.split("/").map(Number);
  const hoje = new Date();
  let anos = hoje.getFullYear() - ano;
  const aindaNaoFez = hoje.getMonth() + 1 < mes || (hoje.getMonth() + 1 === mes && hoje.getDate() < dia);
  if (aindaNaoFez) anos -= 1;
  return anos;
}

describe("pessoa física - geradores", () => {
  it("gera telefones fixo e WhatsApp no formato brasileiro", () => {
    const ctx = contexto();
    const data = createGeneratorData({
      getState: () => ctx.estado,
      ddds: ["11"]
    });
    const fixo = data.person.fields.find(([label]) => label === "Telefone fixo")[1](ctx);
    const whatsapp = data.person.fields.find(([label]) => label === "WhatsApp")[1](ctx);

    expect(fixo).toMatch(/^\(1[19]\) \d{4}-\d{4}$/);
    expect(whatsapp).toMatch(/^\(1[19]\) 9\d{4}-\d{4}$/);
  });

  it("gera um segundo e-mail diferente do principal", () => {
    const email = gerarSegundoEmail("Ana Beatriz", "Silva Costa");

    expect(email).toMatch(/^ana\d+\.silvacosta@[a-z.]+$/);
    expect(email).not.toMatch(/gmail\.com$/);
  });

  it("gera nacionalidade, naturalidade, estado civil, tipo sanguíneo e peso/altura", () => {
    expect(gerarNacionalidade()).toEqual(expect.any(String));
    const naturalidade = gerarNaturalidade({ sigla: "SP", cidades: ["São Paulo"] });
    expect(naturalidade).toBe("São Paulo - SP");
    expect(gerarPesoAltura()).toMatch(/^\d{2,3} kg \/ 1,\d{2} m$/);
  });

  it("gera CNH coerente com emissão e validade de dez anos", () => {
    const cnh = gerarCnh();

    expect(cnh.numero).toMatch(/^\d{11}$/);
    expect(cnh.categoria).toEqual(expect.any(String));
    expect(cnh.emissao).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    const [dia, mes, ano] = cnh.emissao.split("/").map(Number);
    const [diaValidade, mesValidade, anoValidade] = cnh.validade.split("/").map(Number);
    expect({ dia: diaValidade, mes: mesValidade, ano: anoValidade })
      .toEqual({ dia, mes, ano: ano + 10 });
  });

  it("gera PIS/PASEP válido com dígito verificador", () => {
    const valores = Array.from({ length: 20 }, () => gerarPis());

    expect(valores.every((valor) => /^\d{3}\.\d{5}\.\d{2}-\d$/.test(valor))).toBe(true);
    expect(valores.every(validarPis)).toBe(true);
    expect(validarPis("123.45678.90-1")).toBe(false);
    expect(validarPis("123")).toBe(false);
    expect(gerarPis(false)).toMatch(/^\d{11}$/);
  });

  it("gera CTPS e título de eleitor válidos", () => {
    expect(gerarCtps()).toMatch(/^\d{7}\/\d{4}-\d$/);

    const titulos = Array.from({ length: 20 }, () => gerarTituloEleitor({ sigla: "SP" }));
    expect(titulos.every((titulo) => /^\d{4} \d{4} \d{4}$/.test(titulo))).toBe(true);
    expect(titulos.every(validarTituloEleitor)).toBe(true);
    expect(validarTituloEleitor("0000 0000 0000")).toBe(false);
    expect(validarTituloEleitor("123")).toBe(false);
  });

  it("gera datas de admissão e nascimento dentro das faixas configuradas", () => {
    expect(gerarDataAdmissao()).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    for (let index = 0; index < 40; index += 1) {
      const idadeGerada = idade(gerarDataNascimento({ minAge: 25, maxAge: 34 }));
      expect(idadeGerada).toBeGreaterThanOrEqual(25);
      expect(idadeGerada).toBeLessThanOrEqual(34);
    }
    expect(parseAgeRange("18-24")).toEqual({ minAge: 18, maxAge: 24 });
    expect(parseAgeRange("todas")).toEqual({ minAge: 18, maxAge: 80 });
    expect(parseAgeRange("inválido")).toEqual({ minAge: 18, maxAge: 80 });
    expect(parseAgeRange({ minAge: 20, maxAge: 30 })).toEqual({ minAge: 20, maxAge: 30 });
    expect(parseAgeRange({ minAge: "x", maxAge: 30 })).toEqual({ minAge: 18, maxAge: 80 });
  });

  it("gera dados bancários coerentes e saldo formatado", () => {
    const banco = gerarDadosBancarios();

    expect(banco.banco).toEqual(expect.any(String));
    expect(banco.agencia).toMatch(/^\d{4}-\d$/);
    expect(banco.conta).toMatch(/^\d{7}-\d$/);
    expect(banco.saldo).toMatch(/^R\$ [\d.]+,\d{2}$/);
  });

  it("gera chaves Pix para todos os tipos suportados", () => {
    const ctx = { nome: "Ana", sobrenome: "Silva", estado: { ddds: ["11"] } };

    expect(validarCPF(gerarChavePix("cpf", ctx))).toBe(true);
    expect(validarCNPJ(gerarChavePix("cnpj", ctx))).toBe(true);
    expect(gerarChavePix("email", ctx)).toMatch(/^ana\.silva\d+@/);
    expect(gerarChavePix("telefone", ctx)).toMatch(/^\+55119\d{8}$/);
    expect(gerarChavePix("aleatoria", ctx)).toMatch(/^[a-z0-9]{32}$/);
    expect(gerarChavePix("desconhecido", ctx).length).toBeGreaterThan(0);
  });

  it("gera cartão de crédito de teste com número Luhn, bandeira, validade e CVV", () => {
    const cartoes = Array.from({ length: 40 }, gerarCartaoCredito);

    expect(cartoes.every((cartao) => validarLuhn(cartao.numero))).toBe(true);
    expect(cartoes.every((cartao) => ["Visa", "Mastercard", "Elo", "American Express"].includes(cartao.bandeira))).toBe(true);
    expect(cartoes.every((cartao) => /^\d{2}\/\d{2}$/.test(cartao.validade))).toBe(true);
    expect(cartoes.every((cartao) => /^\d{3,4}$/.test(cartao.cvv))).toBe(true);
    expect(validarLuhn("4111 1111 1111 1111")).toBe(true);
    expect(validarLuhn("4111 1111 1111 1112")).toBe(false);
    expect(validarLuhn("123")).toBe(false);
  });

  it("gera senhas respeitando tamanho e classes configuradas", () => {
    const completa = gerarSenha({ length: 16 });
    expect(completa).toHaveLength(16);
    expect(completa).toMatch(/[A-Z]/);
    expect(completa).toMatch(/[a-z]/);
    expect(completa).toMatch(/\d/);
    expect(completa).toMatch(/[!@#$%&*?\-_=+]/);

    const numerica = gerarSenha({ length: 8, upper: false, lower: false, digits: true, symbols: false });
    expect(numerica).toMatch(/^\d{8}$/);

    const apenasMinusculas = gerarSenha({ length: 10, upper: false, lower: false, digits: false, symbols: false });
    expect(apenasMinusculas).toMatch(/^[a-z]{10}$/);

    expect(gerarSenha({ length: 2 })).toHaveLength(4);
    expect(gerarSenha({ length: 200 })).toHaveLength(64);
  });

  it("gera UUID, IP, MAC e coordenadas válidos", () => {
    expect(gerarUuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(gerarIp("ipv4")).toMatch(/^(\d{1,3}\.){3}\d{1,3}$/);
    expect(gerarIp("ipv6")).toMatch(/^([0-9a-f]{4}:){7}[0-9a-f]{4}$/);
    expect(gerarMacAddress()).toMatch(/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/);
    const coordenadas = gerarCoordenadas();
    expect(Number(coordenadas.latitude)).toBeGreaterThanOrEqual(-90);
    expect(Number(coordenadas.latitude)).toBeLessThanOrEqual(90);
    expect(Number(coordenadas.longitude)).toBeGreaterThanOrEqual(-180);
    expect(Number(coordenadas.longitude)).toBeLessThanOrEqual(180);
  });

  it("gera CPF e CNPJ inválidos para testes negativos", () => {
    for (let index = 0; index < 30; index += 1) {
      expect(validarCPF(cpfInvalido())).toBe(false);
      expect(validarCNPJ(cnpjInvalido())).toBe(false);
    }
    expect(cpfInvalido(false)).toMatch(/^\d{11}$/);
    expect(cnpjInvalido(false)).toMatch(/^\d{14}$/);
  });

  it("gera dados de acesso e rede para QA", () => {
    expect(gerarTokenJwt().split(".")).toHaveLength(3);
    expect(gerarApiKey()).toMatch(/^sk_test_[A-Za-z0-9]{32}$/);
    expect(gerarNomeUsuario("Ana Beatriz", "Silva Costa")).toMatch(/^ana\.silva\d+$/);
  });
});

describe("pessoa física - contexto e opções", () => {
  it("usa endereço externo validado no contexto da Pessoa", () => {
    const data = createGeneratorData({
      getAddressOverride: () => ({
        cep: "89010025",
        state: "SC",
        city: "Blumenau",
        neighborhood: "Centro",
        street: "Rua Doutor Luiz de Freitas Melro",
        latitude: "-26.9244749",
        longitude: "-49.0629788"
      })
    });

    const ctx = data.person.context();
    const values = Object.fromEntries(data.person.fields.map(([label, create]) => [label, create(ctx)]));

    expect(ctx.cep).toBe("89010025");
    expect(ctx.cidade).toBe("Blumenau");
    expect(ctx.estado.sigla).toBe("SC");
    expect(ctx.bairro).toBe("Centro");
    expect(ctx.endereco).toBe("Rua Doutor Luiz de Freitas Melro");
    expect(ctx.coordenadas).toEqual({
      latitude: "-26.9244749",
      longitude: "-49.0629788"
    });
    expect(values.CEP).toBe("89010025");
    expect(values.Cidade).toBe("Blumenau");
  });

  it("gera primeiro nome compatível com o sexo selecionado", () => {
    const nomesFemininos = new Set([
      "Ana Beatriz", "Mariana", "Julia", "Beatriz", "Camila", "Larissa", "Isabela",
      "Aline", "Leticia", "Sofia", "Helena", "Manuela", "Amanda", "Bianca",
      "Eduarda", "Fabiana", "Giovana", "Karen", "Livia", "Nicole", "Priscila",
      "Talita", "Valentina", "Vitoria", "Yasmin", "Alice Maria", "Maria Clara",
      "Maria Eduarda", "Alessandra", "Cecilia", "Heloisa",
      "Isadora", "Joana", "Laura", "Raquel", "Sara"
    ]);
    const nomesMasculinos = new Set([
      "Carlos Eduardo", "Rafael", "Lucas", "Pedro Henrique", "Gustavo", "Felipe",
      "Thiago", "Bruno", "Mateus", "Joao Vitor", "Diego", "Vinicius", "Arthur",
      "Caio", "Daniel", "Enzo", "Gabriel", "Henrique", "Igor", "Joaquim",
      "Leonardo", "Marcelo", "Otavio", "Rodrigo", "Samuel", "Wesley", "Joao Gabriel",
      "Luiz Felipe", "Bernardo", "Davi", "Emanuel", "Fernando", "Miguel",
      "Nicolas", "Theo", "Yuri"
    ]);

    for (let index = 0; index < 20; index++) {
      const feminino = createGeneratorData({ getGender: () => "Feminino" }).person.context();
      const masculino = createGeneratorData({ getGender: () => "Masculino" }).person.context();
      expect(nomesFemininos.has(feminino.nome)).toBe(true);
      expect(nomesMasculinos.has(masculino.nome)).toBe(true);
    }
  });

  it("respeita sexo, faixa etária, cidade e regras de senha", () => {
    const data = createGeneratorData({
      getState: () => ({ sigla: "SP", nome: "São Paulo", cidades: ["São Paulo", "Campinas"], ddds: ["11"] }),
      getGender: () => "Feminino",
      getAgeRange: () => ({ minAge: 30, maxAge: 30 }),
      getCity: () => "Campinas",
      getPixType: () => "email",
      getPasswordRules: () => ({ length: 6, upper: false, lower: true, digits: false, symbols: false })
    });
    const ctx = data.person.context();
    const values = Object.fromEntries(data.person.fields.map(([label, create]) => [label, create(ctx)]));

    expect(ctx.sexo).toBe("Feminino");
    expect(ctx.cidade).toBe("Campinas");
    expect(idade(values["Data nasc."])).toBe(30);
    expect(values["Chave Pix"]).toMatch(/@/);
    expect(values.Senha).toMatch(/^[a-z]{6}$/);
  });

  it("normaliza o sexo informado e sorteia quando o valor é inválido", () => {
    const sexoPara = (getGender) => createGeneratorData({ getGender }).person.context().sexo;

    expect(sexoPara(() => "Masculino")).toBe("Masculino");
    expect(sexoPara(() => "m")).toBe("Masculino");
    expect(sexoPara(() => "male")).toBe("Masculino");
    expect(sexoPara(() => "female")).toBe("Feminino");
    expect(["Feminino", "Masculino"]).toContain(sexoPara(() => "outro"));
    expect(["Feminino", "Masculino"]).toContain(sexoPara(() => ""));
  });

  it("aplica pontuação do CPF ao CPF válido e ao CPF inválido", () => {
    const formatado = createGeneratorData({ getCpfFormatted: () => true }).person.fields;
    const semFormatacao = createGeneratorData({ getCpfFormatted: () => false }).person.fields;
    const ctx = createGeneratorData().person.context();

    const cpfFormatado = formatado.find(([label]) => label === "CPF")[1](ctx);
    const cpfInvalidoFormatado = formatado.find(([label]) => label === "CPF inválido")[1](ctx);
    const cpfSemPontos = semFormatacao.find(([label]) => label === "CPF")[1](ctx);
    const cpfInvalidoSemPontos = semFormatacao.find(([label]) => label === "CPF inválido")[1](ctx);

    expect(cpfFormatado).toMatch(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
    expect(validarCPF(cpfFormatado)).toBe(true);
    expect(cpfInvalidoFormatado).toMatch(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
    expect(validarCPF(cpfInvalidoFormatado)).toBe(false);
    expect(cpfSemPontos).toMatch(/^\d{11}$/);
    expect(validarCPF(cpfSemPontos)).toBe(true);
    expect(cpfInvalidoSemPontos).toMatch(/^\d{11}$/);
    expect(validarCPF(cpfInvalidoSemPontos)).toBe(false);
  });

  it("resolve cidade conhecida para o estado correspondente", () => {
    const ctx = createGeneratorData({
      getState: () => ({ sigla: "SP", nome: "São Paulo", cidades: ["Campinas"], ddds: ["11"] }),
      getCity: () => "Rio de Janeiro"
    }).person.context();

    expect(ctx.cidade).toBe("Rio de Janeiro");
    expect(ctx.estado.sigla).toBe("RJ");
  });

  it("preenche valores derivados quando o contexto parcial não os informa", () => {
    const data = createGeneratorData();
    const ctx = {
      nome: "Ana",
      sobrenome: "Silva",
      estado: { sigla: "SP", nome: "São Paulo", cidades: ["São Paulo"], ddds: ["11"] },
      mae: "Maria",
      pai: "José",
      cep: "00000-000",
      endereco: "Rua X",
      numero: "1",
      bairro: "Centro",
      cidade: "São Paulo",
      dataNascimento: "01/01/1990",
      usuario: ""
    };
    const values = Object.fromEntries(data.person.fields.map(([label, create]) => [label, create(ctx)]));

    expect(values.CNH).toMatch(/^\d{11}$/);
    expect(values.Banco).toEqual(expect.any(String));
    expect(values["Cartão (teste)"]).toMatch(/^\d{4} /);
    expect(values.Usuário).toMatch(/^[a-z]+\.[a-z]+\d{1,3}$/);
    expect(values.Latitude).toMatch(/^-?\d+\.\d{6}$/);
  });

  it("aplica valores padrão em geradores com entradas vazias", () => {
    expect(gerarEmailPessoa()).toMatch(/^contato\.teste\d+@/);
    expect(gerarSegundoEmail()).toMatch(/^contato\d+\.teste@/);
    expect(gerarNaturalidade()).toMatch(/ - [A-Z]{2}$/);
    expect(gerarTituloEleitor()).toMatch(/^\d{4} \d{4} \d{4}$/);
    expect(parseAgeRange(undefined)).toEqual({ minAge: 18, maxAge: 80 });
    expect(gerarSenha({ length: "inválido" })).toHaveLength(12);
  });

  it("mantém CNH, banco, cartão e coordenadas coerentes entre campos", () => {
    const ctx = contexto();
    const data = createGeneratorData();
    const values = Object.fromEntries(data.person.fields.map(([label, create]) => [label, create(ctx)]));

    expect(values.CNH).toBe(ctx.cnh.numero);
    expect(values["Emissão CNH"]).toBe(ctx.cnh.emissao);
    expect(values.Banco).toBe(ctx.banco.banco);
    expect(values.Agência).toBe(ctx.banco.agencia);
    expect(values["Cartão (teste)"]).toBe(ctx.cartao.numero);
    expect(values.Latitude).toBe(ctx.coordenadas.latitude);
    expect(values.Longitude).toBe(ctx.coordenadas.longitude);
  });

  it("inclui um tipo de mapeamento para cada campo novo de pessoa", () => {
    const tipos = new Set(MAPPING_TYPES.map(([value]) => value));
    const data = createGeneratorData();
    const labels = data.person.fields.map(([label]) => label);
    const novos = [
      "Telefone fixo", "WhatsApp", "Segundo e-mail", "Nacionalidade", "Naturalidade",
      "Estado civil", "Tipo sanguíneo", "Peso / Altura", "CNH", "Categoria CNH",
      "Emissão CNH", "Validade CNH", "PIS/PASEP", "CTPS", "Título de eleitor",
      "Data de admissão", "Banco", "Agência", "Conta", "Saldo", "Chave Pix",
      "Cartão (teste)", "Bandeira", "Validade cartão", "CVV", "Senha", "UUID",
      "IP", "MAC", "Latitude", "Longitude", "CPF inválido"
    ];

    novos.forEach((label) => expect(labels).toContain(label));
    expect(new Set(MAPPING_TYPES.map(([value]) => value)).size).toBe(MAPPING_TYPES.length);
    expect(tipos.has("uuid")).toBe(true);
  });

  it("gera valores mapeados para os novos tipos", () => {
    const ctx = contexto();
    const esperado = {
      fixedPhone: /^\(\d{2}\) \d{4}-\d{4}$/,
      whatsapp: /^\(\d{2}\) 9\d{4}-\d{4}$/,
      secondaryEmail: /@/,
      nationality: /./,
      birthPlace: / - [A-Z]{2}$/,
      maritalStatus: /./,
      bloodType: /^(A|B|AB|O)[+-]$/,
      weightHeight: /kg \/ 1,\d{2} m$/,
      cnh: /^\d{11}$/,
      cnhCategory: /./,
      cnhIssueDate: /^\d{2}\/\d{2}\/\d{4}$/,
      cnhExpiryDate: /^\d{2}\/\d{2}\/\d{4}$/,
      pis: /^\d{3}\.\d{5}\.\d{2}-\d$/,
      ctps: /^\d{7}\/\d{4}-\d$/,
      voterId: /^\d{4} \d{4} \d{4}$/,
      admissionDate: /^\d{2}\/\d{2}\/\d{4}$/,
      bank: /./,
      bankAgency: /^\d{4}-\d$/,
      bankAccount: /^\d{7}-\d$/,
      bankBalance: /^R\$ /,
      pixKey: /./,
      creditCard: /^\d{4} /,
      cardBrand: /./,
      cardExpiry: /^\d{2}\/\d{2}$/,
      cardCvv: /^\d{3,4}$/,
      password: /^.{12}$/,
      maskedValue: /^\d{3}\.\d{3}\.\d{3}-\d{2}$/,
      uuid: /^[0-9a-f-]{36}$/,
      ip: /^(\d{1,3}\.){3}\d{1,3}$/,
      mac: /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/,
      latitude: /^-?\d+\.\d{6}$/,
      longitude: /^-?\d+\.\d{6}$/,
      invalidCpf: /^\d{3}\.\d{3}\.\d{3}-\d{2}$/
    };

    Object.entries(esperado).forEach(([type, pattern]) => {
      expect(String(generateMappedValue(type, ctx))).toMatch(pattern);
    });
    expect(validarCPF(generateMappedValue("invalidCpf", ctx))).toBe(false);
    expect(generateMappedValue("maskedValue", ctx, "", { getCustomMask: () => "##-##" }))
      .toMatch(/^\d{2}-\d{2}$/);
  });

  it("reproduz exatamente os mesmos dados com a mesma seed", () => {
    const gerar = () => withSeed("qa-2026", () => {
      const data = buildData({ getState: () => ({ sigla: "SP", nome: "São Paulo", cidades: ["São Paulo"], ddds: ["11"] }) });
      const ctx = data.person.context();
      return {
        context: ctx,
        fields: data.person.fields.map(([label, create]) => [label, create(ctx)])
      };
    });

    const primeira = gerar();
    const segunda = gerar();
    const outraSeed = withSeed("outra-seed", () => buildData().person.context());

    expect(segunda).toEqual(primeira);
    expect(outraSeed).not.toEqual(primeira.context);
    expect(primeira.context.estado.sigla).toBe("SP");
  });
});
