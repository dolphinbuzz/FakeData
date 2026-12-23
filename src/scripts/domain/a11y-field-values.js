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

// Número com milhar digitado como texto: "1.234,56" (pt-BR) ou "1,234.56" (en).
const GROUPED_PT = /^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/;
const GROUPED_EN = /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/;

function plainNumber(text) {
  if (GROUPED_PT.test(text)) return text.replace(/\./g, "").replace(",", ".");
  if (GROUPED_EN.test(text)) return text.replace(/,/g, "");
  return text.replace(",", ".");
}

function numberVariants(text) {
  const number = Number(plainNumber(text));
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
  // Só o que o navegador sempre codifica no caminho (espaço, acento, controle); "|" e afins crus.
  const minimal = safeFormat(() => text.replace(/[^\x21-\x7E]/gu, (char) => encodeURIComponent(char)));
  if (minimal) forms.push(minimal);
  return forms;
}

function variantsOfValue(raw) {
  const original = String(raw);
  const text = collapse(original);
  if (!text) return [];
  const forms = [original.trim(), text];
  original.split(/[\r\n]+/).map(collapse).forEach((line) => forms.push(line));
  if (NUMBER_TEXT.test(text) || GROUPED_PT.test(text) || GROUPED_EN.test(text)) forms.push(...numberVariants(text));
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
  // Valores curtos de campo de senha: o casador nunca usa a regra de identificador com eles.
  const strict = new Set();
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
      if (entry.type === "password" && text && [...text].length <= 2) strict.add(text);
      if (!text || found.has(text)) continue;
      total += text.length;
      if (total > limits.maxTotalChars) return { secrets: [...found], complete: false, strict: [...strict] };
      found.add(text);
    }
  }
  return { secrets: [...found], complete, strict: [...strict] };
}

export function secretVariants(entries) {
  return buildFieldSecrets(entries, { maxEntries: Infinity, maxValueLength: Infinity, maxTotalChars: Infinity }).secrets;
}

// ---------- casador ----------

// Espaços: qualquer espaço Unicode (\s já cobre NBSP, U+2009, U+202F, U+3000…) e o NBSP escrito
// como entidade pelo outerHTML (&nbsp;, &#160;, &#xa0;). Ignoráveis (somem): U+200B, U+200C,
// U+200D, U+2060 e o hífen suave.
const SPACE = /\s/;
const IGNORABLE = /\u200B|\u200C|\u200D|\u2060|\u00AD/;

function spaceAt(text, index, reading) {
  if (SPACE.test(text[index])) return 1;
  const decoded = decodedAt(text, index, reading);
  return decoded.size > 1 && (SPACE.test(decoded.char) || IGNORABLE.test(decoded.char)) ? decoded.size : 0;
}

// Codificação de URL no texto: uma sequência %XX que forma um caractere UTF-8 válido é lida
// como esse caractere (com o mapa apontando para a sequência inteira). Assim o valor casa mesmo
// quando a página codifica uma versão transformada dele (maiúsculas, outro espaço, NFD).
const HEX_PAIR = /^%[0-9a-f]{2}$/i;
function percentAt(text, index) {
  if (text[index] !== "%" || !HEX_PAIR.test(text.slice(index, index + 3))) return null;
  const lead = parseInt(text.slice(index + 1, index + 3), 16);
  const length = lead < 0x80 ? 1 : lead >= 0xC2 && lead < 0xE0 ? 2 : lead >= 0xE0 && lead < 0xF0 ? 3 : lead >= 0xF0 && lead < 0xF5 ? 4 : 0;
  if (!length) return null;
  const chunk = text.slice(index, index + length * 3);
  if (chunk.length < length * 3) return null;
  for (let byte = 1; byte < length; byte += 1) {
    const pair = chunk.slice(byte * 3, byte * 3 + 3);
    if (!HEX_PAIR.test(pair) || (parseInt(pair.slice(1), 16) & 0xC0) !== 0x80) return null;
  }
  try {
    return { char: decodeURIComponent(chunk), size: chunk.length };
  } catch (_error) {
    return null;
  }
}

// Entidades HTML no texto (o outerHTML escreve &amp;, &lt;, &gt;, &quot;, &nbsp;; a página pode
// ter &#39;, &#NN; e &#xHH;): lidas como o caractere, com o mapa apontando para a entidade.
const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: "\u00A0" };
const ENTITY = /^&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/i;
function entityAt(text, index) {
  if (text[index] !== "&") return null;
  const match = ENTITY.exec(text.slice(index, index + 12));
  if (!match) return null;
  const name = match[1].toLowerCase();
  let char = NAMED_ENTITIES[name];
  if (!char) {
    const code = name.startsWith("#x") ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    if (!(code > 0 && code <= 0x10FFFF) || (code >= 0xD800 && code <= 0xDFFF)) return null;
    char = String.fromCodePoint(code);
  }
  return { char, size: match[0].length };
}

// Três leituras do mesmo texto (6ª auditoria): crua (só caixa, espaços e ignoráveis), com as
// entidades HTML lidas e com entidades e %XX lidos. Decodificar sempre deixava escapar o valor
// idêntico vizinho a "%" ou "&" ("%529..." era lido como "R29..."): agora a procura roda nas três
// e os intervalos se juntam nas posições do texto original.
const READINGS = ["raw", "entities", "all"];

// Caractere decodificado na posição, conforme a leitura.
function decodedAt(text, index, reading = "all") {
  const decoded = reading === "raw" ? null : entityAt(text, index) || (reading === "all" ? percentAt(text, index) : null);
  if (decoded) return decoded;
  const code = text.codePointAt(index);
  return { char: String.fromCodePoint(code), size: code > 0xFFFF ? 2 : 1 };
}

// Dobra de caixa: minúsculas, e "ß"/"ẞ" viram "ss" (casa com "SS" maiúsculo).
function fold(char) {
  const lower = char.toLowerCase();
  return lower === "ß" ? "ss" : lower;
}

// Texto dobrado, com cada sequência de espaços (inclusive ignoráveis no meio) virando um espaço,
// e o mapa de volta para as posições do texto original (a dobra pode mudar o tamanho).
function normalizeWithMap(text, reading = "all") {
  let out = "";
  const starts = [];
  const ends = [];
  let index = 0;
  while (index < text.length) {
    const current = decodedAt(text, index, reading);
    if (IGNORABLE.test(current.char)) {
      index += current.size;
      continue;
    }
    let size = spaceAt(text, index, reading);
    if (size) {
      const start = index;
      const ignorable = (at) => {
        const decoded = decodedAt(text, at, reading);
        return IGNORABLE.test(decoded.char) ? decoded.size : 0;
      };
      while (index < text.length && (size = spaceAt(text, index, reading) || ignorable(index))) index += size;
      out += " ";
      starts.push(start);
      ends.push(index);
      continue;
    }
    const width = current.size;
    const folded = fold(current.char);
    for (let unit = 0; unit < folded.length; unit += 1) {
      starts.push(index);
      ends.push(index + width);
    }
    out += folded;
    index += width;
  }
  return { out, starts, ends };
}

// O valor entra na árvore nas três leituras (cru, com entidades lidas, com %XX lido).
function normalizedSecrets(secret) {
  const text = String(secret == null ? "" : secret);
  return [...new Set(READINGS.map((reading) => normalizeWithMap(text, reading).out.trim()))].filter(Boolean);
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

// Limite de trabalho (caracteres comparados). Texto patológico contra valor quase igual (1 milhão
// de "a" contra 20.000 "a" e um "b") custaria minutos; estourou, o texto sai inteiro como "***"
// (nunca sem limpeza) e o casador fica marcado (exhausted), o que vira o aviso de limpeza
// incompleta.
export const MATCH_WORK_LIMIT = Object.freeze({ perText: 5000000, perCharacter: 50, total: 100000000 });

// Atributos de identificador: só neles um valor de 1 ou 2 caracteres colado a "-", "_", ".",
// ":" ou "/" não conta ("1" não descarta data-testid="item-1"). Valor de 3 caracteres ou de
// campo de senha: sempre palavra inteira, com pontuação como limite.
const IDENTIFIER_ATTRIBUTE = /^(id|name|data-.+)$/i;
const IDENTIFIER_LIMIT = 2;

// options.strict: valores (de campo de senha) que nunca usam a regra de identificador.
export function createSecretMatcher(secrets, limits = MATCH_WORK_LIMIT, { strict = [] } = {}) {
  const root = createNode();
  let count = 0;
  let spent = 0;
  const matcher = { mask, contains, size: 0, exhausted: false };
  const strictSet = new Set((Array.isArray(strict) ? strict : []).flatMap(normalizedSecrets));
  const all = new Set((Array.isArray(secrets) ? secrets : []).flatMap(normalizedSecrets));
  all.forEach((text) => {
    insert(root, text);
    count += 1;
  });
  matcher.size = count;

  const WORD_IN_IDENTIFIER = /[\p{L}\p{N}_\-.:/]/u;
  const isWordAt = (text, index, pattern) => index >= 0 && index < text.length && pattern.test(text[index]);

  // Tamanho do segredo mais longo que começa em `index` (0 se nenhum). Segredos de até 3
  // caracteres só valem entre limites de palavra; num atributo de identificador, valor de 1 ou 2
  // caracteres (que não seja de senha) também não vale colado a "-", "_", ".", ":" ou "/".
  function matchAt(text, index, budget, identifier) {
    let node = root;
    let depth = 0;
    let best = 0;
    for (;;) {
      const edge = node.edges.get(text[index + depth]);
      if (!edge) break;
      budget.used += edge.label.length;
      if (!text.startsWith(edge.label, index + depth)) break;
      depth += edge.label.length;
      node = edge.node;
      if (node.size) {
        const piece = text.slice(index, index + depth);
        const length = [...piece].length;
        const pattern = identifier && length <= IDENTIFIER_LIMIT && !strictSet.has(piece) ? WORD_IN_IDENTIFIER : WORD_CHAR;
        if (length > SHORT_LIMIT || (!isWordAt(text, index - 1, pattern) && !isWordAt(text, index + depth, pattern))) best = depth;
      }
    }
    return best;
  }

  // Intervalos [início, fim) NO TEXTO ORIGINAL de todas as ocorrências, nas três leituras,
  // unidos. O limite de trabalho soma as três. null = estourou.
  function intervals(text, identifier) {
    const budget = { used: 0, max: Math.min(limits.perText + limits.perCharacter * text.length * READINGS.length, limits.total - spent) };
    const found = [];
    for (const reading of READINGS) {
      const { out, starts, ends } = normalizeWithMap(text, reading);
      for (let index = 0; index < out.length; index += 1) {
        const size = matchAt(out, index, budget, identifier);
        if (budget.used > budget.max) {
          spent += budget.used;
          return null;
        }
        if (size) found.push([starts[index], ends[index + size - 1]]);
      }
    }
    spent += budget.used;
    found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const merged = [];
    found.forEach(([from, to]) => {
      const last = merged[merged.length - 1];
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else merged.push([from, to]);
    });
    return merged;
  }

  // Bolinhas de senha (anunciadas pelo leitor) viram "***" sem revelar o tamanho, mas só DEPOIS
  // da procura dos valores: um valor com "•" ou "●" precisa casar com o texto original.
  function maskBullets(text) {
    return text.replace(BULLETS, MASK);
  }

  function mask(value) {
    const text = String(value == null ? "" : value);
    if (!count) return maskBullets(text);
    if (matcher.exhausted) return text ? MASK : text;
    const found = intervals(text, false);
    if (!found) {
      matcher.exhausted = true;
      return MASK;
    }
    let output = "";
    let last = 0;
    found.forEach(([start, end]) => {
      output += `${maskBullets(text.slice(last, start))}${MASK}`;
      last = end;
    });
    return output + maskBullets(text.slice(last));
  }

  // attribute: nome do atributo de onde veio o texto (seletores); id, name e data-* usam a regra
  // de identificador. Estourou o limite: diz que contém (o chamador descarta o candidato, que é
  // o lado seguro).
  function contains(value, { attribute = "" } = {}) {
    if (!count) return false;
    if (matcher.exhausted) return true;
    const found = intervals(String(value == null ? "" : value), IDENTIFIER_ATTRIBUTE.test(String(attribute)));
    if (!found) {
      matcher.exhausted = true;
      return true;
    }
    return found.length > 0;
  }

  return matcher;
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
  const texts = [...selector.matchAll(/\[([^\s=\]*^$|~]+)[*^$|~]?="((?:\\.|[^"\\])*)"/g)].map((match) => ({ attribute: match[1], text: unescape(match[2]) }));
  [...selector.matchAll(/#((?:\\.|[^\s#.[\]>+~:,()"'])+)/gu)].forEach((match) => texts.push({ attribute: "id", text: unescape(match[1]) }));
  return texts;
}

// Rede de segurança: a página já recalcula o seletor que levaria um valor (e, em último caso,
// usa o caminho por tags). Se mesmo assim um seletor com valor chegar aqui, ele sai como nulo:
// nunca mascarado (um seletor com *** acharia outro elemento ou nenhum).
function safeSelector(selector, matcher) {
  if (typeof selector !== "string") return selector;
  return selectorTexts(selector).some(({ attribute, text }) => matcher.contains(text, { attribute })) ? null : selector;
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
  const active = matcher || createSecretMatcher([]);
  const clean = walk(report, [], active);
  // Limite de trabalho estourado: algum texto saiu inteiro como "***" e a pessoa é avisada.
  if (active.exhausted && clean && typeof clean === "object") clean.cleaningIncomplete = true;
  return clean;
}
