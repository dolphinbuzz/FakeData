const collator = new Intl.Collator("pt-BR", { sensitivity: "base" });

export const MAPPING_TYPES = [
  ["auto", "Inferir automaticamente"],
  ["name", "Nome"],
  ["cpf", "CPF"],
  ["cnpj", "CNPJ"],
  ["email", "E-mail"],
  ["phone", "Telefone"],
  ["rg", "RG"],
  ["cep", "CEP"],
  // O valor é só o logradouro; o identificador "address" continua o mesmo nos perfis salvos.
  ["address", "Rua"],
  ["number", "Número"],
  ["neighborhood", "Bairro"],
  ["city", "Cidade"],
  ["state", "Estado / UF"],
  ["profession", "Profissão"],
  ["income", "Renda"],
  ["birthDate", "Data de nascimento"],
  ["gender", "Sexo / gênero"],
  ["mother", "Nome da mãe"],
  ["father", "Nome do pai"],
  ["company", "Empresa"],
  ["brand", "Marca"],
  ["model", "Modelo"],
  ["year", "Ano"],
  ["plate", "Placa"],
  ["chassi", "Chassi"],
  ["renavam", "Renavam"],
  ["fuel", "Combustível"],
  ["transmission", "Câmbio"],
  ["doors", "Número de portas"],
  ["engine", "Motorização"],
  ["mileage", "Quilometragem"],
  ["fipeValue", "Valor FIPE"],
  ["manufactureDate", "Data de fabricação"],
  ["firstLicenseDate", "Primeiro licenciamento"],
  ["ipva", "IPVA"],
  ["dpvat", "DPVAT"],
  ["insurance", "Seguro do veículo"],
  ["website", "Site / URL"],
  ["checkbox", "Caixa de seleção"],
  ["radio", "Botão de opção"],
  ["color", "Cor"],
  ["stateRegistration", "Inscrição Estadual"],
  ["openingDate", "Data de abertura"],
  ["segment", "Segmento"],
  ["fixedPhone", "Telefone fixo"],
  ["whatsapp", "WhatsApp"],
  ["secondaryEmail", "Segundo e-mail"],
  ["nationality", "Nacionalidade"],
  ["birthPlace", "Naturalidade"],
  ["maritalStatus", "Estado civil"],
  ["bloodType", "Tipo sanguíneo"],
  ["weightHeight", "Peso / Altura"],
  ["cnh", "CNH"],
  ["cnhCategory", "Categoria CNH"],
  ["cnhIssueDate", "Emissão CNH"],
  ["cnhExpiryDate", "Validade CNH"],
  ["pis", "PIS/PASEP"],
  ["ctps", "CTPS"],
  ["voterId", "Título de eleitor"],
  ["admissionDate", "Data de admissão"],
  ["bank", "Banco"],
  ["bankAgency", "Agência"],
  ["bankAccount", "Conta"],
  ["bankBalance", "Saldo bancário"],
  ["pixKey", "Chave Pix"],
  ["creditCard", "Cartão de crédito (teste)"],
  ["cardBrand", "Bandeira do cartão"],
  ["cardExpiry", "Validade do cartão"],
  ["cardCvv", "CVV"],
  ["password", "Senha"],
  ["username", "Nome de usuário"],
  ["jwt", "Token JWT"],
  ["apiKey", "Chave de API"],
  ["userAgent", "Agente de usuário (User-Agent)"],
  ["maskedValue", "Valor com máscara"],
  ["uuid", "UUID / GUID"],
  ["ip", "Endereço IP"],
  ["mac", "Endereço MAC"],
  ["latitude", "Latitude"],
  ["longitude", "Longitude"],
  ["invalidCpf", "CPF inválido"],
  ["tradeName", "Nome fantasia"],
  ["cnae", "CNAE"],
  ["taxRegime", "Regime tributário"],
  ["companySize", "Porte da empresa"],
  ["shareCapital", "Capital social"],
  ["employeeCount", "Número de funcionários"],
  ["municipalRegistration", "Inscrição municipal"],
  ["businessLicense", "Alvará de funcionamento"],
  ["registrationStatus", "Status cadastral"],
  ["partners", "Sócios"],
  ["legalRepresentative", "Responsável legal"],
  ["invalidCnpj", "CNPJ inválido"],
  ["text", "Texto"],
  // Botões do mapeamento automático: guardam só o seletor, nunca são preenchidos.
  ["button", "Botão (só seletor)"]
].sort(([, firstLabel], [, secondLabel]) => collator.compare(firstLabel, secondLabel));

function normalizeSearchTerm(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

// Outros nomes pelos quais o tipo também é encontrado na busca do menu.
const TYPE_SEARCH_SYNONYMS = {
  address: ["Endereço", "Logradouro"]
};

export function filterMappingTypes(query) {
  const searchTerm = normalizeSearchTerm(query).trim();
  if (!searchTerm) return MAPPING_TYPES;

  return MAPPING_TYPES.filter(([value, label]) => {
    const synonyms = TYPE_SEARCH_SYNONYMS[value] || [];
    return normalizeSearchTerm(`${label} ${value} ${synonyms.join(" ")}`).includes(searchTerm);
  });
}
