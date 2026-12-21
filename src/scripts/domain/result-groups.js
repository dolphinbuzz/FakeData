// Agrupa os campos gerados por assunto, para a lista de resultados não virar uma coluna
// única de dezenas de linhas. Só Pessoa tem grupos: Veículo e Empresa geram poucos campos.
const PERSON_GROUPS = [
  ["Identificação", ["Nome", "CPF", "RG", "Sexo", "Data nasc.", "Mãe", "Pai", "Nacionalidade", "Naturalidade",
    "Estado civil", "Tipo sanguíneo", "Peso / Altura", "Profissão"]],
  ["Contato", ["E-mail", "Telefone", "Telefone fixo", "WhatsApp", "Segundo e-mail"]],
  ["Endereço", ["CEP", "Endereço", "Número", "Bairro", "Cidade", "Estado", "Latitude", "Longitude"]],
  ["Documentos", ["CNH", "Categoria CNH", "Emissão CNH", "Validade CNH", "PIS/PASEP", "CTPS", "Título de eleitor",
    "Data de admissão", "CPF inválido"]],
  ["Financeiro", ["Renda mensal", "Banco", "Agência", "Conta", "Saldo", "Chave Pix", "Cartão (teste)", "Bandeira",
    "Validade cartão", "CVV"]],
  ["Digital e técnico", ["Senha", "Usuário", "Token JWT", "API key", "User agent", "Valor com máscara", "UUID", "IP", "MAC"]]
];

const GROUPS_BY_TYPE = { person: PERSON_GROUPS };

/**
 * Devolve `[{ title, labels }]` na ordem dos grupos. Rótulos sem grupo vão para "Outros",
 * no fim. Tipos sem grupos definidos voltam como um único grupo com `title` vazio.
 */
export function groupResultLabels(type, labels) {
  const groups = GROUPS_BY_TYPE[type];
  if (!groups) return [{ title: "", labels: [...labels] }];
  const present = new Set(labels);
  const used = new Set();
  const result = groups
    .map(([title, groupLabels]) => {
      const items = groupLabels.filter((label) => present.has(label));
      items.forEach((label) => used.add(label));
      return { title, labels: items };
    })
    .filter((group) => group.labels.length > 0);
  const others = labels.filter((label) => !used.has(label));
  if (others.length) result.push({ title: "Outros", labels: others });
  return result;
}

// Nome mostrado na tela quando difere da chave. A chave continua a mesma porque é ela que
// vira coluna no JSON/CSV/SQL/XML exportado e fica salva no histórico (ADR 013).
// "Endereço" guarda só o logradouro, por isso aparece como "Rua".
const DISPLAY_LABELS = {
  "API key": "Chave de API",
  "User agent": "User-Agent",
  "Endereço": "Rua"
};

export function displayResultLabel(label) {
  return Object.prototype.hasOwnProperty.call(DISPLAY_LABELS, label) ? DISPLAY_LABELS[label] : label;
}
