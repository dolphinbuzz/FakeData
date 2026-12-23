// Limpeza da aba Performance (ADR 022): o que sai da página é endereço reduzido e seletor
// seguro, nunca o original. Roda na página, em performance-page-audit.js, antes de o
// resultado chegar à extensão.
//
// - reduceUrl: sem query, fragmento, usuário e senha; data: e blob: ficam só com o tipo;
//   segmentos que parecem dado (e-mail, documento, UUID, id longo, token, o que vem depois de
//   uma pasta de pessoas ou de credencial) e os iguais ao valor de um campo saem.
// - isPlainIdentifier: só um id ou data-testid com cara de nome escrito pela equipe entra num
//   seletor. Na dúvida, quem chama usa o caminho por tags.
//
// Limite conhecido, declarado na política: o nome de uma pessoa escrito no endereço fora de
// uma pasta conhecida, e que não esteja em nenhum campo, não tem como ser reconhecido.

export const MASKED_SEGMENT = ":id";

const MAX_SEGMENT_LENGTH = 80;
const MAX_URL_LENGTH = 300;
const MAX_IDENTIFIER_LENGTH = 40;
const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;
const FILE_EXTENSION = /\.(?:avif|bmp|css|gif|html?|ico|jpe?g|js|json|m?js|mp[34]|otf|pdf|png|svg|ttf|wasm|webm|webp|woff2?|xml|php|aspx?|jsp)$/i;
const CODE_EXTENSION = /\.(?:css|m?js|woff2?|ttf|otf|wasm)$/i;
const SAFE_SEGMENT = /^[\p{L}\p{N}._~+\-$!,()'* ]*$/u;
const PEOPLE = "users?|usuarios?|clientes?|customers?|pacientes?|patients?|alunos?|students?|pessoas?|people|persons?|perfil|perfis|profiles?|contas?|accounts?|members?|membros?|colaborador(?:es)?|funcionarios?|contatos?|contacts?|titular(?:es)?|assinantes?";
const CREDENTIALS = "tokens?|auth|sessions?|sessao|senha|password|reset|recuperar|convites?|invites?|magic|otp|keys?|chaves?|secrets?|jwt|sso";
const SENSITIVE_PARENT = new RegExp(`(?:^|[-_.])(?:${PEOPLE}|${CREDENTIALS})(?:$|[-_.])`, "i");
const PEOPLE_PREFIX = new RegExp(`(?:^|[-_])(?:${PEOPLE}|${CREDENTIALS})[-_]`, "i");
const STOP_WORDS = new Set(["dos", "das", "del", "com", "por", "para", "the", "and", "www"]);

function plain(text) {
  return String(text).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function compact(text) {
  return plain(text).replace(/[^\p{L}\p{N}]+/gu, "");
}

const digitCount = (text) => (text.match(/\d/g) || []).length;

// Diz se um texto repete o valor (ou uma palavra do valor) de algum campo da página, sem
// diferenciar maiúsculas, acento e pontuação. Valores de até 3 caracteres só contam inteiros.
export function createFieldValueCheck(values) {
  const wholes = new Set();
  const parts = new Set();
  (values || []).forEach((value) => {
    if (value == null) return;
    const whole = compact(value);
    if (!whole) return;
    wholes.add(whole);
    if (whole.length >= 4) parts.add(whole);
    plain(value).split(/[^\p{L}\p{N}]+/u).forEach((word) => {
      if (word.length >= 4 && !STOP_WORDS.has(word)) parts.add(word);
      else if (word.length === 3 && /\p{L}/u.test(word) && !STOP_WORDS.has(word)) wholes.add(word);
    });
  });
  return (text) => {
    const target = compact(text);
    if (!target) return false;
    if (wholes.has(target)) return true;
    if (plain(text).split(/[^\p{L}\p{N}]+/u).some((word) => word.length >= 3 && wholes.has(word))) return true;
    for (const part of parts) {
      if (target.includes(part) || (target.length >= 4 && part.includes(target))) return true;
    }
    return false;
  };
}

// Pedaço gerado por máquina: hash de build, id longo, token.
function looksGenerated(token) {
  // Só dígitos fica para a contagem de reduceSegment, que tira o nome inteiro.
  if (!/^[a-z0-9]+$/i.test(token) || /^\d+$/.test(token)) return false;
  if (token.length >= 8 && digitCount(token) >= 3) return true;
  if (/^[0-9a-f]{8,}$/i.test(token) && /\d/.test(token)) return true;
  if (token.length >= 24) return true;
  if (token.length >= 16 && /\d/.test(token)) return true;
  return token.length >= 8 && /\d/.test(token) && /[a-z]/.test(token) && /[A-Z]/.test(token);
}

function decodeSegment(segment) {
  let text = segment;
  for (let round = 0; round < 3 && /%/.test(text); round += 1) {
    try {
      text = decodeURIComponent(text);
    } catch {
      return null;
    }
  }
  return /%/.test(text) ? null : text;
}

function maskGeneratedTokens(text) {
  return text.replace(UUID, "*").split(/([._~+\- ])/).map((token) => (looksGenerated(token) ? "*" : token)).join("");
}

function looksLikeData(text) {
  if (!SAFE_SEGMENT.test(text) || text.length > MAX_SEGMENT_LENGTH) return true;
  return /^\d+$/.test(text) || /^eyJ[\w-]{8,}/.test(text);
}

function reduceSegment(raw, parent, isFieldValue) {
  const segment = raw.split(";")[0];
  if (!segment) return "";
  const text = decodeSegment(segment);
  if (text === null) return MASKED_SEGMENT;
  const extension = (FILE_EXTENSION.exec(text) || [""])[0];
  const stem = extension ? text.slice(0, -extension.length) : text;
  const masked = MASKED_SEGMENT + extension.toLowerCase();
  if (looksLikeData(stem) || isFieldValue(stem) || (extension && isFieldValue(text))) return masked;
  if (SENSITIVE_PARENT.test(parent) && !CODE_EXTENSION.test(extension)) return masked;
  const name = maskGeneratedTokens(stem);
  // Documento, telefone ou data colados no nome: o nome inteiro sai.
  if (name === "*" || digitCount(name) >= 6) return masked;
  return encodeURI(name).replace(/#/g, "%23") + extension;
}

function reduceHost(url, isFieldValue) {
  const { hostname, port } = url;
  if (/^[\d.]+$/.test(hostname) || hostname.startsWith("[")) return url.host;
  const labels = hostname.split(".");
  // O domínio (as duas últimas partes) identifica o site testado; só os subdomínios são conferidos.
  const reduced = labels.map((label, index) => {
    if (index >= labels.length - 2) return label;
    const generated = maskGeneratedTokens(label) !== label || digitCount(label) >= 6;
    return generated || isFieldValue(label) ? "*" : label;
  });
  return reduced.join(".") + (port ? `:${port}` : "");
}

export function reduceUrl(raw, isFieldValue = () => false) {
  let url;
  try {
    url = new URL(String(raw));
  } catch {
    return "";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return url.protocol;
  let parent = "";
  const path = url.pathname.split("/").map((segment) => {
    const reduced = reduceSegment(segment, parent, isFieldValue);
    parent = plain(decodeSegment(segment) || "");
    return reduced;
  }).join("/");
  const reduced = `${url.protocol}//${reduceHost(url, isFieldValue)}${path}`;
  return reduced.length > MAX_URL_LENGTH ? `${reduced.slice(0, MAX_URL_LENGTH)}…` : reduced;
}

export function isPlainIdentifier(value) {
  const text = String(value == null ? "" : value);
  return text.length <= MAX_IDENTIFIER_LENGTH && /^[A-Za-z][A-Za-z0-9_-]*$/.test(text) && digitCount(text) <= 2 &&
    !PEOPLE_PREFIX.test(`${text}-`) && !text.split(/[-_]/).some(looksGenerated);
}

// Nome curto de um endereço já reduzido, para títulos e listas.
export function resourceLabel(reducedUrl) {
  if (!reducedUrl) return "arquivo sem endereço";
  if (!/^https?:/.test(reducedUrl)) return "arquivo embutido na página";
  const name = reducedUrl.slice(reducedUrl.lastIndexOf("/") + 1);
  return name && !name.startsWith(MASKED_SEGMENT) && name !== "*" ? name : reducedUrl.replace(/^https?:\/\//, "");
}
