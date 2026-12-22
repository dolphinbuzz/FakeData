// Conferência de documentos colados pelo QA: valida, detecta o tipo e põe/tira máscara.
// Lógica pura: sem DOM, sem rede, sem storage e sem console. O valor informado pode ser um
// documento real, então nada daqui guarda ou envia o que recebe.
//
// Os algoritmos não são repetidos aqui: os validadores dos geradores são a única fonte.
// O dígito esperado sai de testar, com o próprio validador, cada candidato possível para as
// posições verificadoras (no máximo 100 tentativas, com custo desprezível).
import { validarCNPJ, validarCnh, validarCPF, validarPis, validarTituloEleitor } from "../generators/documents.js";
import { validarChassi, validarPlaca, validarRenavam } from "../generators/vehicle.js";
import { validarLuhn } from "../generators/financial.js";
import { todosIguais } from "../generators/core.js";
import { applyMask } from "./mask.js";

export const DOCUMENT_TYPES = Object.freeze({
  CPF: "cpf",
  CNPJ: "cnpj",
  CNH: "cnh",
  PIS: "pis",
  VOTER_ID: "titulo-eleitor",
  RENAVAM: "renavam",
  VIN: "chassi",
  PLATE: "placa",
  CARD: "cartao",
  RG: "rg",
  STATE_REGISTRATION: "inscricao-estadual"
});

// Motivo do resultado: contrato estável para outras funcionalidades reaproveitarem.
export const VALIDATION_REASONS = Object.freeze({
  VALID: "valid",
  EMPTY: "empty",
  UNKNOWN_TYPE: "unknown-type",
  INVALID_CHARACTERS: "invalid-characters",
  INVALID_LENGTH: "invalid-length",
  REPEATED_CHARACTERS: "repeated-characters",
  CHECK_DIGIT_MISMATCH: "check-digit-mismatch",
  INVALID_FORMAT: "invalid-format",
  NO_CHECK_DIGIT: "no-check-digit"
});

const DIGITS = "0123456789";
const SEPARATORS = /[\s.\-/]/g;

const digitPairs = () => Array.from({ length: 100 }, (_, index) => String(index).padStart(2, "0"));

// Especificação de cada tipo. `checkDigits` diz onde ficam os verificadores e quais valores
// testar; `mask` usa os placeholders de domain/mask.js (posicionais).
const SPECS = {
  [DOCUMENT_TYPES.CPF]: {
    label: "CPF", lengths: [11], charset: /^\d+$/, mask: "###.###.###-##",
    validate: validarCPF, checkDigits: { start: 9, size: 2, candidates: digitPairs }
  },
  [DOCUMENT_TYPES.CNPJ]: {
    label: "CNPJ", lengths: [14], charset: /^[A-Z0-9]{12}\d{2}$/, alphanumeric: true, mask: "##.###.###/####-##",
    validate: validarCNPJ, checkDigits: { start: 12, size: 2, candidates: digitPairs }
  },
  [DOCUMENT_TYPES.CNH]: {
    label: "CNH", lengths: [11], charset: /^\d+$/,
    validate: validarCnh, checkDigits: { start: 9, size: 2, candidates: digitPairs }
  },
  [DOCUMENT_TYPES.PIS]: {
    label: "PIS", lengths: [11], charset: /^\d+$/, mask: "###.#####.##-#",
    validate: validarPis, checkDigits: { start: 10, size: 1, candidates: () => DIGITS.split("") }
  },
  [DOCUMENT_TYPES.VOTER_ID]: {
    label: "título de eleitor", lengths: [12], charset: /^\d+$/, mask: "#### #### ####",
    validate: validarTituloEleitor, checkDigits: { start: 10, size: 2, candidates: digitPairs }
  },
  [DOCUMENT_TYPES.RENAVAM]: {
    label: "Renavam", lengths: [11], charset: /^\d+$/,
    validate: validarRenavam, checkDigits: { start: 10, size: 1, candidates: () => DIGITS.split("") }
  },
  [DOCUMENT_TYPES.VIN]: {
    label: "chassi", lengths: [17], charset: /^[A-HJ-NPR-Z0-9]+$/, alphanumeric: true,
    validate: validarChassi, checkDigits: { start: 8, size: 1, candidates: () => `${DIGITS}X`.split("") }
  },
  [DOCUMENT_TYPES.PLATE]: {
    label: "placa", lengths: [7], charset: /^[A-Z0-9]+$/, alphanumeric: true, formatOnly: true,
    validate: validarPlaca
  },
  [DOCUMENT_TYPES.CARD]: {
    label: "cartão de crédito", lengths: [12, 13, 14, 15, 16, 17, 18, 19], autoLengths: [13, 15, 16, 19],
    charset: /^\d+$/, validate: validarLuhn,
    checkDigits: { start: -1, size: 1, candidates: () => DIGITS.split("") }
  },
  [DOCUMENT_TYPES.RG]: {
    label: "RG", charset: /^[A-Z0-9]+$/, alphanumeric: true, noCheckDigit: true
  },
  [DOCUMENT_TYPES.STATE_REGISTRATION]: {
    label: "inscrição estadual", charset: /^[A-Z0-9]+$/, alphanumeric: true, noCheckDigit: true
  }
};

// Ordem de exibição e de prioridade na detecção automática.
export const DOCUMENT_TYPE_ORDER = Object.freeze(Object.values(DOCUMENT_TYPES));
const AUTO_TYPES = DOCUMENT_TYPE_ORDER.filter((type) => !SPECS[type].noCheckDigit);

export const DOCUMENT_TYPE_LABELS = Object.freeze(Object.fromEntries(
  DOCUMENT_TYPE_ORDER.map((type) => [type, SPECS[type].label])
));

function clean(raw) {
  return String(raw ?? "").replace(SEPARATORS, "").toUpperCase();
}

function describeLengths(lengths) {
  return lengths.length === 1 ? String(lengths[0]) : `${lengths[0]} a ${lengths[lengths.length - 1]}`;
}

function checkDigitSlice(spec, value) {
  const { start, size } = spec.checkDigits;
  const from = start < 0 ? value.length + start : start;
  return { from, to: from + size };
}

// Procura, com o próprio validador, o valor das posições verificadoras que fecha o documento.
function findExpectedCheckDigits(spec, value) {
  const { from, to } = checkDigitSlice(spec, value);
  return spec.checkDigits.candidates()
    .find((candidate) => spec.validate(`${value.slice(0, from)}${candidate}${value.slice(to)}`)) ?? null;
}

export function validateDocument(type, raw) {
  const spec = SPECS[type];
  const value = clean(raw);
  const base = { type, value, length: value.length };
  if (!spec) return { ...base, valid: false, reason: VALIDATION_REASONS.UNKNOWN_TYPE };
  if (!value) return { ...base, valid: false, reason: VALIDATION_REASONS.EMPTY };
  if (spec.lengths && !spec.lengths.includes(value.length)) {
    return { ...base, valid: false, reason: VALIDATION_REASONS.INVALID_LENGTH, expectedLength: describeLengths(spec.lengths) };
  }
  if (!spec.charset.test(value)) return { ...base, valid: false, reason: VALIDATION_REASONS.INVALID_CHARACTERS };
  if (spec.noCheckDigit) return { ...base, valid: null, reason: VALIDATION_REASONS.NO_CHECK_DIGIT };
  if (spec.formatOnly) {
    return spec.validate(value)
      ? { ...base, valid: true, reason: VALIDATION_REASONS.VALID }
      : { ...base, valid: false, reason: VALIDATION_REASONS.INVALID_FORMAT };
  }
  if (todosIguais(value)) return { ...base, valid: false, reason: VALIDATION_REASONS.REPEATED_CHARACTERS };
  if (spec.validate(value)) return { ...base, valid: true, reason: VALIDATION_REASONS.VALID };
  const expected = findExpectedCheckDigits(spec, value);
  // Sem candidato possível, a base é uma sequência proibida (ex.: 111111111 no CPF).
  if (expected === null) return { ...base, valid: false, reason: VALIDATION_REASONS.REPEATED_CHARACTERS };
  const { from, to } = checkDigitSlice(spec, value);
  return {
    ...base,
    valid: false,
    reason: VALIDATION_REASONS.CHECK_DIGIT_MISMATCH,
    checkDigits: { expected, informed: value.slice(from, to) }
  };
}

// Tipos cujo tamanho e caracteres batem com a entrada (sem olhar o dígito).
function matchesShape(type, value) {
  const spec = SPECS[type];
  const lengths = spec.autoLengths || spec.lengths;
  return lengths.includes(value.length) && spec.charset.test(value);
}

// Entrada já formatada com a máscara de um tipo indica esse tipo (ex.: PIS ###.#####.##-#).
function maskMatches(type, raw) {
  const trimmed = String(raw ?? "").trim().toUpperCase();
  return Boolean(SPECS[type].mask) && trimmed !== clean(raw) && formatDocument(type, raw) === trimmed;
}

function preferMaskMatch(types, raw) {
  return [...types].sort((a, b) => Number(maskMatches(b, raw)) - Number(maskMatches(a, raw)));
}

export function detectDocumentTypes(raw) {
  const value = clean(raw);
  if (!value) return [];
  return AUTO_TYPES.filter((type) => matchesShape(type, value) && validateDocument(type, raw).valid === true);
}

// mode: "auto" (detecção automática) ou um dos DOCUMENT_TYPES (o usuário escolheu o tipo).
export function analyzeDocument(raw, mode = "auto") {
  if (mode !== "auto") {
    return { mode, activeType: mode, validTypes: [], candidates: [], result: validateDocument(mode, raw) };
  }
  const value = clean(raw);
  const validTypes = detectDocumentTypes(raw);
  const candidates = value ? AUTO_TYPES.filter((type) => matchesShape(type, value)) : [];
  const ranked = preferMaskMatch(validTypes.length ? validTypes : candidates, raw);
  const activeType = ranked[0] ?? null;
  const result = activeType
    ? validateDocument(activeType, raw)
    : { type: null, value, length: value.length, valid: false, reason: value ? VALIDATION_REASONS.UNKNOWN_TYPE : VALIDATION_REASONS.EMPTY };
  return { mode, activeType, validTypes: preferMaskMatch(validTypes, raw), candidates, result };
}

function joinLabels(labels) {
  if (labels.length < 2) return labels.join("");
  return `${labels.slice(0, -1).join(", ")} e ${labels[labels.length - 1]}`;
}

function describeMismatch({ expected, informed }) {
  const differing = [...expected].filter((digit, index) => digit !== informed[index]);
  return differing.length === 1
    ? `dígito verificador esperado ${differing[0]}`
    : `dígitos verificadores esperados ${expected}`;
}

function invalidText(spec, result) {
  const unit = spec.alphanumeric ? "caracteres" : "dígitos";
  switch (result.reason) {
    case VALIDATION_REASONS.INVALID_LENGTH:
      return `precisa de ${result.expectedLength} ${unit}, tem ${result.length}`;
    case VALIDATION_REASONS.INVALID_CHARACTERS:
      return "há caracteres que esse documento não aceita";
    case VALIDATION_REASONS.REPEATED_CHARACTERS:
      return "todos os caracteres são iguais";
    case VALIDATION_REASONS.INVALID_FORMAT:
      return "use o padrão ABC1234 ou ABC1D23";
    default:
      return describeMismatch(result.checkDigits);
  }
}

const NO_CHECK_DIGIT_DETAIL = {
  [DOCUMENT_TYPES.RG]: "Cada UF emite o RG com regra própria: só os caracteres foram conferidos.",
  [DOCUMENT_TYPES.STATE_REGISTRATION]: "Cada UF tem regra própria de dígito: só os caracteres foram conferidos."
};

// Texto pronto para a interface. tone: idle (nada a mostrar), valid, invalid ou neutral.
export function describeDocumentCheck(analysis) {
  const { activeType, validTypes, candidates, result, mode } = analysis;
  if (result.reason === VALIDATION_REASONS.EMPTY) return { tone: "idle", message: "", detail: "" };
  if (!activeType) {
    return {
      tone: "neutral",
      message: "Tipo não reconhecido",
      detail: `Nenhum documento tem ${result.length} caracteres nesse formato. Escolha o tipo em Conferir como.`
    };
  }
  const spec = SPECS[activeType];
  const notes = [];
  if (!spec.mask && !spec.noCheckDigit && activeType !== DOCUMENT_TYPES.PLATE) {
    notes.push(`${capitalize(spec.label)} não tem máscara: as duas cópias saem iguais.`);
  }
  if (result.reason === VALIDATION_REASONS.NO_CHECK_DIGIT) {
    return { tone: "neutral", message: `${capitalize(spec.label)} sem validação de dígito`, detail: NO_CHECK_DIGIT_DETAIL[activeType] };
  }
  if (result.valid) {
    const labels = (mode === "auto" && validTypes.length ? validTypes : [activeType]).map((type) => SPECS[type].label);
    if (labels.length > 1) notes.unshift(`O dígito fecha em mais de um tipo. A máscara segue ${spec.label}; troque em Conferir como.`);
    if (spec.formatOnly) notes.unshift("Placa não tem dígito verificador: só o formato foi conferido.");
    return { tone: "valid", message: `Válido como ${joinLabels(labels)}`, detail: notes.join(" ") };
  }
  if (mode === "auto" && candidates.length > 1) notes.unshift(`Conferido como ${spec.label}. Para outro tipo, use Conferir como.`);
  return { tone: "invalid", message: `Inválido como ${spec.label}: ${invalidText(spec, result)}`, detail: notes.join(" ") };
}

function capitalize(text) {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

// Máscara do tipo, ou o valor sem pontuação para os tipos sem máscara oficial.
// null quando o tamanho ou os caracteres não batem (não inventa máscara).
export function formatDocument(type, raw) {
  const spec = SPECS[type];
  const value = clean(raw);
  if (!spec || !value || !spec.charset.test(value)) return null;
  if (spec.lengths && !spec.lengths.includes(value.length)) return null;
  if (type === DOCUMENT_TYPES.PLATE) {
    if (!validarPlaca(value)) return null;
    return /^[A-Z]{3}\d{4}$/.test(value) ? `${value.slice(0, 3)}-${value.slice(3)}` : value;
  }
  if (type === DOCUMENT_TYPES.CARD) return value.replace(/(.{4})(?=.)/g, "$1 ");
  if (type === DOCUMENT_TYPES.RG) return value.length === 9 ? applyMask(value, "##.###.###-#") : value;
  return spec.mask ? applyMask(value, spec.mask) : value;
}

// Sem máscara: tira espaços, pontos, traços e barras (e põe letras em maiúsculas).
export function unformatDocument(_type, raw) {
  return clean(raw);
}
