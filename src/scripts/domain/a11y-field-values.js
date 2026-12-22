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
// 2. createSecretMatcher: troca cada ocorrência por "***", sem diferenciar maiúsculas. Valores
//    de até 3 caracteres só contam como palavra inteira ("fim" não vira "***m").
// 3. sanitizeReport: percorre o relatório inteiro e limpa todo texto, menos as chaves
//    estruturais (ids, seletores, papéis, gravidade) e os textos fixos do catálogo. Campo novo
//    no relatório é limpo sem ninguém precisar lembrar dele.
//
// A lista de segredos nunca vai para o relatório, o storage nem para log: o relatório é
// montado, limpo, e a lista é descartada.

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
      forms.push(safeFormat(() => value.toLocaleString(locale, { maximumFractionDigits: 20 })));
      forms.push(safeFormat(() => value.toLocaleString(locale, { maximumFractionDigits: 20, useGrouping: false })));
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
    forms.push(safeFormat(() => date.toLocaleDateString(locale, { timeZone: "UTC" })));
    forms.push(safeFormat(() => date.toLocaleDateString(locale, { timeZone: "UTC", dateStyle: "long" })));
    forms.push(safeFormat(() => date.toLocaleDateString(locale, { timeZone: "UTC", dateStyle: "medium" })));
  });
  return forms;
}

function timeForms(hours, minutes, seconds) {
  const date = new Date(Date.UTC(2000, 0, 1, Number(hours), Number(minutes), Number(seconds || 0)));
  const forms = [`${hours}:${minutes}`];
  if (seconds) forms.push(`${hours}:${minutes}:${seconds}`);
  pageLocales().forEach((locale) => {
    forms.push(safeFormat(() => date.toLocaleTimeString(locale, { timeZone: "UTC", hour: "numeric", minute: "2-digit" })));
    forms.push(safeFormat(() => date.toLocaleTimeString(locale, { timeZone: "UTC", hour: "numeric", minute: "2-digit", hour12: true })));
  });
  return forms;
}

function monthForms(year, month) {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  const forms = [`${year}-${month}`, `${month}/${year}`, `${Number(month)}/${year}`];
  pageLocales().forEach((locale) => {
    forms.push(safeFormat(() => date.toLocaleDateString(locale, { timeZone: "UTC", month: "long", year: "numeric" })));
    forms.push(safeFormat(() => date.toLocaleDateString(locale, { timeZone: "UTC", month: "short", year: "numeric" })));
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

function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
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
  forms.slice().forEach((form) => {
    const escaped = escapeHtml(form);
    if (escaped !== form) forms.push(escaped);
  });
  return forms;
}

// entries: [{ type, value }] lidos pela página. Devolve a lista única de textos a esconder.
export function secretVariants(entries) {
  const found = new Set();
  (Array.isArray(entries) ? entries : []).forEach((entry) => {
    if (!entry || entry.value == null) return;
    variantsOfValue(entry.value).forEach((form) => {
      const text = collapse(form);
      if (text) found.add(text);
    });
  });
  return [...found];
}

// ---------- casador ----------

function normalizeForMatch(text) {
  return text.toLowerCase().replace(/[\u00A0\u202F]/g, " ");
}

export function createSecretMatcher(secrets) {
  const long = new Map();
  const short = new Set();
  (Array.isArray(secrets) ? secrets : []).forEach((secret) => {
    const text = normalizeForMatch(collapse(secret == null ? "" : secret));
    if (!text) return;
    if ([...text].length <= SHORT_LIMIT) {
      short.add(text);
      return;
    }
    const key = text.slice(0, SHORT_LIMIT + 1);
    const bucket = long.get(key) || [];
    bucket.push(text);
    long.set(key, bucket);
  });
  long.forEach((bucket) => bucket.sort((a, b) => b.length - a.length));

  const isWordAt = (text, index) => index >= 0 && index < text.length && WORD_CHAR.test(text[index]);

  // Tamanho do segredo que começa em `index` (0 se nenhum), o mais longo primeiro.
  function matchAt(lower, index) {
    const bucket = long.get(lower.slice(index, index + SHORT_LIMIT + 1));
    if (bucket) {
      const found = bucket.find((secret) => lower.startsWith(secret, index));
      if (found) return found.length;
    }
    if (short.size && !isWordAt(lower, index - 1)) {
      for (let size = SHORT_LIMIT; size >= 1; size -= 1) {
        const piece = lower.slice(index, index + size);
        if (piece.length === size && short.has(piece) && !isWordAt(lower, index + size)) return size;
      }
    }
    return 0;
  }

  function mask(value) {
    const text = String(value == null ? "" : value).replace(BULLETS, MASK);
    if (!long.size && !short.size) return text;
    const lower = normalizeForMatch(text);
    // Se a troca para minúsculas mudou o tamanho (caracteres raros), o resultado sai em minúsculas.
    const source = lower.length === text.length ? text : lower;
    let output = "";
    let last = 0;
    let index = 0;
    while (index < lower.length) {
      const size = matchAt(lower, index);
      if (size) {
        output += `${source.slice(last, index)}${MASK}`;
        index += size;
        last = index;
      } else {
        index += 1;
      }
    }
    return output + source.slice(last);
  }

  function contains(value) {
    const lower = normalizeForMatch(String(value == null ? "" : value));
    for (let index = 0; index < lower.length; index += 1) if (matchAt(lower, index)) return true;
    return false;
  }

  return { mask, contains, size: long.size + short.size };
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

function walk(value, path, matcher) {
  if (typeof value === "string") return isCatalog(path) ? value : matcher.mask(value);
  if (Array.isArray(value)) return value.map((item, index) => walk(item, [...path, String(index)], matcher));
  if (value && typeof value === "object") {
    const clean = {};
    Object.entries(value).forEach(([key, item]) => {
      clean[key] = STRUCTURAL_KEYS.has(key) ? item : walk(item, [...path, key], matcher);
    });
    return clean;
  }
  return value;
}

export function sanitizeReport(report, matcher) {
  return walk(report, [], matcher || createSecretMatcher([]));
}
