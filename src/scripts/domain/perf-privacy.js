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
// Limites, declarados na política: o nome de uma pessoa escrito no endereço fora de uma pasta
// conhecida, e que não esteja em nenhum campo, não tem como ser reconhecido; um código curto ou
// só com letras (token, convite, reserva, placa, pedido) pode parecer palavra e continuar.
import { JWT, KNOWN_TOKEN } from "./endpoint-capture.js";

export const MASKED_SEGMENT = ":id";

const MAX_SEGMENT_LENGTH = 80;
const MAX_URL_LENGTH = 300;
const MAX_IDENTIFIER_LENGTH = 40;
const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;
const FILE_EXTENSION = /\.(?:avif|bmp|css|gif|html?|ico|jpe?g|js|json|m?js|mp[34]|otf|pdf|png|svg|ttf|wasm|webm|webp|woff2?|xml|php|aspx?|jsp)$/i;
const SAFE_SEGMENT = /^[\p{L}\p{N}._~+\-$!,()'* ]*$/u;
const PEOPLE = "users?|usuarios?|clientes?|customers?|pacientes?|patients?|alunos?|students?|pessoas?|people|persons?|perfil|perfis|profiles?|contas?|accounts?|members?|membros?|colaborador(?:es)?|funcionarios?|contatos?|contacts?|titular(?:es)?|assinantes?";
const CREDENTIALS = "tokens?|auth|sessions?|sessao|senha|password|reset|recuperar|convites?|invites?|magic|otp|keys?|chaves?|secrets?|jwt|sso";
// Pastas em que o segmento seguinte é sempre trocado: pessoas, credenciais e códigos.
const CODES = "verificar|verificacao|verify|verification|ativar|ativacao|activate|activation|confirmar|confirmacao|confirm|confirmation|compartilhar|compartilhados?|shared?|reuniao|reunioes|meet|meetings?|salas?|rooms?|join|reservas?|reservations?|bookings?|pedidos?|orders?|compras?|purchases?|faturas?|invoices?|boletos?|cupom|cupons|coupons?|vouchers?|ingressos?|tickets?|rastreio|rastrear|rastreamento|track|tracking|veiculos?|vehicles?|placas?|recover|recovery|redefinir|unsubscribe|descadastrar|invitations?|codigos?|codes?";
const FOLDER = new RegExp(`(?:^|[-_.])(?:${PEOPLE}|${CREDENTIALS}|${CODES})(?:$|[-_.])`, "i");
// Depois de uma pasta dessas, só estas palavras de rota continuam legíveis.
const ROUTE_WORDS = new Set(`api novo nova new edit editar delete excluir lista list busca search detalhe detalhes details resumo
  imagem imagens image images img foto fotos photos avatar avatars documentos documents arquivos files anexos enderecos endereco
  addresses pagamento pagamentos payment payments itens items historico history configuracoes settings status js css assets static
  public fonts chunks dist build pages components`.split(/\s+/));
const CODE_FILE = /^(?:app|main|index|bundle|vendors?|runtime|polyfills?|styles?|common|chunk|scripts?)\.(?:min\.)?(?:css|m?js)$/i;
// Placa: ABC1D23, ABC-1234, abc1234. Mês ou sigla com ano ("mai-2024") e foto de câmera
// ("IMG_1234") não contam.
const PLATE = /(?:^|[^A-Za-z0-9])(?![a-z]{3}[-_ ]?(?:19|20)\d\d(?![A-Za-z0-9])|(?:IMG|DSC|PXL)_)[A-Za-z]{3}[-_ ]?\d[A-Za-z0-9]\d{2}(?![A-Za-z0-9])/;
// Pares de letras comuns em português e inglês: palavras têm muitos, texto sorteado tem poucos.
const COMMON_PAIRS = new Set(`ab ac ad ag ai al am an ap ar as at au av ba be bi bl bo br ca ce ch ci ck cl co cr ct da de di do dr ea ec ed ee
  ef eg ei el em en ep er es et ev ex fa fe ff fi fl fo fr ga ge gh gi gl go gr gu ha he hi ho ht ia ib ic id ie if ig il im in io ip ir is it iv
  ja je jo ju ke la ld le li ll lo ls lt lu ly ma me mi mo mp mu na nc nd ne ng ni no ns nt nu oa ob oc od of og ol om on oo op or os ot ou ov ow
  pa pe pi pl po pp pr pt qu ra rc rd re ri rk rm rn ro rr rs rt ru sa sc se sh si so sp ss st su ta te th ti tl to tr ts tt tu ty ua ub uc ud ue
  ui ul um un up ur us ut va ve vi vo wa we wi wo ye za ze`.split(/\s+/));
const MIN_COMMON_PAIRS = 0.6;
const PEOPLE_PREFIX = new RegExp(`(?:^|[-_])(?:${PEOPLE}|${CREDENTIALS})[-_]`, "i");
const STOP_WORDS = new Set(["dos", "das", "del", "com", "por", "para", "the", "and", "www"]);

function plain(text) {
  return String(text).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function compact(text) {
  return plain(text).replace(/[^\p{L}\p{N}]+/gu, "");
}

const digitCount = (text) => (text.match(/\p{Nd}/gu) || []).length;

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

// Letras que não formam palavra em português nem em inglês.
function looksScrambled(text) {
  const words = text.toLowerCase().match(/[a-z]{2,}/g) || [];
  const pairs = words.flatMap((word) => Array.from({ length: word.length - 1 }, (_, index) => word.slice(index, index + 2)));
  return pairs.length < 3 || pairs.filter((pair) => COMMON_PAIRS.has(pair)).length / pairs.length < MIN_COMMON_PAIRS;
}

// Maiúsculas e minúsculas trocando sem formar palavras. camelCase tem palavras inteiras.
function alternatesCase(token) {
  const parts = token.match(/[A-Z]?[a-z]+|[A-Z]+/g) || [];
  return parts.length >= 4 && token.length / parts.length < 2.7;
}

// Pedaço gerado por máquina: hash de build, id longo, token.
function looksGenerated(token) {
  // Só dígitos fica para a contagem de reduceSegment, que tira o nome inteiro.
  if (!/^[a-z0-9]+$/i.test(token) || /^\d+$/.test(token)) return false;
  const digits = digitCount(token);
  if (!digits) {
    if (token.length >= 8 && alternatesCase(token)) return true;
    return token.length >= 10 && looksScrambled(token);
  }
  if (token.length >= 16 || (token.length >= 8 && digits >= 3)) return true;
  if (/^[0-9a-f]{8,}$/i.test(token)) return true;
  return token.length >= 8 && ((/[a-z]/.test(token) && /[A-Z]/.test(token) && !/^[A-Za-z]+\d{1,2}$/.test(token)) || looksScrambled(token));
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
  if (/%/.test(text)) return null;
  // Largura total e outras formas de compatibilidade viram letras e dígitos comuns.
  const normal = text.normalize("NFKC");
  return /%/.test(normal) ? null : normal;
}

function maskGeneratedTokens(text) {
  return text.replace(UUID, "*").split(/([._~+\- ])/).map((token) => (looksGenerated(token) ? "*" : token)).join("");
}

function looksLikeData(text) {
  if (!SAFE_SEGMENT.test(text) || text.length > MAX_SEGMENT_LENGTH || JWT.test(text) || KNOWN_TOKEN.test(text)) return true;
  // Algarismo de outra escrita, número sozinho e JWT cortado.
  return /[^\P{N}0-9]/u.test(text) || /^\d+$/.test(text) || /^eyJ[\w-]{8,}/.test(text);
}

// Código colado ao nome (placa, reserva, número de pedido). Em arquivo a régua é outra: nome de
// chunk e de foto tem números e precisa continuar reconhecível.
function hasCode(stem, isFile) {
  if (PLATE.test(stem) || digitCount(stem) >= 6) return true;
  if (isFile) return false;
  return /\d{5}/.test(stem) || stem.split(/[._~+\- ]/).some((token) =>
    (/^\d{4}$/.test(token) && !/^(?:19|20)/.test(token)) || /^(?=.*\d)(?=.*[A-Z])[A-Z\d]{5,}$/.test(token));
}

function reduceSegment(text, afterFolder, isFieldValue) {
  if (text === null) return MASKED_SEGMENT;
  const extension = (FILE_EXTENSION.exec(text) || [""])[0];
  const stem = extension ? text.slice(0, -extension.length) : text;
  const masked = MASKED_SEGMENT + extension.toLowerCase();
  if (looksLikeData(stem) || isFieldValue(stem) || (extension && isFieldValue(text))) return masked;
  if (afterFolder && !CODE_FILE.test(text)) return masked;
  const name = maskGeneratedTokens(stem);
  if (hasCode(extension ? name : stem, Boolean(extension)) || name === "*" || (!extension && name !== stem)) return masked;
  return encodeURI(name).replace(/#/g, "%23") + extension;
}

function reducePath(pathname, isFieldValue) {
  // "" fora de pasta sensível, "next" logo depois dela e "inside" daí em diante.
  let folder = "";
  return pathname.split("/").map((raw) => {
    const segment = raw.split(";")[0];
    // Segmento vazio ("//") não muda a pasta de que o próximo faz parte.
    if (!segment) return "";
    const text = decodeSegment(segment);
    const word = plain(String(text || "").replace(/([a-z])([A-Z])/g, "$1-$2"));
    const hidden = folder === "next" || (folder === "inside" && !ROUTE_WORDS.has(word) && !FOLDER.test(word));
    if (folder !== "next" && FOLDER.test(word)) folder = "next";
    else if (folder) folder = "inside";
    return reduceSegment(text, hidden, isFieldValue);
  }).join("/");
}

function reduceHost(url, isFieldValue) {
  const { hostname, port } = url;
  if (/^[\d.]+$/.test(hostname) || hostname.startsWith("[")) return url.host;
  const labels = hostname.split(".");
  // O domínio (as duas últimas partes) identifica o site testado; só os subdomínios são conferidos.
  const reduced = labels.map((label, index) => {
    if (index >= labels.length - 2) return label;
    const generated = maskGeneratedTokens(label) !== label || digitCount(label) >= 6 || PLATE.test(label);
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
  const reduced = `${url.protocol}//${reduceHost(url, isFieldValue)}${reducePath(url.pathname, isFieldValue)}`;
  return reduced.length > MAX_URL_LENGTH ? `${reduced.slice(0, MAX_URL_LENGTH)}…` : reduced;
}

export function isPlainIdentifier(value) {
  const text = String(value == null ? "" : value);
  return text.length <= MAX_IDENTIFIER_LENGTH && /^[A-Za-z][A-Za-z0-9_-]*$/.test(text) && digitCount(text) <= 2 &&
    !PEOPLE_PREFIX.test(`${text}-`) && !hasCode(text, false) && !text.split(/[-_]/).some(looksGenerated);
}

// Nome curto de um endereço já reduzido, para títulos e listas.
export function resourceLabel(reducedUrl) {
  if (!reducedUrl) return "arquivo sem endereço";
  if (!/^https?:/.test(reducedUrl)) return "arquivo embutido na página";
  const name = reducedUrl.slice(reducedUrl.lastIndexOf("/") + 1);
  return name && !name.startsWith(MASKED_SEGMENT) && name !== "*" ? name : reducedUrl.replace(/^https?:\/\//, "");
}
