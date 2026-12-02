// Templates de formulário pré-configurados. Cada template descreve apenas o
// rótulo e o tipo esperado; o usuário vincula os seletores reais depois.
export const FORM_TEMPLATES = [
  {
    id: "cliente",
    label: "Cadastro de cliente",
    fields: [
      { label: "Nome completo", dataType: "name" },
      { label: "CPF", dataType: "cpf" },
      { label: "E-mail", dataType: "email" },
      { label: "Telefone", dataType: "phone" },
      { label: "Data de nascimento", dataType: "birthDate" },
      { label: "Endereço", dataType: "address" },
      { label: "Cidade", dataType: "city" },
      { label: "Estado", dataType: "state" },
      { label: "CEP", dataType: "cep" }
    ]
  },
  {
    id: "funcionario",
    label: "Cadastro de funcionário",
    fields: [
      { label: "Nome completo", dataType: "name" },
      { label: "CPF", dataType: "cpf" },
      { label: "RG", dataType: "rg" },
      { label: "PIS/PASEP", dataType: "pis" },
      { label: "CTPS", dataType: "ctps" },
      { label: "Data de admissão", dataType: "admissionDate" },
      { label: "Cargo", dataType: "profession" },
      { label: "Salário", dataType: "income" },
      { label: "Banco", dataType: "bank" },
      { label: "Agência", dataType: "bankAgency" },
      { label: "Conta", dataType: "bankAccount" }
    ]
  },
  {
    id: "checkout",
    label: "Checkout e-commerce",
    fields: [
      { label: "Nome completo", dataType: "name" },
      { label: "E-mail", dataType: "email" },
      { label: "Telefone", dataType: "phone" },
      { label: "Endereço", dataType: "address" },
      { label: "Número", dataType: "number" },
      { label: "Bairro", dataType: "neighborhood" },
      { label: "Cidade", dataType: "city" },
      { label: "Estado", dataType: "state" },
      { label: "CEP", dataType: "cep" },
      { label: "Número do cartão", dataType: "creditCard" },
      { label: "Validade do cartão", dataType: "cardExpiry" },
      { label: "CVV", dataType: "cardCvv" }
    ]
  },
  {
    id: "veiculo",
    label: "Cadastro de veículo",
    fields: [
      { label: "Marca", dataType: "brand" },
      { label: "Modelo", dataType: "model" },
      { label: "Ano", dataType: "year" },
      { label: "Placa", dataType: "plate" },
      { label: "Chassi", dataType: "chassi" },
      { label: "Renavam", dataType: "renavam" },
      { label: "Cor", dataType: "color" },
      { label: "Combustível", dataType: "fuel" }
    ]
  },
  {
    id: "empresa",
    label: "Cadastro de empresa",
    fields: [
      { label: "Razão social", dataType: "company" },
      { label: "CNPJ", dataType: "cnpj" },
      { label: "Nome fantasia", dataType: "tradeName" },
      { label: "Inscrição Estadual", dataType: "stateRegistration" },
      { label: "CNAE", dataType: "cnae" },
      { label: "E-mail", dataType: "email" },
      { label: "Telefone", dataType: "phone" },
      { label: "Endereço", dataType: "address" },
      { label: "Cidade", dataType: "city" },
      { label: "Estado", dataType: "state" },
      { label: "CEP", dataType: "cep" }
    ]
  }
];

export function getFormTemplate(id) {
  return FORM_TEMPLATES.find((template) => template.id === id) || null;
}

export function buildTemplateFields(id, { now = Date.now() } = {}) {
  const template = getFormTemplate(id);
  if (!template) throw new RangeError(`Template desconhecido: ${id}`);
  return template.fields.map((field, index) => ({
    label: field.label,
    dataType: field.dataType,
    selector: "",
    selectorStatus: "template",
    key: `${template.id}-${index}-${now}`,
    fixed: false,
    fixedValue: ""
  }));
}
