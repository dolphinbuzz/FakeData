// Estrutura (nomes e tipos dos campos) de corpos JSON do mapeamento de endpoints. Nunca guarda
// valores. Lógica pura, usada pelo coletor (content script, por import() dinâmico: por isso
// está em web_accessible_resources) e pela exportação do Swagger e da documentação.
//
// Formato de um nó: { types: [...], props?: [[nome, nó]...], items?: nó, extra?: nó,
// optional?: true, cut?: true }. `props` é uma lista de pares (e não um objeto) para manter a
// ordem e não ter problema com nomes como "__proto__"; `extra` é o additionalProperties;
// `cut` marca o que passou dos limites.

// Os mesmos limites e as mesmas regras de describeValue/isDataName estão no gravador
// (endpoint-recorder.js), que é um script clássico no mundo da página e não importa módulos.
// tests/endpoint-shape.test.js compara os dois.
const MAX_DEPTH = 8;
const MAX_FIELDS = 60;
const MAX_NODES = 400;
const MAX_ITEMS = 100;
// Tamanho máximo de uma estrutura guardada e da soma delas na sessão (cota do storage.session).
export const SHAPE_BYTES_LIMIT = 8 * 1024;
export const TOTAL_SHAPE_BYTES_LIMIT = 1024 * 1024;

const SHAPE_TYPES = ["string", "date", "date-time", "uuid", "integer", "number", "boolean", "null", "array", "object"];
const TEXT_FORMATS = ["date", "date-time", "uuid"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
// RFC 3339: sem fuso não é date-time para o OpenAPI.
const DATE_TIME = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,9})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

/**
 * O nome do campo é um dado de alguém (CPF, e-mail, UUID, número, id, placa, nome com espaço),
 * e não um nome de campo da API? Na dúvida responde que sim: o campo vira additionalProperties.
 */
export function isDataName(name) {
  if (name === "__proto__" || name.length > 40) return true;
  if (/^@odata\.[A-Za-z.]+$/.test(name)) return false;
  if (!/^[@$]?[\p{L}_$][\p{L}0-9_$-]*$/u.test(name)) return true;
  if (/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(name)) return true;
  if (name.length >= 20 && /\d/.test(name)) return true;
  if (/^[0-9a-f]{12,}$/i.test(name) && /\d/.test(name)) return true;
  // Id aleatório com maiúsculas e minúsculas misturadas (cus_NffrFeUfNV2Hib): pedaços curtos demais.
  const parts = name.match(/[A-Z]?[a-z]+|[A-Z]+|\d+/g) || [];
  if (name.length >= 12 && parts.length >= 5 && parts.join("").length < parts.length * 3) return true;
  return (name.match(/\d/g) || []).length >= 4 || (name.match(/\d+/g) || []).length >= 3;
}

function kindOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "string") {
    if (DATE.test(value)) return "date";
    if (DATE_TIME.test(value)) return "date-time";
    return UUID.test(value) ? "uuid" : "string";
  }
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value === "boolean" ? "boolean" : "object";
}

// Objeto usado como mapa com chaves que parecem nomes de campo ({ maria: {...}, joao: {...} }):
// três ou mais irmãos com a mesma cara, ou vinte ou mais só com números ou booleanos. Visto no
// próprio valor, antes de unir com os vizinhos, para que as chaves nem entrem na estrutura.
function isNameMap(value, keys) {
  const items = keys.map((key) => value[key]);
  if (keys.length >= 20 && items.every((item) => item === null || typeof item === "number" || typeof item === "boolean")) return true;
  if (keys.length < 3) return false;
  const counts = new Map();
  for (const item of items) {
    const fields = new Set();
    (Array.isArray(item) ? item.slice(0, MAX_ITEMS) : [item]).forEach((entry) => {
      if (entry && typeof entry === "object" && !Array.isArray(entry)) Object.keys(entry).forEach((name) => fields.add(name));
    });
    if (!fields.size) return false;
    fields.forEach((name) => counts.set(name, (counts.get(name) || 0) + 1));
  }
  const shared = [...counts.values()].filter((count) => count === items.length).length;
  return shared > 0 && shared * 2 >= counts.size;
}

function observe(node, value, depth, budget) {
  const kind = kindOf(value);
  if (!node.types.includes(kind)) node.types.push(kind);
  if (kind !== "array" && kind !== "object") return;
  if (depth >= MAX_DEPTH) {
    node.cut = true;
    return;
  }
  const child = () => {
    if (budget.nodes <= 0) {
      node.cut = true;
      return null;
    }
    budget.nodes -= 1;
    return { types: [] };
  };
  if (kind === "array") {
    if (!value.length) return;
    if (!node.items) node.items = child() || undefined;
    if (!node.items) {
      delete node.items;
      return;
    }
    value.slice(0, MAX_ITEMS).forEach((item) => observe(node.items, item, depth + 1, budget));
    return;
  }
  const first = !node.props;
  if (first) node.props = [];
  const keys = Object.keys(value);
  const isMap = keys.filter(isDataName).length * 2 > keys.length || isNameMap(value, keys);
  const seen = new Set();
  keys.forEach((key) => {
    if (isMap || isDataName(key)) {
      if (!node.extra) {
        const extra = child();
        if (!extra) return;
        node.extra = extra;
      }
      observe(node.extra, value[key], depth + 1, budget);
      return;
    }
    seen.add(key);
    let entry = node.props.find(([name]) => name === key);
    if (!entry) {
      const created = node.props.length < MAX_FIELDS ? child() : null;
      if (!created) {
        node.cut = true;
        return;
      }
      if (!first) created.optional = true;
      entry = [key, created];
      node.props.push(entry);
    }
    observe(entry[1], value[key], depth + 1, budget);
  });
  node.props.forEach(([name, item]) => {
    if (!seen.has(name)) item.optional = true;
  });
}

/** Estrutura de um valor JSON já interpretado. */
export function describeValue(value) {
  const root = { types: [] };
  observe(root, value, 0, { nodes: MAX_NODES });
  return root;
}

/**
 * Tipo de um texto de query ou de formulário. Número com zero à esquerda ou com 10 dígitos ou
 * mais fica como texto: costuma ser documento, telefone ou código.
 */
export function describeText(text) {
  const value = String(text);
  if (/^(true|false)$/.test(value)) return { types: ["boolean"] };
  if (/^-?(0|[1-9]\d{0,8})$/.test(value)) return { types: ["integer"] };
  if (/^-?(0|[1-9]\d{0,8})\.\d{1,9}$/.test(value)) return { types: ["number"] };
  return { types: [kindOf(value)] };
}

// integer + number = number; formato de texto misturado com outro texto = string.
function normalizeTypes(types) {
  let result = [...new Set(types)];
  if (result.includes("number")) result = result.filter((type) => type !== "integer");
  const texts = result.filter((type) => type === "string" || TEXT_FORMATS.includes(type));
  if (texts.length > 1) {
    const position = result.indexOf(texts[0]);
    result = result.filter((type) => !texts.includes(type));
    result.splice(position, 0, "string");
  }
  return result;
}

// Campos do objeto (ou dos itens, numa lista de objetos), para comparar irmãos.
function innerFields(node) {
  const target = node.types.includes("array") ? node.items : node;
  return target && target.props && target.props.length ? target.props.map(([name]) => name) : null;
}

// Mapa dinâmico com chaves que parecem nomes de campo (ex.: { maria: {...}, joao: {...} }):
// três ou mais irmãos com a mesma cara, ou vinte ou mais só com números ou booleanos. Muitos
// textos lado a lado não contam: é a cara de um cadastro comum.
const COUNTER_TYPES = ["integer", "number", "boolean", "null"];

function looksLikeMap(props) {
  if (props.length >= 20 && props.every(([, node]) => node.types.every((type) => COUNTER_TYPES.includes(type)))) return true;
  if (props.length < 3) return false;
  const fields = props.map(([, node]) => innerFields(node));
  if (fields.some((list) => !list)) return false;
  const union = new Set(fields.flat());
  const shared = [...union].filter((name) => fields.every((list) => list.includes(name)));
  return shared.length > 0 && shared.length * 2 >= union.size;
}

function combine(a, b) {
  const result = { types: normalizeTypes([...a.types, ...b.types]) };
  if (a.props || b.props) {
    const other = new Map(b.props || []);
    const both = Boolean(a.props && b.props);
    const missing = (node) => (both ? { ...node, optional: true } : node);
    result.props = (a.props || []).map(([name, node]) => {
      if (!other.has(name)) return [name, missing(node)];
      const merged = combine(node, other.get(name));
      other.delete(name);
      return [name, merged];
    });
    other.forEach((node, name) => result.props.push([name, missing(node)]));
  }
  if (a.items || b.items) result.items = a.items && b.items ? combine(a.items, b.items) : a.items || b.items;
  if (a.extra || b.extra) result.extra = a.extra && b.extra ? combine(a.extra, b.extra) : a.extra || b.extra;
  if (a.optional || b.optional) result.optional = true;
  if (a.cut || b.cut) result.cut = true;
  return result;
}

function collapseMaps(node) {
  const result = { ...node, types: normalizeTypes(node.types) };
  if (node.items) result.items = collapseMaps(node.items);
  if (node.extra) result.extra = collapseMaps(node.extra);
  if (node.props) {
    result.props = node.props.map(([name, item]) => [name, collapseMaps(item)]);
    if (looksLikeMap(result.props)) {
      const { optional: _optional, ...extra } = result.props.map(([, item]) => item).concat(result.extra || []).reduce(combine);
      result.extra = extra;
      result.props = [];
    }
  }
  return result;
}

/** Une as estruturas de duas chamadas do mesmo endpoint. Aceita null (nada observado). */
export function mergeShapes(a, b) {
  if (!a || !b) return a || b ? collapseMaps(a || b) : null;
  return collapseMaps(combine(a, b));
}

function cleanNode(raw, depth, maxDepth, budget) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.types) || budget.nodes <= 0) return null;
  const types = [...new Set(raw.types.slice(0, 20).filter((type) => SHAPE_TYPES.includes(type)))];
  if (!types.length) return null;
  budget.nodes -= 1;
  const node = { types };
  const isObject = types.includes("object");
  const isArray = types.includes("array");
  let cut = Boolean(raw.cut);
  const nested = (item) => cleanNode(item, depth + 1, maxDepth, budget);
  if (depth >= maxDepth) {
    cut = cut || Boolean((isObject && (raw.props || raw.extra)) || (isArray && raw.items));
  } else {
    if (isObject && Array.isArray(raw.props)) {
      node.props = [];
      const seen = new Set();
      let extra = null;
      if (raw.props.length > MAX_FIELDS) cut = true;
      raw.props.slice(0, MAX_FIELDS).forEach((entry) => {
        if (!Array.isArray(entry) || typeof entry[0] !== "string" || seen.has(entry[0])) return;
        const item = nested(entry[1]);
        if (!item) {
          if (budget.nodes <= 0) cut = true;
          return;
        }
        if (isDataName(entry[0])) {
          extra = extra ? combine(extra, item) : item;
          return;
        }
        seen.add(entry[0]);
        node.props.push([entry[0], item]);
      });
      if (extra) {
        delete extra.optional;
        node.extra = extra;
      }
    }
    if (isObject && raw.extra) {
      const item = nested(raw.extra);
      if (item) node.extra = node.extra ? combine(node.extra, item) : item;
    }
    if (isArray && raw.items) {
      const item = nested(raw.items);
      if (item) node.items = item;
    }
  }
  if (raw.optional) node.optional = true;
  if (cut) node.cut = true;
  return node;
}

export function shapeBytes(shape) {
  return new TextEncoder().encode(JSON.stringify(shape)).length;
}

/**
 * Valida a estrutura vinda da página (não confiável): só tipos conhecidos, sem nome de campo
 * que seja dado e dentro dos limites. Se passar do tamanho, corta os níveis mais profundos.
 * @returns {object|null}
 */
export function sanitizeShape(raw) {
  for (let maxDepth = MAX_DEPTH; maxDepth >= 0; maxDepth -= 1) {
    const clean = cleanNode(raw, 0, maxDepth, { nodes: MAX_NODES });
    if (!clean) return null;
    const collapsed = collapseMaps(clean);
    if (shapeBytes(collapsed) <= SHAPE_BYTES_LIMIT) return collapsed;
  }
  return null;
}
