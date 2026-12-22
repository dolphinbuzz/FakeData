// Campos de confirmação ("Confirmar senha", "Repita o e-mail"): repetem o valor de outro
// campo do mesmo tipo, a origem. Lógica pura, usada no Preencher todos, no Preencher da
// linha e na etiqueta "Repete: <campo>" do cartão.

// Mesma regra de resolveFieldType (field-value.js), repetida para não criar import circular.
function resolveFieldType(field) {
  return field.dataType === "auto" ? field.inferredType : field.dataType;
}

// Texto normalizado (sem acento, minúsculo, camelCase e separadores viram espaço).
function normalizeText(value) {
  return String(value || "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const CONFIRMATION_PATTERN = /\b(confirm\w*|repit\w*|repet\w*|repeat\w*|redigit\w*|re enter|retype|novamente|again)\b/;

// Checkbox e radio ("Confirmo que li os termos") e o texto genérico não são confirmação.
const IGNORED_INPUT_TYPES = new Set(["checkbox", "radio"]);
const IGNORED_TYPES = new Set(["text", "button"]);

export function isConfirmationField(field) {
  if (!field || IGNORED_INPUT_TYPES.has(field.inputType)) return false;
  if (IGNORED_TYPES.has(resolveFieldType(field))) return false;
  const text = normalizeText([field.label, field.selector, field.locatorName].join(" "));
  return CONFIRMATION_PATTERN.test(text);
}

// Origem da confirmação: o campo do mesmo tipo, que não é confirmação, mais próximo antes
// dela; sem nenhum antes, o primeiro depois. null quando não há origem.
export function findConfirmationSource(fields, field) {
  if (!Array.isArray(fields) || !isConfirmationField(field)) return null;
  const type = resolveFieldType(field);
  const index = fields.indexOf(field);
  const isCandidate = (candidate) => candidate && candidate !== field &&
    resolveFieldType(candidate) === type && !isConfirmationField(candidate);
  const before = fields.slice(0, Math.max(index, 0)).reverse().find(isCandidate);
  if (before) return before;
  return fields.slice(index + 1).find(isCandidate) || null;
}
