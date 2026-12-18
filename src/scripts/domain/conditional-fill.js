// Preenchimento condicional: regras avaliadas em memória antes de enviar os
// campos para a página. Exemplo:
// { when: { field: "Estado", equals: "SP" }, then: [{ field: "Cidade", value: "Campinas" }] }

export const CONDITION_OPERATORS = ["equals", "notEquals", "contains", "empty", "notEmpty"];

function normalizar(valor) {
  return String(valor == null ? "" : valor)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

function valorEfetivo(field) {
  return field && field.fixed ? field.fixedValue : field && field.value;
}

function avaliar(condition, atual) {
  const esperado = condition.value;
  const operador = condition.operator || "equals";
  switch (operador) {
    case "equals": return String(atual == null ? "" : atual) === String(esperado == null ? "" : esperado);
    case "notEquals": return String(atual == null ? "" : atual) !== String(esperado == null ? "" : esperado);
    case "contains": return normalizar(atual).includes(normalizar(esperado));
    case "empty": return normalizar(atual) === "";
    case "notEmpty": return normalizar(atual) !== "";
    default: return false;
  }
}

export function validateConditionalRules(rules) {
  if (rules == null) return [];
  if (!Array.isArray(rules)) throw new TypeError("As regras condicionais devem ser uma lista.");
  return rules.map((rule, index) => {
    const prefixo = `Regra ${index + 1}`;
    if (!rule || typeof rule !== "object") throw new TypeError(`${prefixo}: formato inválido.`);
    const condition = rule.when;
    if (!condition || typeof condition !== "object") throw new TypeError(`${prefixo}: informe "when".`);
    if (!condition.field || typeof condition.field !== "string") {
      throw new TypeError(`${prefixo}: informe o campo da condição.`);
    }
    const operator = condition.operator || "equals";
    if (!CONDITION_OPERATORS.includes(operator)) {
      throw new TypeError(`${prefixo}: operador desconhecido "${operator}".`);
    }
    const actions = rule.then;
    if (!Array.isArray(actions) || actions.length === 0) {
      throw new TypeError(`${prefixo}: informe ao menos uma ação em "then".`);
    }
    actions.forEach((action) => {
      if (!action || typeof action !== "object" || !action.field) {
        throw new TypeError(`${prefixo}: cada ação precisa do campo de destino.`);
      }
    });
    let operatorValue = condition.operator;
    let compareValue = condition.value;
    // Aceita o atalho `{ "equals": "SP" }` além de `{ "operator": "equals", "value": "SP" }`.
    if (compareValue === undefined) {
      const atalhos = ["equals", "notEquals", "contains"];
      const atalho = atalhos.find((nome) => condition[nome] !== undefined);
      if (atalho) {
        operatorValue = atalho;
        compareValue = condition[atalho];
      }
    }
    const valorOperador = operatorValue || "equals";
    if (!CONDITION_OPERATORS.includes(valorOperador)) {
      throw new TypeError(`${prefixo}: operador desconhecido "${valorOperador}".`);
    }
    return {
      when: { field: condition.field, operator: valorOperador, value: compareValue },
      then: actions.map((action) => ({ field: action.field, value: action.value == null ? "" : action.value }))
    };
  });
}

export function parseConditionalRules(text) {
  const conteudo = String(text || "").trim();
  if (!conteudo) return [];
  let parsed;
  try {
    parsed = JSON.parse(conteudo);
  } catch (error) {
    throw new SyntaxError("Regras condicionais inválidas: JSON malformado.");
  }
  return validateConditionalRules(parsed);
}

export function applyConditionalRules(fields, rules = []) {
  const validas = validateConditionalRules(rules);
  if (!validas.length) return fields;
  const porRotulo = new Map();
  fields.forEach((field) => {
    if (field && field.label) porRotulo.set(normalizar(field.label), field);
  });
  const resultado = fields.map((field) => ({ ...field }));
  const copiaPorRotulo = new Map();
  resultado.forEach((field) => {
    if (field && field.label) copiaPorRotulo.set(normalizar(field.label), field);
  });

  validas.forEach((rule) => {
    const origem = porRotulo.get(normalizar(rule.when.field));
    if (!origem) return;
    if (!avaliar(rule.when, valorEfetivo(origem))) return;
    rule.then.forEach((action) => {
      const destino = copiaPorRotulo.get(normalizar(action.field));
      if (!destino) return;
      destino.value = action.value;
      destino.fixed = false;
      destino.fixedValue = "";
    });
  });
  return resultado;
}
