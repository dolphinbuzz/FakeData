// Montagem dos conjuntos de dados (pessoa, empresa, veículo) e valores por tipo de mapeamento.
import { DDDS, ESTADOS } from "../data/estados.js";
import { pickModelYear, pickVehicle } from "../data/vehicle-catalog.js";
import { random } from "../domain/random-source.js";
import { pickRealAddress } from "../domain/real-address.js";
import { COMPANY_SEGMENTS, gerarAlvaraFuncionamento, gerarCapitalSocial, gerarCnae, gerarDataAbertura, gerarEmailEmpresa, gerarInscricaoMunicipal, gerarNomeFantasia, gerarNumeroFuncionarios, gerarPorte, gerarRegimeTributario, gerarSite, gerarSocios, gerarStatusCadastral } from "./company.js";
import { digits, pick, pickDistinct, randomInt, randomWord } from "./core.js";
import { gerarApiKey, gerarCoordenadas, gerarIp, gerarMacAddress, gerarSenha, gerarTokenJwt, gerarUserAgent, gerarUuid, gerarValorMascarado } from "./digital.js";
import { cnpj, cnpjInvalido, cpf, cpfInvalido, gerarCnh, gerarCtps, gerarInscricaoEstadual, gerarPis, gerarRG, gerarTituloEleitor } from "./documents.js";
import { gerarCartaoCredito, gerarChavePix, gerarDadosBancarios } from "./financial.js";
import { PERSON_FEMALE_FIRST_NAMES, PERSON_MALE_FIRST_NAMES, PERSON_SURNAMES, PROFISSOES, gerarDataAdmissao, gerarDataNascimento, gerarEmailPessoa, gerarEstadoCivil, gerarNacionalidade, gerarNaturalidade, gerarNomeFiliacao, gerarNomeUsuario, gerarPesoAltura, gerarSegundoEmail, gerarTelefoneCelular, gerarTelefoneFixo, gerarTipoSanguineo, gerarWhatsapp, normalizarSexo, parseAgeRange, resolverLocalidadePessoa } from "./person.js";
import { VEHICLE_COLORS, gerarAno, gerarCambio, gerarChassi, gerarCombustivel, gerarDataFabricacao, gerarDataLicenciamento, gerarDpvat, gerarIpva, gerarMotorizacao, gerarPlaca, gerarPortas, gerarQuilometragem, gerarRenavam, gerarSeguro, gerarValorFipe } from "./vehicle.js";

// Ruas e bairros genéricos: só para CEP geral de cidade pequena (rua/bairro nulos) e para
// cidade digitada que não está na lista de CEPs reais.
const GENERIC_STREETS = ["Rua das Flores", "Avenida Brasil", "Rua das Acácias", "Avenida Central", "Rua do Comércio"];
const GENERIC_NEIGHBORHOODS = ["Centro", "Jardim América", "Vila Nova", "Bela Vista", "Jardim Paulista"];

function formatCep(value) {
  const cep = String(value || "").replace(/\D/g, "");
  return cep.length === 8 ? `${cep.slice(0, 5)}-${cep.slice(5)}` : String(value || "");
}

// Mesmo formato de gerarCoordenadas (6 casas), venha a coordenada da API ou da lista.
function formatCoordinate(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(6) : String(value);
}

// Endereço sorteado da lista local por padrão (determinístico com seed). O painel troca
// por um provedor que entrega os endereços já atualizados pela BrasilAPI.
function defaultRealAddress(estado, cidade) {
  return pickRealAddress({ uf: estado && estado.sigla, city: cidade, cities: estado && estado.cidades });
}

export function createGeneratorData({
  getState = () => pick(ESTADOS),
  ddds = DDDS,
  getCpfFormatted = () => true,
  getCnpjFormatted = () => true,
  getCnpjAlphanumeric = () => false,
  getVehicleCatalog = () => [],
  getGender = () => "",
  getAgeRange = () => ({ minAge: 18, maxAge: 80 }),
  getCity = () => "",
  getPixType = () => "aleatoria",
  getPasswordRules = () => ({ length: 12, upper: true, lower: true, digits: true, symbols: true }),
  getCustomMask = () => "###.###.###-##",
  getAddressOverride = () => null,
  getRealAddress = defaultRealAddress
} = {}) {
  // CEP, rua, bairro, cidade, UF e coordenadas do mesmo lugar, ou null quando não há
  // CEP real para a cidade pedida.
  function realAddressFields(estadoBase, cidadeInformada) {
    const real = getRealAddress(estadoBase, cidadeInformada);
    if (!real) return null;
    return {
      // Mantém o objeto de UF recebido quando é a mesma UF (pode trazer DDDs próprios).
      estado: estadoBase && estadoBase.sigla === real.state
        ? estadoBase
        : ESTADOS.find((item) => item.sigla === real.state) || estadoBase,
      cidade: real.city,
      cep: formatCep(real.cep),
      endereco: real.street || pick(GENERIC_STREETS),
      bairro: real.neighborhood || "Centro",
      coordenadas: real.latitude && real.longitude
        ? { latitude: formatCoordinate(real.latitude), longitude: formatCoordinate(real.longitude) }
        : gerarCoordenadas()
    };
  }

  function genericAddressFields(estado, cidade) {
    return {
      estado,
      cidade,
      cep: `${digits(5)}-${digits(3)}`,
      endereco: pick(GENERIC_STREETS),
      bairro: pick(GENERIC_NEIGHBORHOODS),
      coordenadas: gerarCoordenadas()
    };
  }

  // Ordem de prioridade: CEP digitado (consultado na API) > CEP real da lista > genérico.
  function personAddress() {
    const estadoSelecionado = getState();
    const cidadeInformada = String(getCity() || "").trim();
    const addressOverride = getAddressOverride();
    if (!addressOverride) {
      const real = realAddressFields(estadoSelecionado, cidadeInformada);
      if (real) return real;
    }
    const localidade = resolverLocalidadePessoa(estadoSelecionado, cidadeInformada);
    if (!addressOverride) return genericAddressFields(localidade.estado, localidade.cidade);
    const estadoEndereco = typeof addressOverride.state === "string"
      ? ESTADOS.find((item) => item.sigla === String(addressOverride.state).toUpperCase()) || localidade.estado
      : localidade.estado;
    const coordenadasEndereco = addressOverride.latitude && addressOverride.longitude
      ? { latitude: addressOverride.latitude, longitude: addressOverride.longitude }
      : null;
    return {
      estado: estadoEndereco,
      cidade: addressOverride.city || localidade.cidade,
      cep: addressOverride.cep || `${digits(5)}-${digits(3)}`,
      endereco: addressOverride.street || pick(GENERIC_STREETS),
      bairro: addressOverride.neighborhood || pick(GENERIC_NEIGHBORHOODS),
      coordenadas: coordenadasEndereco || gerarCoordenadas()
    };
  }

  function personContext() {
    const sexo = normalizarSexo(getGender()) || pick(["Feminino", "Masculino"]);
    const nome = pick(sexo === "Feminino" ? PERSON_FEMALE_FIRST_NAMES : PERSON_MALE_FIRST_NAMES);
    const sobrenome = pickDistinct(PERSON_SURNAMES, 2).join(" ");
    const endereco = personAddress();
    return {
      nome, sobrenome, sexo, mae: gerarNomeFiliacao(), pai: gerarNomeFiliacao(),
      cep: endereco.cep,
      endereco: endereco.endereco,
      numero: String(randomInt(10, 1999)),
      bairro: endereco.bairro,
      cidade: endereco.cidade,
      estado: endereco.estado,
      dataNascimento: gerarDataNascimento(parseAgeRange(getAgeRange())),
      usuario: gerarNomeUsuario(nome, sobrenome),
      cnh: gerarCnh(),
      banco: gerarDadosBancarios(),
      cartao: gerarCartaoCredito(),
      coordenadas: endereco.coordenadas
    };
  }

  return {
    person: {
      title: "Pessoa gerada",
      label: "Pessoa",
      context: personContext,
      fields: [
        ["Nome", (ctx) => `${ctx.nome} ${ctx.sobrenome}`],
        ["CPF", () => cpf(getCpfFormatted())],
        ["RG", () => gerarRG()],
        ["Sexo", (ctx) => ctx.sexo],
        ["E-mail", (ctx) => gerarEmailPessoa(ctx.nome, ctx.sobrenome)],
        ["Telefone", (ctx) => gerarTelefoneCelular(ctx.estado, ddds)],
        ["Data nasc.", (ctx) => ctx.dataNascimento],
        ["Mãe", (ctx) => ctx.mae], ["Pai", (ctx) => ctx.pai], ["CEP", (ctx) => ctx.cep],
        ["Endereço", (ctx) => ctx.endereco], ["Número", (ctx) => ctx.numero], ["Bairro", (ctx) => ctx.bairro],
        ["Cidade", (ctx) => ctx.cidade], ["Estado", (ctx) => `${ctx.estado.sigla} - ${ctx.estado.nome}`],
        ["Profissão", () => pick(PROFISSOES)],
        ["Renda mensal", () => `R$ ${randomInt(1800, 18000).toLocaleString("pt-BR")},00`],
        ["Telefone fixo", (ctx) => gerarTelefoneFixo(ctx.estado, ddds)],
        ["WhatsApp", (ctx) => gerarWhatsapp(ctx.estado, ddds)],
        ["Segundo e-mail", (ctx) => gerarSegundoEmail(ctx.nome, ctx.sobrenome)],
        ["Nacionalidade", () => gerarNacionalidade()],
        ["Naturalidade", (ctx) => gerarNaturalidade(ctx.estado)],
        ["Estado civil", () => gerarEstadoCivil()],
        ["Tipo sanguíneo", () => gerarTipoSanguineo()],
        ["Peso / Altura", () => gerarPesoAltura()],
        ["CNH", (ctx) => (ctx.cnh || gerarCnh()).numero],
        ["Categoria CNH", (ctx) => (ctx.cnh || gerarCnh()).categoria],
        ["Emissão CNH", (ctx) => (ctx.cnh || gerarCnh()).emissao],
        ["Validade CNH", (ctx) => (ctx.cnh || gerarCnh()).validade],
        ["PIS/PASEP", () => gerarPis()],
        ["CTPS", () => gerarCtps()],
        ["Título de eleitor", (ctx) => gerarTituloEleitor(ctx.estado)],
        ["Data de admissão", () => gerarDataAdmissao()],
        ["Banco", (ctx) => (ctx.banco || gerarDadosBancarios()).banco],
        ["Agência", (ctx) => (ctx.banco || gerarDadosBancarios()).agencia],
        ["Conta", (ctx) => (ctx.banco || gerarDadosBancarios()).conta],
        ["Saldo", (ctx) => (ctx.banco || gerarDadosBancarios()).saldo],
        ["Chave Pix", (ctx) => gerarChavePix(getPixType(), ctx)],
        ["Cartão (teste)", (ctx) => (ctx.cartao || gerarCartaoCredito()).numero],
        ["Bandeira", (ctx) => (ctx.cartao || gerarCartaoCredito()).bandeira],
        ["Validade cartão", (ctx) => (ctx.cartao || gerarCartaoCredito()).validade],
        ["CVV", (ctx) => (ctx.cartao || gerarCartaoCredito()).cvv],
        ["Senha", () => gerarSenha(getPasswordRules())],
        ["Usuário", (ctx) => ctx.usuario || gerarNomeUsuario(ctx.nome, ctx.sobrenome)],
        ["Token JWT", () => gerarTokenJwt()],
        ["API key", () => gerarApiKey()],
        ["User agent", () => gerarUserAgent()],
        ["Valor com máscara", () => gerarValorMascarado(getCustomMask())],
        ["UUID", () => gerarUuid()],
        ["IP", () => gerarIp("ipv4")],
        ["MAC", () => gerarMacAddress()],
        ["Latitude", (ctx) => (ctx.coordenadas || gerarCoordenadas()).latitude],
        ["Longitude", (ctx) => (ctx.coordenadas || gerarCoordenadas()).longitude],
        ["CPF inválido", () => cpfInvalido(getCpfFormatted())]
      ]
    },
    vehicle: {
      title: "Veículo gerado", label: "Veículo",
      context: () => {
        const estado = getState();
        const veiculo = pickVehicle(getVehicleCatalog(), pick);
        const anoBase = Number.isInteger(veiculo.ano) ? veiculo.ano : new Date().getFullYear();
        const valorFipe = gerarValorFipe({ ...veiculo, ano: anoBase });
        return {
          estado, ...veiculo,
          combustivel: gerarCombustivel(veiculo),
          cambio: gerarCambio(),
          portas: gerarPortas(),
          motorizacao: gerarMotorizacao(veiculo),
          quilometragem: gerarQuilometragem(anoBase),
          valorFipe,
          fabricacao: gerarDataFabricacao(anoBase),
          licenciamento: gerarDataLicenciamento(anoBase),
          ipva: gerarIpva(valorFipe),
          dpvat: gerarDpvat(),
          seguro: gerarSeguro()
        };
      },
      fields: [
        ["Marca", (ctx) => ctx.marca],
        ["Modelo", (ctx) => ctx.modelo],
        ["Placa", () => gerarPlaca()], ["Chassi", () => gerarChassi()], ["Ano", (ctx) => ctx.ano ? `${ctx.ano}/${ctx.ano + 1}` : gerarAno()],
        ["Renavam", () => gerarRenavam()],
        ["Cor", () => pick(VEHICLE_COLORS)[0]],
        ["UF", (ctx) => `${ctx.estado.sigla} - ${ctx.estado.nome}`],
        ["Combustível", (ctx) => ctx.combustivel],
        ["Câmbio", (ctx) => ctx.cambio],
        ["Portas", (ctx) => String(ctx.portas)],
        ["Motorização", (ctx) => ctx.motorizacao],
        ["Quilometragem", (ctx) => ctx.quilometragem],
        ["Valor FIPE", (ctx) => ctx.valorFipe],
        ["Data de fabricação", (ctx) => ctx.fabricacao],
        ["Primeiro licenciamento", (ctx) => ctx.licenciamento],
        ["IPVA", (ctx) => ctx.ipva],
        ["DPVAT", (ctx) => ctx.dpvat],
        ["Seguro", (ctx) => ctx.seguro]
      ]
    },
    company: {
      title: "Empresa gerada", label: "Empresa",
      context: () => {
        const nome = pick(["Horizonte", "Norte", "Ponto", "Viva", "Nexo", "Aurora", "Integra", "Prisma", "Conecta", "Aliança", "Pleno", "Vértice", "Origem", "Soma", "Mosaico"]);
        const segmento = pick(COMPANY_SEGMENTS);
        const estadoSelecionado = getState();
        const local = realAddressFields(estadoSelecionado, "")
          || genericAddressFields(estadoSelecionado, pick(estadoSelecionado.cidades));
        const porte = gerarPorte();
        const socios = gerarSocios();
        return {
          nome, segmento, estado: local.estado, cidade: local.cidade,
          endereco: local.endereco,
          numero: String(randomInt(10, 1999)), bairro: local.bairro,
          cep: local.cep,
          coordenadas: local.coordenadas,
          nomeFantasia: gerarNomeFantasia(nome),
          cnae: gerarCnae(),
          regimeTributario: gerarRegimeTributario(),
          porte,
          capitalSocial: gerarCapitalSocial(),
          funcionarios: gerarNumeroFuncionarios(porte),
          inscricaoMunicipal: gerarInscricaoMunicipal(),
          alvara: gerarAlvaraFuncionamento(),
          statusCadastral: gerarStatusCadastral(),
          socios,
          responsavelLegal: socios[0].nome
        };
      },
      fields: [
        ["Razão social", (ctx) => `${ctx.nome} ${pick(["Tecnologia", "Soluções", "Serviços", "Comércio", "Digital", "Inovação", "Negócios", "Logística"])} ${pick(["Ltda.", "S.A.", "e Participações Ltda.", " do Brasil Ltda."])}`],
        ["CNPJ", () => cnpj(getCnpjFormatted(), getCnpjAlphanumeric())],
        ["Inscrição Estadual", () => gerarInscricaoEstadual()], ["Data de abertura", () => gerarDataAbertura()],
        ["E-mail", () => gerarEmailEmpresa()], ["Site", (ctx) => gerarSite(ctx.nome)],
        ["Telefone", (ctx) => gerarTelefoneFixo(ctx.estado, ddds)], ["Segmento", (ctx) => ctx.segmento],
        ["CEP", (ctx) => ctx.cep], ["Endereço", (ctx) => ctx.endereco], ["Número", (ctx) => ctx.numero],
        ["Bairro", (ctx) => ctx.bairro], ["Cidade", (ctx) => ctx.cidade],
        ["Estado", (ctx) => `${ctx.estado.sigla} - ${ctx.estado.nome}`],
        ["Nome fantasia", (ctx) => ctx.nomeFantasia],
        ["CNAE", (ctx) => ctx.cnae],
        ["Regime tributário", (ctx) => ctx.regimeTributario],
        ["Porte", (ctx) => ctx.porte],
        ["Capital social", (ctx) => ctx.capitalSocial],
        ["Funcionários", (ctx) => ctx.funcionarios],
        ["Inscrição municipal", (ctx) => ctx.inscricaoMunicipal],
        ["Alvará de funcionamento", (ctx) => ctx.alvara],
        ["Status cadastral", (ctx) => ctx.statusCadastral],
        ["Sócios", (ctx) => ctx.socios.map((socio) => `${socio.nome} (${socio.participacao}%)`).join("; ")],
        ["Responsável legal", (ctx) => ctx.responsavelLegal],
        ["CNPJ inválido", () => cnpjInvalido(getCnpjFormatted())]
      ]
    }
  };
}

// Registro com um valor por tipo de mapeamento, gerado de uma vez e sempre na mesma ordem:
// a sequência do random() não depende de quais campos a página tem, então com a mesma seed
// o registro é o mesmo. O Preencher todos gera um registro por execução e cada campo consulta
// esse registro (pickMappedValue), para CPF, e-mail, senha, telefone e Pix se repetirem.
export function buildMappedRecord(context, options = {}) {
  const data = createGeneratorData(options);
  // Contextos de empresa/veículo não têm todos os campos de pessoa; completa
  // apenas o que falta para os tipos mapeáveis continuarem disponíveis.
  const resolvedContext = context
    ? { ...data.person.context(), ...context }
    : data.person.context();
  const vehicle = options.vehicleContext ||
    pickVehicle(options.getVehicleCatalog ? options.getVehicleCatalog() : [], pick);
  const ano = vehicle.ano ?? pickModelYear(vehicle.marca, vehicle.modelo, pick);
  const year = ano === undefined ? gerarAno() : `${ano}/${ano + 1}`;
  const vehicleYear = ano === undefined ? new Date().getFullYear() : ano;
  const fipeValue = gerarValorFipe({ ...vehicle, ano: vehicleYear });
  const [vehicleColor, vehicleColorValue] = pick(VEHICLE_COLORS);
  const cnh = resolvedContext.cnh || gerarCnh();
  const banco = resolvedContext.banco || gerarDadosBancarios();
  const cartao = resolvedContext.cartao || gerarCartaoCredito();
  const coordenadas = resolvedContext.coordenadas || gerarCoordenadas();
  const birthDate = resolvedContext.dataNascimento ||
    gerarDataNascimento(parseAgeRange(options.getAgeRange ? options.getAgeRange() : ""));
  const record = {
    name: `${resolvedContext.nome} ${resolvedContext.sobrenome}`,
    cpf: cpf(options.getCpfFormatted ? options.getCpfFormatted() : true),
    rg: gerarRG(),
    email: gerarEmailPessoa(resolvedContext.nome, resolvedContext.sobrenome),
    phone: gerarTelefoneCelular(resolvedContext.estado, options.ddds || []),
    fixedPhone: gerarTelefoneFixo(resolvedContext.estado, options.ddds || []),
    whatsapp: gerarWhatsapp(resolvedContext.estado, options.ddds || []),
    secondaryEmail: gerarSegundoEmail(resolvedContext.nome, resolvedContext.sobrenome),
    nationality: gerarNacionalidade(),
    birthPlace: gerarNaturalidade(resolvedContext.estado),
    birthDate,
    gender: resolvedContext.sexo || pick(["Feminino", "Masculino"]),
    maritalStatus: gerarEstadoCivil(),
    bloodType: gerarTipoSanguineo(),
    weightHeight: gerarPesoAltura(),
    mother: resolvedContext.mae, father: resolvedContext.pai,
    cep: resolvedContext.cep, address: resolvedContext.endereco, number: resolvedContext.numero,
    neighborhood: resolvedContext.bairro, city: resolvedContext.cidade,
    state: `${resolvedContext.estado.sigla} - ${resolvedContext.estado.nome}`,
    profession: pick(PROFISSOES),
    income: `R$ ${randomInt(1800, 18000).toLocaleString("pt-BR")},00`,
    cnh: cnh.numero,
    cnhCategory: cnh.categoria,
    cnhIssueDate: cnh.emissao,
    cnhExpiryDate: cnh.validade,
    pis: gerarPis(),
    ctps: gerarCtps(),
    voterId: gerarTituloEleitor(resolvedContext.estado),
    admissionDate: gerarDataAdmissao(),
    bank: banco.banco,
    bankAgency: banco.agencia,
    bankAccount: banco.conta,
    bankBalance: banco.saldo,
    creditCard: cartao.numero,
    cardBrand: cartao.bandeira,
    cardExpiry: cartao.validade,
    cardCvv: cartao.cvv,
    password: gerarSenha(options.getPasswordRules ? options.getPasswordRules() : undefined),
    username: resolvedContext.usuario || gerarNomeUsuario(resolvedContext.nome, resolvedContext.sobrenome),
    jwt: gerarTokenJwt(),
    apiKey: gerarApiKey(),
    userAgent: gerarUserAgent(),
    maskedValue: gerarValorMascarado(options.getCustomMask ? options.getCustomMask() : "###.###.###-##"),
    uuid: gerarUuid(),
    ip: gerarIp("ipv4"),
    mac: gerarMacAddress(),
    latitude: coordenadas.latitude,
    longitude: coordenadas.longitude,
    invalidCpf: cpfInvalido(options.getCpfFormatted ? options.getCpfFormatted() : true),
    company: `${pick(["Horizonte", "Norte", "Ponto", "Viva", "Nexo", "Aurora", "Integra", "Prisma", "Conecta", "Aliança", "Pleno", "Vértice"])} Tecnologia Ltda.`,
    tradeName: gerarNomeFantasia(resolvedContext.nome),
    cnae: gerarCnae(),
    taxRegime: gerarRegimeTributario(),
    companySize: gerarPorte(),
    shareCapital: gerarCapitalSocial(),
    employeeCount: (() => {
      const porte = gerarPorte();
      return gerarNumeroFuncionarios(porte);
    })(),
    municipalRegistration: gerarInscricaoMunicipal(),
    businessLicense: gerarAlvaraFuncionamento(),
    registrationStatus: gerarStatusCadastral(),
    partners: gerarSocios().map((socio) => `${socio.nome} (${socio.participacao}%)`).join("; "),
    legalRepresentative: gerarSocios()[0].nome,
    invalidCnpj: cnpjInvalido(options.getCnpjFormatted ? options.getCnpjFormatted() : true),
    cnpj: cnpj(options.getCnpjFormatted ? options.getCnpjFormatted() : true, options.getCnpjAlphanumeric ? options.getCnpjAlphanumeric() : false),
    brand: vehicle.marca, model: vehicle.modelo, year,
    fuel: gerarCombustivel(vehicle),
    transmission: gerarCambio(),
    doors: String(gerarPortas()),
    engine: gerarMotorizacao(vehicle),
    mileage: gerarQuilometragem(vehicleYear),
    fipeValue,
    manufactureDate: gerarDataFabricacao(vehicleYear),
    firstLicenseDate: gerarDataLicenciamento(vehicleYear),
    ipva: gerarIpva(fipeValue),
    dpvat: gerarDpvat(),
    insurance: gerarSeguro(),
    plate: gerarPlaca(), chassi: gerarChassi(), renavam: gerarRenavam(),
    website: gerarSite(pick(["Horizonte", "Norte", "Ponto", "Viva", "Nexo", "Aurora", "Integra", "Prisma"])),
    color: vehicleColor,
    colorHex: vehicleColorValue,
    stateRegistration: gerarInscricaoEstadual(),
    openingDate: gerarDataAbertura(),
    segment: pick(COMPANY_SEGMENTS)
  };
  // Por último, para a chave Pix derivar do CPF, CNPJ, e-mail e telefone deste registro.
  record.pixKey = gerarChavePix(options.getPixType ? options.getPixType() : "aleatoria", {
    ...resolvedContext,
    cpf: record.cpf,
    cnpj: record.cnpj,
    email: record.email,
    telefone: record.phone
  });
  return record;
}

// Valor de um campo a partir do registro. Checkbox, radio e tipos sem valor no registro (o
// "text" genérico) continuam como antes: sorteio por campo, sem repetir entre campos.
export function pickMappedValue(record, type, inputType = "") {
  if (inputType === "checkbox") return random() >= 0.35;
  if (inputType === "radio") return true;
  if (type === "color" && inputType === "color") return record.colorHex;
  return record[type] || randomWord();
}

// Fachada compatível: um registro só para este valor.
export function generateMappedValue(type, context, inputType = "", options = {}) {
  if (inputType === "checkbox") return random() >= 0.35;
  if (inputType === "radio") return true;
  return pickMappedValue(buildMappedRecord(context, options), type, inputType);
}
