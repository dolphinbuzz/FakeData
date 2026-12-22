import { findConfirmationSource } from "./confirmation-fields.js";

export function resolveFieldType(field) {
  return field.dataType === "auto" ? field.inferredType : field.dataType;
}

// generate: (type, inputType) => valor. Só é chamada quando o campo NÃO é fixo.
export function resolveFieldValue(field, generate) {
  return field.fixed ? field.fixedValue : generate(resolveFieldType(field), field.inputType);
}

// Botões entram nos mapeamentos (ex.: mapeamento automático) só pelo seletor:
// não são preenchidos, limpos nem recebem botão flutuante.
export function isSelectorOnlyField(field) {
  return Boolean(field) && (field.kind === "button" || resolveFieldType(field) === "button");
}

/**
 * Valores do Preencher todos, na ordem dos campos.
 * - campo fixado: o valor fixado;
 * - confirmação ("Confirmar senha") sem "Valor próprio": o valor da origem nesta execução,
 *   com a opção ligada ou não, senão o formulário recusa;
 * - "Mesmo valor em campos do mesmo tipo" ligada e campo sem "Valor próprio": pickShared,
 *   que consulta o registro único da execução;
 * - demais: generateOwn, um valor só do campo.
 */
export function resolveFieldFills(fields, { pickShared, generateOwn, sameValueByType = true }) {
  const values = new Array(fields.length);
  const sources = fields.map((field) =>
    (field.fixed || field.ownValue ? null : findConfirmationSource(fields, field)));
  fields.forEach((field, index) => {
    if (sources[index]) return;
    if (field.fixed) values[index] = field.fixedValue;
    else if (sameValueByType && !field.ownValue) values[index] = pickShared(resolveFieldType(field), field.inputType);
    else values[index] = generateOwn(resolveFieldType(field), field.inputType);
  });
  // A origem nunca é confirmação, então já tem valor aqui.
  sources.forEach((source, index) => {
    if (source) values[index] = values[fields.indexOf(source)];
  });
  return values;
}
