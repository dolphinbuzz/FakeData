// Tira credencial colada em texto livre (nome e descrição do endpoint). Na dúvida, tira: depois
// de um nome que guarda credencial ("senha:", "X-API-Key:", "?token="), só ficam variáveis
// ({{senha}}) e palavras que descrevem o campo ("obrigatória", "string"). O reconhecimento não
// é completo; a tela e a política de privacidade avisam. Lógica pura.
import { isSensitiveField, isSensitiveHeader, JWT, KNOWN_TOKEN } from "./endpoint-capture.js";

export const REMOVED_CREDENTIAL = "[credencial removida]";
// O texto chega limitado pela tela; o teto protege do que vier do storage.
const TEXT_LIMIT = 10000;

const QUOTED = "\"(?:[^\"\\\\\\n]|\\\\.)*\"|'[^'\\n]*'|`[^`\\n]*`|“[^”\\n]*”|‘[^’\\n]*’";
// Variável inteira, mesmo com espaços: {{ senha }}. Colada a outro texto não conta.
const VARIABLE = "\\{\\{[^{}\\n]*\\}\\}(?=[\\s.,;:!?)\\]}\"'`*&#|]|$)";
const SCHEMES = /^(?:bearer|basic|token|digest|api-?key|negotiate|ntlm|hmac|hawk)$/i;
// Nome, fecho de aspas ou de Markdown, parênteses opcionais e separador: `"senha" :`, `**token:** `.
const PAIR = /([\p{L}\p{N}_.%[\]-]{1,80})["'`*”’]{0,3}(?:[^\S\n]\([^()\n]{0,40}\))?[^\S\n]{0,5}(=>|:=|[:=])[*]{0,2}[^\S\n]{0,5}/gu;
const VALUE = new RegExp(`${VARIABLE}|${QUOTED}|[^\\s]+`, "y");
const QUERY_VALUE = new RegExp(`${VARIABLE}|${QUOTED}|[^\\s&#]+`, "y");
const SCHEME_USE = new RegExp(`\\b(Bearer|Basic|Token|Digest|Api-?Key)([^\\S\\n]+)(${VARIABLE}|${QUOTED}|[^\\s]+)`, "gi");
const URL_USER = /\b([a-z][a-z0-9+.-]{0,20}:\/\/)[^\s/?#]+@/gi;
const CURL_USER = new RegExp(`(^|\\s)(-u|--user)([^\\S\\n]+|=)(${QUOTED}|[^\\s:]+:[^\\s]+)`, "g");
const PRIVATE_KEY = /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/g;
const PLACEHOLDER = /^(?:\{\{[^{}\n]*\}\}|\{[A-Za-z_]+\}|<[A-Za-z_ -]+>|\$\{?[A-Za-z_]+\}?|\*+|\.{3}|…|\[credencial.*)$/;

// Palavras que descrevem o campo em vez de ser o valor dele, sem acento.
const DESCRIPTIVE = new Set(`string text texto number numero integer inteiro boolean booleano object objeto array lista uuid jwt oauth
oauth2 oauth2.0 hash null nulo vazio vazia required optional obrigatorio obrigatoria opcional sim nao yes no true false minimo maximo
min max ate de do da dos das o a os as um uma no na em para por com sem que se ou e e' quando ver veja deve deveria precisa pode
igual mesmo mesma valor campo nome tipo formato codigo chave senha token bearer basic credencial credential authentication autenticacao
authorization autorizacao retorna devolve recebe envia usa use vem fica contem expira gerado gerada enviado enviada recebido recebida
obtido obtida criado criada criptografado criptografada valido valida invalido invalida temporario temporaria atual nova novo antiga
antigo the from`.split(/\s+/));

function unquote(value) {
  return /^["'`“‘]/.test(value) && value.length > 1 ? value.slice(1, -1) : value;
}

// "obrigatória," → descreve; "string|null" → descreve; "flamengo" → não.
function isDescription(value) {
  const plain = unquote(value).trim();
  if (!plain || PLACEHOLDER.test(plain)) return true;
  const words = plain.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/^[([]+|[.,;:!?)\]}"'`*]+$/g, "").split(/[|/]/);
  return words.every((word) => DESCRIPTIVE.has(word) || word === "" || /^[-–—]+$/.test(word));
}

// Mistura que uma palavra comum não tem: letra com dígito, maiúscula no meio, ou muito longa.
function looksRandom(value) {
  return value.length >= 8 && ((/\d/.test(value) && /[a-z]/i.test(value)) || /[a-z][A-Z]/.test(value) || /^[\w.~+/=-]{16,}$/.test(value));
}

// "senha" (certo), "key" (fraco: só com valor que pareça credencial) ou "" (outro nome).
function sensitivity(rawName, before) {
  let name = rawName;
  try {
    name = decodeURIComponent(rawName);
  } catch (_error) {
    // Fica o texto como está.
  }
  const last = name.split(/[.[\]]+/).filter(Boolean).pop() || "";
  if (/^(?:proxy-)?authorization$/i.test(last)) return "authorization";
  if (/^(?:set-)?cookie$/i.test(last)) return "cookie";
  if (/^(?:key|chave|api)$/i.test(last) && /(?:api|access|secret|chave)[ _-](?:d[ae][ _-])?$/i.test(before)) return "strong";
  if (/^(?:key|auth|session|sid)$/i.test(last)) return "weak";
  return isSensitiveField(last) || (last.includes("-") && isSensitiveHeader(last)) ? "strong" : "";
}

// Fim do valor sem a pontuação que pertence à frase em volta.
function trimEnd(value) {
  return /^(?:["'`“‘]|\{\{[^{}]*\}\}$)/.test(value) ? value : value.replace(/[.,;:!?)\]}"'`*]+$/, "") || value;
}

function read(pattern, text, index) {
  pattern.lastIndex = index;
  const match = pattern.exec(text);
  return match ? match[0] : "";
}

function restOfLine(text, index) {
  const line = text.slice(index).split("\n", 1)[0];
  // Dentro de aspas (-H 'Cookie: a=b') o valor acaba na aspa que fecha.
  const quote = line.match(/^[^"'`]*(?=["'`](?:\s|$))/);
  return quote ? quote[0] : line;
}

// Trecho a tirar depois do separador, ou "" para manter.
function credentialAt(text, index, kind, separator) {
  const value = trimEnd(read(separator === "=" ? QUERY_VALUE : VALUE, text, index));
  if (!value) return "";
  // "Authorization": "Bearer x": o valor inteiro está entre aspas.
  if (unquote(value) !== value) return isDescription(unquote(value).replace(/^[\w-]+\s+(?=\{\{)/, "")) ? "" : value;
  if (kind === "authorization") {
    if (!SCHEMES.test(value)) return isDescription(value) ? "" : restOfLine(text, index);
    const start = index + value.length + (text.slice(index + value.length).match(/^[^\S\n]*/)[0].length);
    const credential = trimEnd(read(VALUE, text, start));
    if (isDescription(credential)) return "";
    // Digest e HMAC levam vários pares; os outros, um valor só.
    return /^(?:bearer|basic|token|api-?key)$/i.test(value) && !/^\w+=["']/.test(credential) ? text.slice(index, start + credential.length) : restOfLine(text, index);
  }
  if (isDescription(value)) return "";
  if (kind === "cookie" && /^[^\s=]+=/.test(value)) return restOfLine(text, index);
  if (kind === "weak" && separator === ":" && !looksRandom(unquote(value))) return "";
  // "token: senha: x": quem decide é o par de dentro.
  const inner = value.match(/^([\w-]+)[:=](?!=|$)/) || (text[index + value.length] === ":" ? [null, value] : null);
  return inner && sensitivity(inner[1], "") ? "" : value;
}

function maskPairs(text) {
  let result = "";
  let position = 0;
  PAIR.lastIndex = 0;
  for (let match = PAIR.exec(text); match; match = PAIR.exec(text)) {
    const kind = sensitivity(match[1], text.slice(Math.max(0, match.index - 20), match.index));
    const start = PAIR.lastIndex;
    const credential = kind ? credentialAt(text, start, kind, match[2]) : "";
    if (credential) {
      result += text.slice(position, start) + REMOVED_CREDENTIAL;
      position = start + credential.length;
      PAIR.lastIndex = position;
    }
  }
  return result + text.slice(position);
}

function maskSchemes(text) {
  return text.replace(SCHEME_USE, (match, scheme, space, raw) => {
    const value = trimEnd(raw);
    const plain = unquote(value);
    if (isDescription(value)) return match;
    const quoted = plain !== value && !/\s/.test(plain);
    const certain = /^bearer$/i.test(scheme) && (quoted || plain.length >= 8);
    return certain || looksRandom(plain) ? `${scheme}${space}${REMOVED_CREDENTIAL}${raw.slice(value.length)}` : match;
  });
}

/** Texto sem o que parece credencial. Aplicar de novo não muda o resultado. */
export function removeCredentials(input) {
  const text = String(input).slice(0, TEXT_LIMIT)
    .replace(PRIVATE_KEY, REMOVED_CREDENTIAL)
    .replace(URL_USER, (match, scheme) => (/\/\/(?:\[credencial|\{\{)/.test(match) ? match : `${scheme}${REMOVED_CREDENTIAL}@`))
    .replace(CURL_USER, (match, before, flag, space, value) => (isDescription(value) ? match : `${before}${flag}${space}${REMOVED_CREDENTIAL}`));
  return maskSchemes(maskPairs(text))
    .replace(new RegExp(JWT.source, "g"), REMOVED_CREDENTIAL)
    .replace(new RegExp(KNOWN_TOKEN.source, "g"), REMOVED_CREDENTIAL);
}
