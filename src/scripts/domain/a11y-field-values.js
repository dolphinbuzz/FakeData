// Ponto único de limpeza do relatório de acessibilidade.
//
// Fonte única: a página (accessibility-page-audit.js) lê o valor atual de todos os campos do
// documento e manda a lista de "segredos" junto com o resultado da análise, só na resposta
// interna do content script para a extensão. Aqui ficam as três peças que usam essa lista:
//
// 1. secretVariants: as formas em que um valor pode aparecer no relatório (número digitado,
//    arredondado em float32 pela árvore do Chrome, em notação científica, com separadores
//    locais; CPF, CNPJ, telefone e CEP com e sem pontuação; datas e horas como o navegador
//    mostra; cada linha de um texto longo; a forma escapada em HTML).
//    Também NFC e NFD, a forma codificada em URL e as formas que o outerHTML escreve.
// 2. createSecretMatcher: troca cada ocorrência por "***", sem diferenciar maiúsculas e com
//    qualquer sequência de espaços no texto valendo como um espaço. Valores de até 3
//    caracteres só contam como palavra inteira ("fim" não vira "***m"). Usa uma árvore de
//    prefixos compactada: o custo por posição do texto é o tamanho do trecho que casa.
// 3. sanitizeReport: percorre o relatório inteiro e limpa todo texto, menos as chaves
//    estruturais (ids, seletores, papéis, gravidade) e os textos fixos do catálogo. Campo novo
//    no relatório é limpo sem ninguém precisar lembrar dele.
//
// A lista de segredos nunca vai para o relatório, o storage nem para log: o relatório é
// montado, limpo, e a lista é descartada. buildFieldSecrets tem teto de campos e de tamanho;
// passou do teto, a limpeza fica incompleta e a interface avisa (report.cleaningIncomplete).

export const MASK = "***";

const SHORT_LIMIT = 3;
const BULLETS = /[\u2022\u25CF]+/g;
const WORD_CHAR = /[\p{L}\p{N}]/u;
const NUMBER_TEXT = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)(e[+-]?\d+)?$/i;
const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_TEXT = /^(\d{4})-(\d{2})$/;
const TIME_TEXT = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;
const DATETIME_TEXT = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/;

function collapse(text) {
  return String(text).replace(/[\s\u00A0\u202F]+/g, " ").trim();
}

function pageLocales() {
  const locales = ["pt-BR", "en-US"];
  const language = typeof navigator !== "undefined" && navigator && navigator.language;
  if (language && !locales.includes(language)) locales.push(language);
  return locales;
}

// Formatadores reaproveitados: criar um Intl.*Format por número custa caro (20.000 campos).
const formatters = new Map();
function formatter(kind, locale, options) {
  const key = `${kind}|${locale}|${JSON.stringify(options)}`;
  if (!formatters.has(key)) {
    let created = null;
    try {
      created = kind === "number" ? new Intl.NumberFormat(locale, options) : new Intl.DateTimeFormat(locale, options);
    } catch (_error) {
      created = null;
    }
    formatters.set(key, created);
  }
  return formatters.get(key);
}

function formatWith(kind, locale, options, value) {
  const format = formatter(kind, locale, options);
  return format ? safeFormat(() => format.format(value)) : "";
}

function safeFormat(callback) {
  try {
    return callback();
  } catch (_error) {
    return "";
  }
}

// %g do C++ (6 dígitos significativos, sem zeros à direita), como a árvore do Chrome escreve.
function shortGeneral(number) {
  const text = number.toPrecision(6);
  return text.replace(/(\.\d*?)0+(e|$)/, "$1$2").replace(/\.(e|$)/, "$1");
}

function numberVariants(text) {
  const number = Number(text.replace(",", "."));
  if (!Number.isFinite(number)) return [];
  const forms = [];
  [number, Math.fround(number)].forEach((value) => {
    forms.push(String(value), value.toExponential(), shortGeneral(value));
    pageLocales().forEach((locale) => {
      forms.push(formatWith("number", locale, { maximumFractionDigits: 20 }, value));
      forms.push(formatWith("number", locale, { maximumFractionDigits: 20, useGrouping: false }, value));
    });
  });
  return forms;
}

function dateForms(year, month, day) {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const forms = [
    `${year}-${month}-${day}`, `${day}/${month}/${year}`, `${month}/${day}/${year}`,
    `${Number(day)}/${Number(month)}/${year}`, `${Number(month)}/${Number(day)}/${year}`
  ];
  pageLocales().forEach((locale) => {
    forms.push(formatWith("date", locale, { timeZone: "UTC" }, date));
    forms.push(formatWith("date", locale, { timeZone: "UTC", dateStyle: "long" }, date));
    forms.push(formatWith("date", locale, { timeZone: "UTC", dateStyle: "medium" }, date));
  });
  return forms;
}

function timeForms(hours, minutes, seconds) {
  const date = new Date(Date.UTC(2000, 0, 1, Number(hours), Number(minutes), Number(seconds || 0)));
  const forms = [`${hours}:${minutes}`];
  if (seconds) forms.push(`${hours}:${minutes}:${seconds}`);
  pageLocales().forEach((locale) => {
    forms.push(formatWith("date", locale, { timeZone: "UTC", hour: "numeric", minute: "2-digit" }, date));
    forms.push(formatWith("date", locale, { timeZone: "UTC", hour: "numeric", minute: "2-digit", hour12: true }, date));
  });
  return forms;
}

function monthForms(year, month) {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  const forms = [`${year}-${month}`, `${month}/${year}`, `${Number(month)}/${year}`];
  pageLocales().forEach((locale) => {
    forms.push(formatWith("date", locale, { timeZone: "UTC", month: "long", year: "numeric" }, date));
    forms.push(formatWith("date", locale, { timeZone: "UTC", month: "short", year: "numeric" }, date));
  });
  return forms;
}

function calendarVariants(text) {
  const dateTime = DATETIME_TEXT.exec(text);
  if (dateTime) {
    const [, datePart, timePart] = dateTime;
    const dates = dateForms(...DATE_TEXT.exec(datePart).slice(1));
    const times = timeForms(...TIME_TEXT.exec(timePart).slice(1));
    return [...dates, ...times, ...dates.flatMap((date) => times.flatMap((time) => [`${date} ${time}`, `${date}, ${time}`]))];
  }
  const date = DATE_TEXT.exec(text);
  if (date) return dateForms(...date.slice(1));
  const month = MONTH_TEXT.exec(text);
  if (month) return monthForms(...month.slice(1));
  const time = TIME_TEXT.exec(text);
  if (time) return timeForms(...time.slice(1));
  return [];
}

function groups(digits, sizes, separators) {
  let position = 0;
  return sizes.map((size, index) => {
    const part = digits.slice(position, position + size);
    position += size;
    return `${index ? separators[index - 1] : ""}${part}`;
  }).join("");
}

// Documentos e telefones brasileiros com e sem pontuação.
function digitVariants(text) {
  const digits = text.replace(/\D/g, "");
  if (digits.length < 4) return [];
  const forms = [digits];
  if (digits.length === 11) {
    forms.push(groups(digits, [3, 3, 3, 2], [".", ".", "-"]), `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`,
      `${digits.slice(0, 2)} ${digits.slice(2, 7)}-${digits.slice(7)}`, `${digits.slice(2, 7)}-${digits.slice(7)}`, digits.slice(2));
  }
  if (digits.length === 10) {
    forms.push(`(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`, `${digits.slice(0, 2)} ${digits.slice(2, 6)}-${digits.slice(6)}`,
      `${digits.slice(2, 6)}-${digits.slice(6)}`, digits.slice(2));
  }
  if (digits.length === 9) forms.push(`${digits.slice(0, 5)}-${digits.slice(5)}`);
  if (digits.length === 8) forms.push(`${digits.slice(0, 5)}-${digits.slice(5)}`, `${digits.slice(0, 4)}-${digits.slice(4)}`);
  if (digits.length === 14) forms.push(groups(digits, [2, 3, 3, 4, 2], [".", ".", "/", "-"]));
  if (digits.length === 16) forms.push(groups(digits, [4, 4, 4, 4], [" ", " ", " "]));
  return forms;
}

// Como o outerHTML escreve o valor: em atributo só &, " e NBSP (as versões novas do Chrome
// escapam também < e >); em texto, &, < , > e NBSP. O apóstrofo nunca é escapado.
function htmlForms(text) {
  const amp = text.replace(/&/g, "&amp;");
  const nbsp = (value) => value.replace(/\u00A0/g, "&nbsp;");
  const attribute = nbsp(amp.replace(/"/g, "&quot;"));
  const angles = (value) => value.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return [attribute, angles(attribute), nbsp(angles(amp))];
}

function urlForms(text) {
  const forms = [];
  const component = safeFormat(() => encodeURIComponent(text));
  if (component) forms.push(component, component.replace(/%20/g, "+"));
  const uri = safeFormat(() => encodeURI(text));
  if (uri) forms.push(uri);
  return forms;
}

function variantsOfValue(raw) {
  const original = String(raw);
  const text = collapse(original);
  if (!text) return [];
  const forms = [original.trim(), text];
  original.split(/[\r\n]+/).map(collapse).forEach((line) => forms.push(line));
  if (NUMBER_TEXT.test(text)) forms.push(...numberVariants(text));
  forms.push(...calendarVariants(text));
  forms.push(...digitVariants(text));
  const base = forms.slice();
  base.forEach((form) => {
    ["NFC", "NFD"].forEach((normal) => {
      const normalized = form.normalize(normal);
      if (normalized !== form) forms.push(normalized);
    });
  });
  forms.slice().forEach((form) => {
    htmlForms(form).forEach((escaped) => { if (escaped !== form) forms.push(escaped); });
    urlForms(form).forEach((encoded) => { if (encoded !== form) forms.push(encoded); });
  });
  return forms;
}

// Teto da coleta: mais campos ou valores maiores do que isso deixam a limpeza incompleta (e a
// interface avisa), em vez de travar a página.
export const FIELD_SECRET_LIMITS = Object.freeze({ maxEntries: 20000, maxValueLength: 20000, maxTotalChars: 4000000 });

// entries: [{ type, value }] lidos pela página. Devolve as formas únicas e se coube tudo.
export function buildFieldSecrets(entries, limits = FIELD_SECRET_LIMITS) {
  const found = new Set();
  let complete = true;
  let total = 0;
  const list = Array.isArray(entries) ? entries : [];
  if (list.length > limits.maxEntries) complete = false;
  for (const entry of list.slice(0, limits.maxEntries)) {
    if (!entry || entry.value == null) continue;
    const value = String(entry.value);
    if (value.length > limits.maxValueLength) {
      complete = false;
      continue;
    }
    for (const form of variantsOfValue(value)) {
      // Sem collapse aqui: o casador já trata espaços; o &nbsp; das formas HTML precisa ficar.
      const text = form.trim();
      if (!text || found.has(text)) continue;
      total += text.length;
      if (total > limits.maxTotalChars) return { secrets: [...found], complete: false };
      found.add(text);
    }
  }
  return { secrets: [...found], complete };
}

export function secretVariants(entries) {
  return buildFieldSecrets(entries, { maxEntries: Infinity, maxValueLength: Infinity, maxTotalChars: Infinity }).secrets;
}

// ---------- casador ----------

const SPACE = /[\s\u00A0\u202F]/;

// Texto em minúsculas, com cada sequência de espaços virando um espaço, e o mapa de volta para
// as posições do texto original (a troca para minúsculas pode mudar o tamanho, como em "İ").
function normalizeWithMap(text) {
  let out = "";
  const starts = [];
  const ends = [];
  let index = 0;
  while (index < text.length) {
    if (SPACE.test(text[index])) {
      let end = index;
      while (end < text.length && SPACE.test(text[end])) end += 1;
      out += " ";
      starts.push(index);
      ends.push(end);
      index = end;
      continue;
    }
    const code = text.codePointAt(index);
    const size = code > 0xFFFF ? 2 : 1;
    const lower = String.fromCodePoint(code).toLowerCase();
    for (let unit = 0; unit < lower.length; unit += 1) {
      starts.push(index);
      ends.push(index + size);
    }
    out += lower;
    index += size;
  }
  return { out, starts, ends };
}

function normalizeSecret(secret) {
  return normalizeWithMap(String(secret == null ? "" : secret)).out.trim();
}

// Árvore de prefixos compactada (radix): cada aresta guarda um trecho de texto.
function createNode() {
  return { edges: new Map(), size: 0 };
}

function insert(root, text) {
  let node = root;
  let rest = text;
  while (rest) {
    const edge = node.edges.get(rest[0]);
    if (!edge) {
      const leaf = createNode();
      node.edges.set(rest[0], { label: rest, node: leaf });
      node = leaf;
      break;
    }
    let common = 0;
    while (common < edge.label.length && common < rest.length && edge.label[common] === rest[common]) common += 1;
    if (common < edge.label.length) {
      const middle = createNode();
      middle.edges.set(edge.label[common], { label: edge.label.slice(common), node: edge.node });
      edge.label = edge.label.slice(0, common);
      edge.node = middle;
    }
    node = edge.node;
    rest = rest.slice(common);
  }
  node.size = text.length;
}

export function createSecretMatcher(secrets) {
  const root = createNode();
  let count = 0;
  new Set((Array.isArray(secrets) ? secrets : []).map(normalizeSecret)).forEach((text) => {
    if (!text) return;
    insert(root, text);
    count += 1;
  });

  const isWordAt = (text, index) => index >= 0 && index < text.length && WORD_CHAR.test(text[index]);

  // Tamanho do segredo mais longo que começa em `index` (0 se nenhum). Segredos de até 3
  // caracteres só valem entre limites de palavra.
  function matchAt(text, index) {
    let node = root;
    let depth = 0;
    let best = 0;
    for (;;) {
      const edge = node.edges.get(text[index + depth]);
      if (!edge || !text.startsWith(edge.label, index + depth)) break;
      depth += edge.label.length;
      node = edge.node;
      if (node.size) {
        const short = [...text.slice(index, index + depth)].length <= SHORT_LIMIT;
        if (!short || (!isWordAt(text, index - 1) && !isWordAt(text, index + depth))) best = depth;
      }
    }
    return best;
  }

  function mask(value) {
    const text = String(value == null ? "" : value).replace(BULLETS, MASK);
    if (!count) return text;
    const { out, starts, ends } = normalizeWithMap(text);
    let output = "";
    let last = 0;
    let index = 0;
    while (index < out.length) {
      const size = matchAt(out, index);
      if (size) {
        const from = starts[index];
        const to = ends[index + size - 1];
        if (from >= last) {
          output += `${text.slice(last, from)}${MASK}`;
          last = to;
        }
        index += size;
      } else {
        index += 1;
      }
    }
    return output + text.slice(last);
  }

  function contains(value) {
    const { out } = normalizeWithMap(String(value == null ? "" : value));
    for (let index = 0; index < out.length; index += 1) if (matchAt(out, index)) return true;
    return false;
  }

  return { mask, contains, size: count };
}

// ---------- relatório ----------

// Chaves cujo conteúdo é estrutural (ids, enums, seletores recalculados na página sem valor de
// campo, estados com vocabulário fixo). Qualquer outra chave é texto e passa pelo casador.
export const STRUCTURAL_KEYS = Object.freeze(new Set([
  "analyzedAt", "axeVersion", "conformance", "criteria", "depth", "durationMs", "hidden", "id", "key", "kind",
  "outcome", "path", "role", "roleLabel", "rules", "ruleId", "selector", "severity", "source", "states", "tags",
  "version", "withReader"
]));

// Textos fixos do catálogo da extensão (data/a11y-rule-texts.js, data/axe-texts-pt-br.js):
// não vêm da página, e mascará-los só estragaria a leitura.
const CATALOG_PATHS = [
  /^issues\.\d+\.(title|summary|why|fix|example)$/,
  /^issues\.\d+\.nodes\.\d+\.summary$/,
  /^reader\.(reading|tab)\.\d+\.problem\.title$/
];

function isCatalog(path) {
  const joined = path.join(".");
  return CATALOG_PATHS.some((pattern) => pattern.test(joined));
}

// Valores de atributo e ids citados num seletor, sem os escapes de CSS.
function selectorTexts(selector) {
  const unescape = (text) => text.replace(/\\([0-9a-f]{1,6}) ?/gi, (_match, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/\\(.)/g, "$1");
  const texts = [...selector.matchAll(/="((?:\\.|[^"\\])*)"/g)].map((match) => unescape(match[1]));
  [...selector.matchAll(/#((?:\\.|[^\s#.[\]>+~:,()"'])+)/gu)].forEach((match) => texts.push(unescape(match[1])));
  return texts;
}

// Rede de segurança: a página já recalcula o seletor que levaria um valor (e, em último caso,
// usa o caminho por tags). Se mesmo assim um seletor com valor chegar aqui, ele sai como nulo:
// nunca mascarado (um seletor com *** acharia outro elemento ou nenhum).
function safeSelector(selector, matcher) {
  if (typeof selector !== "string") return selector;
  return selectorTexts(selector).some((text) => matcher.contains(text)) ? null : selector;
}

function walk(value, path, matcher) {
  if (typeof value === "string") return isCatalog(path) ? value : matcher.mask(value);
  if (Array.isArray(value)) return value.map((item, index) => walk(item, [...path, String(index)], matcher));
  if (value && typeof value === "object") {
    const clean = {};
    Object.entries(value).forEach(([key, item]) => {
      if (key === "selector") clean[key] = safeSelector(item, matcher);
      else clean[key] = STRUCTURAL_KEYS.has(key) ? item : walk(item, [...path, key], matcher);
    });
    return clean;
  }
  return value;
}

export function sanitizeReport(report, matcher) {
  return walk(report, [], matcher || createSecretMatcher([]));
}
