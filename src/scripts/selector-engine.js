import { ACTIONS } from "./messages.js";

const FIELD_SELECTOR = "input, select, textarea";
const CUSTOM_FIELD_SELECTOR = "multi-select, [role='combobox'], .ui-autocomplete-multiselect";
const SELECT2_OPTION_SELECTOR = "li.select2-results__option, li[list-select], [role='option'], .ui-menu-item";
const IGNORED_TYPES = new Set(["hidden", "submit", "button", "reset", "image", "file"]);
// Botões capturados pelo mapeamento automático (só seletor e rótulo; nunca são clicados).
const BUTTON_SELECTOR = "button, input[type='submit'], input[type='button'], input[type='reset'], [role='button']";
// Tipos em que o atributo value identifica a opção (ou é o rótulo do botão), não um texto digitado.
const VALUE_CHOICE_TYPES = new Set(["checkbox", "radio", "submit", "button", "reset", "image"]);
let lastPageSignature = "";
let pageChangeTimer = null;
let pendingDomChange = false;
let runtimeContextInvalidated = false;

const normalize = (value) => String(value || "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/[_-]+/g, " ")
  .replace(/\s+/g, " ")
  .trim();

function normalizeInferenceText(value) {
  return String(value || "")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([a-z])(\d)|(\d)([a-z])/gi, "$1$3 $2$4")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const escapeAttribute = (value) => String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
const escapeCssIdentifier = (value) => window.CSS && typeof window.CSS.escape === "function"
  ? window.CSS.escape(String(value))
  : String(value).replace(/([^\w-])/g, "\\$1");

function visible(element) {
  const style = window.getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
}

// Junta os textos dos elementos que rotulam o campo. O mesmo nó pode vir de mais de
// uma fonte (ex.: <label for> que também é o irmão anterior) e entra uma única vez.
function labelsFor(element) {
  const nodes = new Set();
  if (element.labels) Array.from(element.labels).forEach((label) => nodes.add(label));
  const parentLabel = element.closest("label");
  if (parentLabel) nodes.add(parentLabel);
  const labelledBy = element.getAttribute("aria-labelledby");
  if (labelledBy) {
    labelledBy.split(/\s+/).forEach((id) => {
      const node = document.getElementById(id);
      if (node) nodes.add(node);
    });
  }
  const previous = element.previousElementSibling;
  if (previous && /^(LABEL|SPAN|P|DIV|LEGEND)$/i.test(previous.tagName)) nodes.add(previous);
  return [...nodes].map((node) => node.textContent).filter(Boolean).join(" ");
}

const cleanText = (value) => String(value || "").replace(/\s+/g, " ").trim();

// "Ex.: 123", "e.g. 123", "Por exemplo, 123": o que vem depois é um valor, não o nome do campo.
const EXAMPLE_PREFIX = /^(?:ex\s*[.:]|e\.g\.|(?:por\s+|for\s+)?(?:exemplo|example)(?!\p{L}))/iu;
// Trechos que são valor de exemplo: e-mail ou @usuário, URL e domínio.
const EXAMPLE_TOKEN = /(?<![^\s:()])[^\s:()]*@\S*|\bhttps?:\/\/\S*|(?<!\S)[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:\/\S*)?(?!\S)/gi;
// Código com letras e números: placa (ABC-1234, ABC1D23), RG (MG-12.345.678) ou chassi (17 posições).
const isCodeToken = (token) => /\d/.test(token) &&
  (/^[A-HJ-NPR-Z0-9]{17}$/i.test(token) || !/\p{L}{4}/u.test(token));
// Uma letra só ou repetida: dd, mm, aaaa, yyyy, hh, ss, AAA, XXX e o R de R$.
const REPEATED_LETTER = /^([a-z])\1*$/i;
// Ligações, unidades e moeda que acompanham um formato sem descrever o campo.
const FORMAT_WORDS = new Set(["am", "pm", "de", "as", "às", "até", "ou", "or", "to", "kg", "km", "cm", "ml", "us"]);

// O placeholder diz o que é o campo ("Digite seu CPF") ou só mostra um formato ou exemplo
// ("dd/mm/aaaa", "nome@exemplo.com")? Basta sobrar uma palavra que não seja de formato.
// Exemplo sem marca ("João da Silva") não tem como ser distinguido e conta como descrição.
function describesField(placeholder) {
  if (EXAMPLE_PREFIX.test(placeholder)) return false;
  return placeholder.replace(EXAMPLE_TOKEN, " ")
    .split(/[\s:()]+/)
    .filter((token) => !isCodeToken(token))
    .flatMap((token) => token.match(/\p{L}+/gu) || [])
    .some((word) => /^ddd$/i.test(word) || (!REPEATED_LETTER.test(word) && !FORMAT_WORDS.has(word.toLowerCase())));
}

// Nome do campo para a pessoa: rótulo visível ou aria-labelledby (labelsFor), aria-label,
// placeholder que descreve o campo e name. Placeholder de máscara, formato ou exemplo fica
// depois do name. Sem nenhum texto, devolve "".
function fieldLabel(element, labelText = cleanText(labelsFor(element))) {
  const placeholder = cleanText(element.getAttribute("placeholder"));
  return labelText || cleanText(element.getAttribute("aria-label")) ||
    (describesField(placeholder) ? placeholder : "") || element.getAttribute("name") || placeholder;
}

function fieldText(element) {
  return normalizeInferenceText([
    element.getAttribute("name"),
    element.getAttribute("autocomplete"),
    element.getAttribute("aria-label"),
    element.getAttribute("placeholder"),
    element.getAttribute("title"),
    labelsFor(element),
    element.tagName === "SELECT" ? Array.from(element.options).slice(0, 8).map((option) => option.textContent).join(" ") : ""
  ].join(" "));
}

function hasAny(text, words) {
  const normalizedText = ` ${text} `;
  return words.some((word) => normalizedText.includes(` ${word} `));
}

function inferenceRule(type, keywords = [], inputTypes = []) {
  return {
    type,
    keywords: keywords.map(normalizeInferenceText),
    inputTypes
  };
}

// "E-mail secundário" e variações. O texto normalizado troca o hífen por espaço, então cada
// combinação existe com "email" e com "e mail".
const SECONDARY_EMAIL_KEYWORDS = ["email", "e mail"].flatMap((mail) => [
  `segundo ${mail}`,
  `second ${mail}`,
  ...["secundario", "alternativo", "adicional", "de recuperacao", "recuperacao"].map((word) => `${mail} ${word}`),
  // Em inglês a palavra vem antes no rótulo e às vezes depois no name (email_backup).
  ...["secondary", "alternate", "alternative", "additional", "backup", "recovery"]
    .flatMap((word) => [`${word} ${mail}`, `${mail} ${word}`])
]);

const INFERENCE_RULES = [
  inferenceRule("secondaryEmail", SECONDARY_EMAIL_KEYWORDS),
  inferenceRule("email", ["e mail", "email", "correo"], ["email"]),
  inferenceRule("invalidCpf", ["cpf invalido", "invalid cpf"]),
  inferenceRule("invalidCnpj", ["cnpj invalido", "invalid cnpj"]),
  inferenceRule("tradeName", ["nome fantasia", "trade name", "fantasy name"]),
  inferenceRule("cnae", ["cnae", "atividade economica", "economic activity"]),
  inferenceRule("taxRegime", ["regime tributario", "tax regime", "enquadramento tributario"]),
  inferenceRule("companySize", ["porte da empresa", "porte", "company size"]),
  inferenceRule("shareCapital", ["capital social", "share capital"]),
  inferenceRule("employeeCount", ["numero de funcionarios", "funcionarios", "employees", "headcount"]),
  inferenceRule("municipalRegistration", ["inscricao municipal", "municipal registration", "ccm"]),
  inferenceRule("businessLicense", ["alvara de funcionamento", "alvara", "business license"]),
  inferenceRule("registrationStatus", ["status cadastral", "situacao cadastral", "registration status"]),
  inferenceRule("partners", ["socios", "partners", "quadro societario"]),
  inferenceRule("legalRepresentative", ["responsavel legal", "legal representative", "representante legal"]),
  inferenceRule("cnpj", ["cnpj", "company registration"]),
  inferenceRule("cpf", ["cpf", "taxpayer"]),
  inferenceRule("cep", ["cep", "postal code", "codigo postal", "postcode", "zip code", "zip"]),
  inferenceRule("rg", ["rg", "identity document", "identidade"]),
  inferenceRule("whatsapp", ["whatsapp", "whats app"]),
  inferenceRule("fixedPhone", ["telefone fixo", "telefone residencial", "telefone comercial", "fixed phone", "landline"]),
  inferenceRule("phone", ["phone", "telephone", "telefone", "celular", "mobile", "tel"], ["tel"]),
  inferenceRule("mother", ["mother", "mae", "mãe"]),
  inferenceRule("father", ["father", "pai"]),
  inferenceRule("cnhCategory", ["categoria cnh", "categoria da cnh", "cnh category"]),
  inferenceRule("cnhIssueDate", ["emissao cnh", "data emissao cnh", "cnh issue date"]),
  inferenceRule("cnhExpiryDate", ["validade cnh", "vencimento cnh", "cnh expiry"]),
  inferenceRule("cnh", ["cnh", "carteira nacional de habilitacao", "driver license", "habilitacao"]),
  inferenceRule("pis", ["pis", "pasep", "nis"]),
  inferenceRule("ctps", ["ctps", "carteira de trabalho", "work card"]),
  inferenceRule("voterId", ["titulo de eleitor", "titulo eleitor", "voter id", "voter registration"]),
  inferenceRule("admissionDate", ["data de admissao", "data admissao", "admissao", "hire date", "admission date"]),
  inferenceRule("bankAgency", ["agencia bancaria", "agencia", "bank branch", "branch"]),
  inferenceRule("bankAccount", ["conta corrente", "numero da conta", "conta bancaria", "bank account", "account number"]),
  inferenceRule("bankBalance", ["saldo bancario", "saldo", "balance"]),
  inferenceRule("bank", ["banco", "bank"]),
  inferenceRule("pixKey", ["chave pix", "pix key", "pix"]),
  inferenceRule("cardBrand", ["bandeira do cartao", "bandeira", "card brand"]),
  inferenceRule("cardExpiry", ["validade do cartao", "validade cartao", "vencimento cartao", "card expiry"]),
  inferenceRule("cardCvv", ["cvv", "cvc", "codigo de seguranca", "security code"]),
  inferenceRule("creditCard", ["cartao de credito", "numero do cartao", "credit card", "card number"]),
  inferenceRule("password", ["senha", "password"], ["password"]),
  inferenceRule("username", ["nome de usuario", "usuario", "login", "user name", "username"]),
  inferenceRule("jwt", ["token jwt", "jwt", "bearer token", "access token"]),
  inferenceRule("apiKey", ["api key", "apikey", "chave de api", "api secret"]),
  inferenceRule("userAgent", ["user agent", "useragent", "navegador", "browser"]),
  inferenceRule("maskedValue", ["valor com mascara", "valor mascarado", "mascara customizada", "custom mask", "masked value"]),
  inferenceRule("uuid", ["uuid", "guid"]),
  inferenceRule("ip", ["endereco ip", "ipv4", "ipv6", "ip"]),
  inferenceRule("mac", ["mac address", "endereco mac", "mac"]),
  inferenceRule("latitude", ["latitude", "lat"]),
  inferenceRule("longitude", ["longitude", "lng", "long"]),
  inferenceRule("nationality", ["nacionalidade", "nationality"]),
  inferenceRule("birthPlace", ["naturalidade", "birthplace", "birth place", "natural de"]),
  inferenceRule("maritalStatus", ["estado civil", "marital status", "civil status"]),
  inferenceRule("bloodType", ["tipo sanguineo", "blood type", "sangue"]),
  inferenceRule("weightHeight", ["peso e altura", "peso altura", "peso", "altura", "weight", "height"]),
  inferenceRule("birthDate", ["birth", "nascimento", "nasc"]),
  inferenceRule("openingDate", ["opening date", "data de abertura", "data abertura", "company opening"]),
  inferenceRule("stateRegistration", ["state registration", "inscricao estadual", "inscricaoestadual", "ie"]),
  inferenceRule("color", ["vehicle color", "cor do veiculo", "color", "cor"], ["color"]),
  inferenceRule("segment", ["segment", "segmento", "industry", "sector", "ramo de atividade"]),
  inferenceRule("gender", ["gender", "genero", "gênero", "sexo"]),
  inferenceRule("profession", ["profession", "profissao", "profissão", "cargo", "occupation", "job"]),
  inferenceRule("income", ["income", "renda", "salary", "salario", "salário"]),
  inferenceRule("neighborhood", ["neighborhood", "bairro", "district"]),
  inferenceRule("city", ["city", "cidade", "municipality", "municipio", "município"]),
  inferenceRule("state", ["state", "estado", "province", "uf"]),
  inferenceRule("address", ["street", "address", "endereco", "endereço", "logradouro", "avenida", "rua"]),
  inferenceRule("number", ["number", "numero", "número", "house"], ["number"]),
  inferenceRule("fuel", ["combustivel", "fuel", "gasolina", "etanol", "diesel"]),
  inferenceRule("transmission", ["cambio", "transmissao", "transmission", "gear"]),
  inferenceRule("doors", ["numero de portas", "portas", "doors"]),
  inferenceRule("engine", ["motorizacao", "cilindrada", "engine size", "engine"]),
  inferenceRule("mileage", ["quilometragem", "odometro", "mileage", "km rodados"]),
  inferenceRule("fipeValue", ["valor fipe", "tabela fipe", "fipe", "valor do veiculo", "vehicle value"]),
  inferenceRule("manufactureDate", ["data de fabricacao", "fabricacao", "manufacture date", "build date"]),
  inferenceRule("firstLicenseDate", ["primeiro licenciamento", "licenciamento", "first license", "registration date"]),
  inferenceRule("ipva", ["ipva"]),
  inferenceRule("dpvat", ["dpvat", "seguro obrigatorio", "seguro dpvat"]),
  inferenceRule("insurance", ["seguro", "insurance", "apolice"]),
  inferenceRule("renavam", ["renavam"]),
  inferenceRule("plate", ["plate", "placa", "license plate"]),
  inferenceRule("chassi", ["chassi", "vin", "vehicle identification number"]),
  inferenceRule("brand", ["brand", "marca", "montadora"]),
  inferenceRule("model", ["model", "modelo"]),
  inferenceRule("year", ["year", "ano", "fabricação", "fabricacao"]),
  inferenceRule("website", ["website", "site", "url", "homepage"], ["url"]),
  inferenceRule("company", ["company", "empresa", "organization", "razao", "razao social"]),
  inferenceRule("name", ["name", "nome", "full name", "fullname"])
];

const STATE_CODES = new Set(["ac", "al", "am", "ap", "ba", "ce", "df", "es", "go", "ma", "mg", "ms", "mt", "pa", "pb", "pe", "pi", "pr", "rj", "rn", "ro", "rr", "rs", "sc", "se", "sp", "to"]);
const SELECT_GENDER_WORDS = ["masculino", "feminino", "male", "female"].map(normalizeInferenceText);
const SELECT_INFERENCE_RULES = [
  {
    type: "state",
    matches: (options) => options.filter((option) => STATE_CODES.has(option)).length >= 2
  },
  {
    type: "maritalStatus",
    matches: (options) => hasAny(options.join(" "), ["solteiro", "casado", "divorciado", "viuvo", "uniao estavel"])
  },
  {
    type: "bloodType",
    matches: (options) => options.filter((option) => /^(a|b|ab|o)[+-]$/.test(option)).length >= 2
  },
  {
    type: "fuel",
    matches: (options) => options.filter((option) =>
      ["gasolina", "etanol", "flex", "diesel", "eletrico"].includes(option)).length >= 2
  },
  {
    type: "transmission",
    matches: (options) => options.filter((option) =>
      ["manual", "automatico", "cvt"].includes(option)).length >= 2
  },
  {
    type: "gender",
    matches: (options) => hasAny(options.join(" "), SELECT_GENDER_WORDS)
  }
];
const INPUT_TYPE_FALLBACKS = [
  { type: "checkbox", inputTypes: ["checkbox"] },
  { type: "radio", inputTypes: ["radio"] },
  { type: "birthDate", inputTypes: ["date", "month"] }
];

function isCustomSelect(element) {
  return element instanceof Element && element.matches(CUSTOM_FIELD_SELECTOR);
}

function inferSelectType(element) {
  if (element.tagName !== "SELECT") return "";
  const options = Array.from(element.options).map((option) =>
    normalizeInferenceText(option.value || option.textContent)
  );
  const rule = SELECT_INFERENCE_RULES.find(({ matches }) => matches(options));
  return rule ? rule.type : "";
}

function inferType(element) {
  const selectType = inferSelectType(element);
  if (selectType) return selectType;

  const text = fieldText(element);
  const autocomplete = normalize(element.getAttribute("autocomplete"));
  if (autocomplete === "address level1") return "state";
  if (autocomplete === "address level2") return "city";

  const rule = INFERENCE_RULES.find(({ inputTypes, keywords }) =>
    inputTypes.includes(element.type) || hasAny(text, keywords)
  );
  if (rule) return rule.type;

  const fallback = INPUT_TYPE_FALLBACKS.find(({ inputTypes }) => inputTypes.includes(element.type));
  return fallback ? fallback.type : "text";
}

const ANGULAR_ATTR_PATTERN = /^(ng-reflect-|_ng(content|host)-|ng-version$)/i;
const ANGULAR_CLASS_PATTERN = /^(ng-(valid|invalid|dirty|pristine|touched|untouched|submitted|pending)|cdk-|mat-)/i;
const ANGULAR_ID_PATTERN = /^(mat-input|mat-select|mat-option|mat-autocomplete|cdk-describedby|cdk-overlay)(-\w+)*-\d+$/i;

function isDynamicId(value) {
  return !value || /(^|[-_])[a-f0-9]{6,}($|[-_])|(^|[-_])\d{3,}($|[-_])|^(r|component|ember|headlessui)[-_]/i.test(value) || ANGULAR_ID_PATTERN.test(value);
}

function isAngularAttribute(value) {
  return ANGULAR_ATTR_PATTERN.test(value) || ANGULAR_ID_PATTERN.test(value);
}

function isAngularClass(className) {
  return ANGULAR_CLASS_PATTERN.test(className);
}

function hasAngularAttributes(element) {
  const attrs = Array.from(element.attributes);
  return attrs.some((attr) => isAngularAttribute(attr.name) || isAngularAttribute(attr.value));
}

function uniqueCandidate(element, selector) {
  try {
    return document.querySelectorAll(selector).length === 1 && document.querySelector(selector) === element;
  } catch {
    return false;
  }
}

function staticText(element) {
  const text = (element.textContent || "").replace(/\s+/g, " ").trim();
  if (!text || text.length > 80 || /\{\{|\$\{|<%|%>/.test(text)) return "";
  return text;
}

// `allowTypedValue: false` (mapeamento automático) impede seletores com o atributo value em
// campos de texto: alguns frameworks (ex.: React) espelham o valor digitado nesse atributo.
// `rejectSelector(selector)` (análise de acessibilidade) descarta candidatos que a pessoa que
// chamou não aceita (ex.: atributo igual ao valor de um campo); o seletor de caminho sobra.
function selectorFor(element, options = {}) {
  const tag = element.tagName.toLowerCase();
  const accepts = (selector) => typeof options.rejectSelector !== "function" || !options.rejectSelector(selector);
  const attributeValue = element.getAttribute("value");
  const supportsValueSelector = ["INPUT", "SELECT", "TEXTAREA"].includes(element.tagName) &&
    (options.allowTypedValue !== false || VALUE_CHOICE_TYPES.has(String(element.type || "").toLowerCase()));
  // `allowDynamicReferences: false` (mapeamento automático) ignora aria-labelledby com ID gerado:
  // o seletor mudaria a cada carregamento e o mesmo elemento entraria de novo no estado.
  const rawLabelledBy = element.getAttribute("aria-labelledby");
  const labelledBy = rawLabelledBy && (options.allowDynamicReferences !== false || !isDynamicId(rawLabelledBy))
    ? rawLabelledBy
    : null;

  // Atributos de teste explícitos (data-cy, data-test, data-testid) - máxima prioridade
  // São adicionados intencionalmente por desenvolvedores para serem únicos e estáveis.
  // Verificados ANTES da detecção Angular para permitir data-cy estável mesmo em elementos Angular.
  const testAttributes = [
    ["data-cy", element.getAttribute("data-cy"), (value) => `[data-cy="${escapeAttribute(value)}"]`, 1],
    ["data-test", element.getAttribute("data-test"), (value) => `[data-test="${escapeAttribute(value)}"]`, 1],
    ["data-testid", element.getAttribute("data-testid"), (value) => `[data-testid="${escapeAttribute(value)}"]`, 1]
  ];
  for (const [rule, value, create, priority] of testAttributes) {
    if (value) {
      const selector = create(value);
      if (accepts(selector) && uniqueCandidate(element, selector)) return { selector, rule, priority, status: "stable" };
    }
  }

  // Rejeitar elementos com atributos Angular instáveis para evitar seletores quebrados
  // Apenas se não houver um atributo de teste estável já retornado acima
  if (hasAngularAttributes(element)) {
    return {
      selector: fallbackSelector(element),
      rule: "fallback: atributos Angular detectados",
      priority: 4,
      status: "fragile",
      suggestion: "Adicionar data-cy/data-testid estável. Atributos Angular (ng-reflect-*, _ngcontent-*) mudam dinamicamente."
    };
  }

  // Combinações de alta prioridade (mais específicas = mais estáveis)
  const combinations = [
    ["name + type + value", supportsValueSelector && element.getAttribute("name") && element.getAttribute("type") && attributeValue, () => `${tag}[name="${escapeAttribute(element.getAttribute("name"))}"][type="${escapeAttribute(element.getAttribute("type"))}"][value="${escapeAttribute(attributeValue)}"]`, 1],
    ["type + value", supportsValueSelector && element.getAttribute("type") && attributeValue, () => `${tag}[type="${escapeAttribute(element.getAttribute("type"))}"][value="${escapeAttribute(attributeValue)}"]`, 1],
    ["name + value", supportsValueSelector && element.getAttribute("name") && attributeValue, () => `${tag}[name="${escapeAttribute(element.getAttribute("name"))}"][value="${escapeAttribute(attributeValue)}"]`, 1],
    ["autocomplete + name", element.getAttribute("autocomplete") && element.getAttribute("name"), () => `${tag}[autocomplete="${escapeAttribute(element.getAttribute("autocomplete"))}"][name="${escapeAttribute(element.getAttribute("name"))}"]`, 1],
    ["placeholder + name", element.getAttribute("placeholder") && element.getAttribute("name"), () => `${tag}[placeholder="${escapeAttribute(element.getAttribute("placeholder"))}"][name="${escapeAttribute(element.getAttribute("name"))}"]`, 1],
    ["name + type", element.getAttribute("name") && element.getAttribute("type"), () => `${tag}[name="${escapeAttribute(element.getAttribute("name"))}"][type="${escapeAttribute(element.getAttribute("type"))}"]`, 2],
    ["role + aria-label", element.getAttribute("role") && element.getAttribute("aria-label"), () => `${tag}[role="${escapeAttribute(element.getAttribute("role"))}"][aria-label="${escapeAttribute(element.getAttribute("aria-label"))}"]`, 2],
    ["aria-labelledby + role", labelledBy && element.getAttribute("role"), () => `${tag}[aria-labelledby="${escapeAttribute(element.getAttribute("aria-labelledby"))}"][role="${escapeAttribute(element.getAttribute("role"))}"]`, 2]
  ];
  for (const [rule, value, create, priority] of combinations) {
    if (value && accepts(create()) && uniqueCandidate(element, create())) return { selector: create(), rule, priority, status: "stable" };
  }

  const candidates = [
    ["id", element.id, (value) => `#${escapeCssIdentifier(value)}`, 1, (v) => !isDynamicId(v)],
    ["role", element.getAttribute("role"), (value) => `${tag}[role="${escapeAttribute(value)}"]`, 2],
    ["aria-label", element.getAttribute("aria-label"), (value) => `${tag}[aria-label="${escapeAttribute(value)}"]`, 2],
    ["aria-labelledby", labelledBy, (value) => `${tag}[aria-labelledby="${escapeAttribute(value)}"]`, 2],
    ["value", supportsValueSelector && attributeValue, (value) => `${tag}[value="${escapeAttribute(value)}"]`, 3],
    ["value parcial", supportsValueSelector && attributeValue, (value) => `${tag}[value*="${escapeAttribute(value)}"]`, 3],
    ["name", element.getAttribute("name"), (value) => `${tag}[name="${escapeAttribute(value)}"]`, 3, (v) => !isDynamicId(v)],
    ["type", element.getAttribute("type"), (value) => `${tag}[type="${escapeAttribute(value)}"]`, 3],
    ["autocomplete", element.getAttribute("autocomplete"), (value) => `${tag}[autocomplete="${escapeAttribute(value)}"]`, 3],
    ["placeholder", element.getAttribute("placeholder"), (value) => `${tag}[placeholder="${escapeAttribute(value)}"]`, 4]
  ];
  for (const [rule, value, create, priority, validate] of candidates) {
    if (!value) continue;
    if (validate && !validate(value)) continue;
    const selector = create(value);
    if (accepts(selector) && uniqueCandidate(element, selector)) return { selector, rule, priority, status: "stable" };
  }

  const text = staticText(element);
  if (text && !candidates.some(([, value]) => value)) {
    return {
      selector: fallbackSelector(element),
      rule: "texto visível estático",
      priority: 4,
      status: "fragile",
      suggestion: `Adicionar data-cy estável para o elemento "${text.slice(0, 50)}".`
    };
  }
  return {
    selector: fallbackSelector(element),
    rule: "fallback proibido",
    priority: 5,
    status: "fragile",
    suggestion: `Adicionar data-cy estável para ${tag}${element.getAttribute("name") ? ` ${element.getAttribute("name")}` : ""}.`
  };
}

// Pai, filhos e tag lidos pelos protótipos: num <form>, um campo com name="parentElement" (ou
// "children", "tagName") esconde o membro do form (DOM clobbering) e o laço não terminaria.
function protoGetter(proto, name) {
  let owner = proto;
  while (owner && !Object.prototype.hasOwnProperty.call(owner, name)) owner = Object.getPrototypeOf(owner);
  const descriptor = owner && Object.getOwnPropertyDescriptor(owner, name);
  return (target) => descriptor.get.call(target);
}

function fallbackSelector(element) {
  const parentOf = protoGetter(Node.prototype, "parentElement");
  const childrenOf = protoGetter(Element.prototype, "children");
  const tagOf = protoGetter(Element.prototype, "tagName");
  const parts = [];
  let node = element;
  while (node && node.nodeType === Node.ELEMENT_NODE && node !== document.body) {
    const parent = parentOf(node);
    const tag = tagOf(node);
    const siblings = parent ? Array.from(childrenOf(parent)).filter((child) => tagOf(child) === tag) : [];
    const index = siblings.indexOf(node);
    parts.unshift(`${tag.toLowerCase()}${siblings.length > 1 ? `:nth-of-type(${index + 1})` : ""}`);
    const selector = parts.join(" > ");
    if (uniqueCandidate(element, selector)) return selector;
    node = parent;
  }
  return parts.join(" > ");
}

function fieldFromTarget(target) {
  if (!(target instanceof Element)) return null;
  if (target.matches(FIELD_SELECTOR)) return target;
  if (target.matches("li[list-select], [role='option'], .ui-menu-item")) {
    const group = target.closest("form, fieldset, .form-group, .field, .form-field, [role='group']") || target.parentElement;
    const customSelect = group && group.querySelector(CUSTOM_FIELD_SELECTOR);
    if (customSelect) return customSelect;
  }
  const label = target.closest("label");
  if (label) {
    if (label.control) return label.control;
    const nested = label.querySelector(FIELD_SELECTOR);
    if (nested) return nested;
    const forId = label.getAttribute("for");
    if (forId) return document.getElementById(forId);
  }
  const container = target.closest("form, fieldset, .form-group, .field, .form-field, [role='group']");
  return container ? container.querySelector(FIELD_SELECTOR) : null;
}

function captureNextClick(sendResponse) {
  const onClick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    document.removeEventListener("click", onClick, true);
    const element = fieldFromTarget(event.target) ||
      (event.target instanceof Element && event.target.closest("button, a[href], [role='button'], [role='link']"));
    if (!element) {
      sendResponse({ captured: false });
      return;
    }
    sendResponse({
      captured: true,
      field: {
        ...describe(element, 0),
        label: fieldLabel(element) || element.tagName.toLowerCase(),
        inferredType: inferType(element),
        tagName: element.tagName.toLowerCase(),
        inputType: element.type || ""
      }
    });
  };
  document.addEventListener("click", onClick, true);
  setTimeout(() => document.removeEventListener("click", onClick, true), 30000);
}

function isRequiredField(element, labelText) {
  if (element.required || element.getAttribute("aria-required") === "true") return true;
  const rotulo = labelText == null ? labelsFor(element) : labelText;
  return /\*/.test(rotulo);
}

function describe(element, index, options = {}) {
  const locator = selectorFor(element, options);
  const labelText = cleanText(labelsFor(element));
  const label = fieldLabel(element, labelText) || `${element.tagName.toLowerCase()} ${index + 1}`;
  // O locatorName é chave do JSON usado em automações: só o genérico "input N" cede lugar ao
  // aria-label, e o número continua para campos com o mesmo aria-label não colidirem.
  const locatorContext = labelText || element.getAttribute("name") || element.getAttribute("placeholder") ||
    `${cleanText(element.getAttribute("aria-label")) || element.tagName.toLowerCase()} ${index + 1}`;
  return {
    key: `${locator.selector || locator.rule}::${index}`,
    selector: locator.selector,
    label: label.slice(0, 120),
    inferredType: inferType(element),
    tagName: element.tagName.toLowerCase(),
    inputType: element.type || "",
    value: element.value || "",
    required: isRequiredField(element, labelText),
    disabled: Boolean(element.disabled),
    selectorRule: locator.rule,
    selectorStatus: locator.status,
    selectorSuggestion: locator.suggestion || "",
    locatorName: locatorName(element, locatorContext)
  };
}

function locatorName(element, label) {
  const route = (window.location.pathname.split("/").filter(Boolean).pop() || "pagina")
    .replace(/\.[^.]+$/, "").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  const context = (label || element.getAttribute("name") || element.tagName).replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  return `${route}-${context}-${(element.getAttribute("type") || element.tagName).toLowerCase()}`.replace(/-+/g, "-");
}

function scan() {
  return collectFields((element, index) => describe(element, index));
}

function collectFields(describeField) {
  const nativeFields = Array.from(document.querySelectorAll(FIELD_SELECTOR));
  const customFields = Array.from(document.querySelectorAll(CUSTOM_FIELD_SELECTOR))
    .filter((element) => !element.closest("multi-select") || element.tagName.toLowerCase() === "multi-select");
  const elements = nativeFields.concat(customFields)
    .filter((element, index, fields) => {
      return !IGNORED_TYPES.has(String(element.type || "").toLowerCase()) &&
        visible(element) && !element.disabled && fields.indexOf(element) === index;
    })
    .map((element, index) => describeField(element, index));
  const selectors = new Map();
  elements.forEach((item) => {
    if (!item.selector) return;
    selectors.set(item.selector, (selectors.get(item.selector) || 0) + 1);
  });
  return elements.map((item) => item.selector && selectors.get(item.selector) > 1
    ? {
      ...item,
      selectorRule: "colisão após fallback",
      selectorStatus: "fragile",
      selectorSuggestion: "Adicionar data-cy único ao elemento para eliminar a colisão."
    }
    : item);
}

function insideExtensionControl(element) {
  return Boolean(element.closest("[data-fakedata-control]"));
}

function buttonLabel(element) {
  const text = (element.textContent || "").replace(/\s+/g, " ").trim();
  const label = element.getAttribute("aria-label") || text || element.getAttribute("value") ||
    element.getAttribute("title") || element.tagName.toLowerCase();
  return label.trim().slice(0, 120);
}

function withoutValue(item) {
  const { value: _value, ...rest } = item;
  return rest;
}

// Mapeamento automático: campos (como no scan) e botões visíveis, sem o valor digitado.
// Botões desabilitados entram: costumam ser habilitados depois que o formulário é preenchido.
function scanAutoMapElements() {
  const options = { allowTypedValue: false, allowDynamicReferences: false };
  const fieldElements = [];
  const fields = collectFields((element, index) => {
    fieldElements.push(element);
    return describe(element, index, options);
  })
    .filter((item, index) => !insideExtensionControl(fieldElements[index]))
    .map((item) => ({ ...withoutValue(item), kind: "field" }));
  const buttons = Array.from(document.querySelectorAll(BUTTON_SELECTOR))
    .filter((element, index, list) => list.indexOf(element) === index && !fieldElements.includes(element) &&
      !insideExtensionControl(element) && visible(element))
    .map((element, index) => ({
      element,
      item: {
        ...withoutValue(describe(element, fields.length + index, options)),
        label: buttonLabel(element),
        inferredType: "button",
        kind: "button"
      }
    }))
    // role="button" em elemento não nativo (ex.: cabeçalho de grade) só entra com seletor
    // estável: sem isso viraria uma cadeia nth-of-type que quebra com qualquer mudança.
    .filter(({ element, item }) => ["BUTTON", "INPUT"].includes(element.tagName) || item.selectorStatus === "stable")
    .map(({ item }) => item);
  return fields.concat(buttons);
}

function currentPageUrl() {
  try {
    return window.location.href;
  } catch {
    return null;
  }
}

function pageSignature() {
  const url = currentPageUrl();
  if (url === null) return "";
  return url + "::" + Array.from(document.querySelectorAll(`${FIELD_SELECTOR}, ${CUSTOM_FIELD_SELECTOR}`))
    .filter(visible)
    .map((element) => {
      const locator = selectorFor(element);
      return `${locator.selector}|${locator.rule}|${locator.status}`;
    })
    .join("|");
}

function notifyPageChanged() {
  const url = currentPageUrl();
  if (url === null) return;
  const signature = pageSignature();
  if (!pendingDomChange && signature === lastPageSignature) return;
  const previousUrl = lastPageSignature.split("::")[0];
  const urlChanged = previousUrl !== url;
  lastPageSignature = signature;
  pendingDomChange = false;
  if (runtimeContextInvalidated || typeof chrome === "undefined" || !chrome.runtime ||
    typeof chrome.runtime.sendMessage !== "function") return;
  try {
    chrome.runtime.sendMessage({
      action: ACTIONS.PAGE_CONTENT_CHANGED,
      url,
      changeType: urlChanged ? "route" : "dom"
    });
  } catch (error) {
    if (!/Extension context invalidated/i.test(String(error && error.message))) throw error;
    runtimeContextInvalidated = true;
  }
}

function schedulePageChangeNotification(domChanged = false) {
  pendingDomChange = pendingDomChange || domChanged;
  clearTimeout(pageChangeTimer);
  pageChangeTimer = setTimeout(notifyPageChanged, 250);
}

function installNavigationObserver() {
  const originalPushState = history.pushState;
  const originalReplaceState = history.replaceState;
  const onPushState = function (...args) {
    const result = originalPushState.apply(this, args);
    schedulePageChangeNotification();
    return result;
  };
  const onReplaceState = function (...args) {
    const result = originalReplaceState.apply(this, args);
    schedulePageChangeNotification();
    return result;
  };
  history.pushState = onPushState;
  history.replaceState = onReplaceState;
  const onPopState = () => schedulePageChangeNotification();
  const onHashChange = () => schedulePageChangeNotification();
  window.addEventListener("popstate", onPopState);
  window.addEventListener("hashchange", onHashChange);
  let observer = null;
  if (document.body) {
    observer = new MutationObserver((records) => {
      const relevant = records.some((record) => {
        if (record.target instanceof Element && record.target.closest("[data-fakedata-control]")) return false;
        return Array.from(record.addedNodes).some((node) =>
          node instanceof Element && !node.closest("[data-fakedata-control]") &&
          !node.querySelector("[data-fakedata-control]")
        );
      });
      if (relevant) schedulePageChangeNotification(true);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }
  lastPageSignature = pageSignature();
  return () => {
    observer?.disconnect();
    window.removeEventListener("popstate", onPopState);
    window.removeEventListener("hashchange", onHashChange);
    if (history.pushState === onPushState) history.pushState = originalPushState;
    if (history.replaceState === onReplaceState) history.replaceState = originalReplaceState;
    clearTimeout(pageChangeTimer);
  };
}

// Palavras de um texto, separadas por um espaço. "Solteiro(a)" vira "solteiro" e o "+"
// fica. O "-" sai, por isso o tipo sanguíneo tem níveis próprios (parseBloodType).
function optionWords(value) {
  return normalize(value)
    .replace(/\((?:a|o|as|os)\)/g, " ")
    .replace(/[^a-z0-9+]+/g, " ")
    .trim();
}

// Resultado do primeiro nível que encontrou alguma opção, ou -1.
function firstMatch(levels) {
  for (const level of levels) {
    const index = level();
    if (index !== -1) return index;
  }
  return -1;
}

const hasWords = (text, words) => words !== "" && ` ${text} `.includes(` ${words} `);

// "SP - São Paulo", "Campinas - SP" ou "Campinas (SP)": nome e sigla em separado.
function splitCodeAndName(value) {
  const text = String(value).trim();
  const leading = text.match(/^([A-Z]{2})\s*[-–—/]\s*(.+)$/);
  const trailing = text.match(/^(.+?)\s*(?:[-–—/]\s*([A-Z]{2})|\(([A-Z]{2})\))$/);
  if (!leading && !trailing) return null;
  const [code, name] = leading ? [leading[1], leading[2]] : [trailing[2] || trailing[3], trailing[1]];
  return { code: optionWords(code), name: optionWords(name) };
}

// A opção é só a sigla, só o nome ou os dois juntos; números (código IBGE) não contam.
function isCodeOrName(words, { code, name }) {
  const list = words.split(" ");
  const rest = list.filter((word) => word !== code && !/^\d+$/.test(word)).join(" ");
  return rest === name || (rest === "" && list.includes(code));
}

// Um texto começa em início de palavra do outro ("fem" em "feminino"). Com menos de 3
// letras não vale: "pa" está em "paulo".
function sharesExcerpt(first, second) {
  const [short, long] = first.length <= second.length ? [first, second] : [second, first];
  return short.length >= 3 && ` ${long}`.includes(` ${short}`);
}

// Grupo e Rh no começo ou no meio do texto: "A+", "A (-)", "A Rh+", "A pos", "A - Negativo",
// "A_NEG". O sinal só vale sem palavra depois: "Classe A - Especial" não é tipo sanguíneo.
const BLOOD_TYPE = /(?:^|[^a-z0-9])(ab|a|b|o)[\s_(,]*(?:[-\u2010-\u2015\u2212]\s*)?(?:(?:fator\s*)?rh\s*d?)?[\s_(:]*(?:(\+|pos(?:itiv[aeo]?)?(?![a-z]))|([-\u2010-\u2015\u2212](?!\s*[a-z0-9])|neg(?:ativ[aeo]?)?(?![a-z])))/;

// { group: "ab", rh: "-", whole }: whole quando o texto é só o tipo sanguíneo. Sem tipo, null.
function parseBloodType(value) {
  const text = String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const match = text.match(BLOOD_TYPE);
  if (!match) return null;
  return { group: match[1], rh: match[2] ? "+" : "-", whole: match.index === 0 && /^\)?$/.test(text.slice(match[0].length)) };
}

// Níveis do tipo sanguíneo: grupo e Rh iguais e, em lista sem Rh, só o grupo ("AB", "Grupo A").
// Não há nível por palavra: "A-" nunca pode cair em "A positivo".
function bloodTypeLevels({ group, rh }, first) {
  const matches = (text) => {
    const type = parseBloodType(text);
    return Boolean(type) && type.group === group && type.rh === rh;
  };
  const onlyGroup = (words) => words.replace(/^(?:(?:grupo|tipo|sangue|sanguineo) )+/, "") === group;
  return [
    () => first((item) => matches(item.text)),
    () => first((item) => matches(item.value)),
    () => first((item) => !parseBloodType(item.text) && !parseBloodType(item.value) &&
      (onlyGroup(item.textWords) || onlyGroup(item.valueWords)))
  ];
}

// Índice da opção ({ value, text }) que corresponde ao valor, ou -1. Vale para o select
// nativo e o customizado. Cada nível só é tentado se nenhuma opção atendeu ao anterior;
// nos níveis de palavras e de trecho, vence o texto de tamanho mais próximo do valor
// ("Mato Grosso" antes de "Mato Grosso do Sul"). O value vem antes do texto porque o
// Desfazer devolve o value anterior.
function findMatchingOption(options, value) {
  const raw = String(value ?? "").trim();
  if (!raw) return -1;
  const wanted = optionWords(raw);
  const items = options.map((option) => ({
    value: String(option.value || "").trim(),
    text: String(option.text || "").trim(),
    valueWords: optionWords(option.value),
    textWords: optionWords(option.text)
  }));
  const first = (matches) => items.findIndex(matches);
  const closest = (target, matches) => items.reduce((best, item, index) => {
    if (!item.textWords || !matches(item)) return best;
    const distance = (candidate) => Math.abs(candidate.textWords.length - target.length);
    return best === -1 || distance(item) < distance(items[best]) ? index : best;
  }, -1);

  const levels = [
    () => first((item) => item.value === raw),
    () => first((item) => item.text === raw)
  ];
  const bloodType = parseBloodType(raw);
  const parts = splitCodeAndName(raw);
  if (bloodType && bloodType.whole) {
    levels.push(...bloodTypeLevels(bloodType, first));
    return firstMatch(levels);
  }
  levels.push(
    // Valor só com símbolos ("*") não tem palavras: vale apenas o texto idêntico.
    () => first((item) => wanted !== "" && item.valueWords === wanted),
    () => first((item) => wanted !== "" && item.textWords === wanted)
  );
  if (parts) {
    const { code, name } = parts;
    // Sem nível por trecho: "Pará" não pode ser escolhido no lugar de "Paraíba".
    levels.push(
      () => first((item) => isCodeOrName(item.textWords, parts)),
      () => first((item) => isCodeOrName(item.valueWords, parts)),
      () => first((item) => hasWords(item.textWords, name) && hasWords(item.textWords, code)),
      () => first((item) => hasWords(item.textWords, code) || hasWords(item.valueWords, code)),
      () => closest(name, (item) => hasWords(item.textWords, name))
    );
  } else {
    // Opções de uma letra ("M", "F") correspondem à inicial de uma palavra.
    const initial = /^[a-z]{4}/.test(wanted) ? wanted[0] : null;
    levels.push(
      () => closest(wanted, (item) => hasWords(item.textWords, wanted) ||
        (item.textWords.length >= 3 && hasWords(wanted, item.textWords))),
      () => first((item) => item.textWords === initial),
      () => closest(wanted, (item) => sharesExcerpt(item.textWords, wanted))
    );
  }
  return firstMatch(levels);
}

export {
  captureNextClick,
  findMatchingOption,
  installNavigationObserver,
  inferType,
  isCustomSelect,
  normalize,
  pageSignature,
  notifyPageChanged,
  scan,
  scanAutoMapElements,
  SELECT2_OPTION_SELECTOR,
  selectorFor,
  visible,
  isDynamicId,
  isAngularAttribute,
  isAngularClass,
  hasAngularAttributes,
  fieldFromTarget,
  labelsFor,
  fallbackSelector,
  staticText,
  uniqueCandidate,
  escapeAttribute,
  escapeCssIdentifier,
  hasAny
};
