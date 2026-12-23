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
const FOLDER_NAME = new RegExp(`^(?:${PEOPLE}|${CREDENTIALS}|${CODES})$`, "i");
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
// Sessão no caminho, como o ASP.NET escreve: (S(...)), (X(1)S(...)), (A(...)F(...)).
const PATH_SESSION = /\((?:[A-Z]\([^()]*\))+\)/i;
const NOT_ALNUM = /[^\p{L}\p{N}]+/u;
// Sufixos sem domínio registrado: neles a primeira parte do host é um nome livre, não um domínio.
const LOCAL_SUFFIX = /(?:^|\.)(?:localhost|local|test|example|invalid|internal|lan)$/i;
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

// Teto do texto de campos usado na limpeza: acima disto a conferência travaria a página.
const MAX_VALUE_TEXT = 1_000_000;
const MAX_CHECKED_LENGTH = 200;

// Diz se um texto repete o valor (ou uma palavra do valor) de algum campo da página, sem
// diferenciar maiúsculas, acento e pontuação. Valores de até 3 caracteres só contam inteiros.
// check.partial avisa que havia texto demais e só o começo entrou.
export function createFieldValueCheck(values) {
  const wholes = new Set();
  const parts = new Set();
  let budget = MAX_VALUE_TEXT;
  let partial = false;
  // Os curtos primeiro: nome, e-mail e documento entram antes de um texto enorme.
  const texts = [...new Set((values || []).filter((value) => value != null).map(String))].sort((a, b) => a.length - b.length);
  texts.forEach((value) => {
    if (value.length > budget) partial = true;
    const text = value.slice(0, budget);
    budget -= text.length;
    const whole = compact(text);
    if (!whole) return;
    wholes.add(whole);
    if (whole.length >= 4) parts.add(whole);
    plain(text).split(NOT_ALNUM).forEach((word) => {
      if (word.length >= 4 && !STOP_WORDS.has(word)) parts.add(word);
      else if (word.length === 3 && /\p{L}/u.test(word) && !STOP_WORDS.has(word)) wholes.add(word);
    });
  });
  // Um texto só para procurar "o valor contém isto"; a busca do navegador é rápida nele.
  const haystack = [...wholes].join("\n");
  const longest = [...parts].reduce((max, part) => Math.max(max, part.length), 0);

  function repeats(text) {
    const target = compact(text).slice(0, MAX_CHECKED_LENGTH);
    if (!target) return false;
    if (wholes.has(target)) return true;
    if (plain(text).split(NOT_ALNUM).some((word) => word.length >= 3 && wholes.has(word))) return true;
    // Os pedaços do texto (poucos) são procurados na lista, e não a lista inteira no texto.
    for (let from = 0; from + 4 <= target.length; from += 1) {
      for (let to = from + 4; to <= target.length && to - from <= longest; to += 1) {
        if (parts.has(target.slice(from, to))) return true;
      }
    }
    return target.length >= 4 && haystack.includes(target);
  }

  const known = new Map();
  const check = (text) => {
    const key = String(text);
    if (!known.has(key)) known.set(key, repeats(key));
    return known.get(key);
  };
  check.partial = partial;
  return check;
}

function commonPairRate(words) {
  const pairs = words.flatMap((word) => Array.from({ length: Math.max(0, word.length - 1) }, (_, index) => word.slice(index, index + 2)));
  return { count: pairs.length, rate: pairs.filter((pair) => COMMON_PAIRS.has(pair)).length / Math.max(1, pairs.length) };
}

// Letras que não formam palavra em português nem em inglês.
function looksScrambled(text) {
  const { count, rate } = commonPairRate(text.toLowerCase().match(/[a-z]{2,}/g) || []);
  return count < 3 || rate < MIN_COMMON_PAIRS;
}

// Maiúsculas e minúsculas trocando sem formar palavras. camelCase tem palavras inteiras.
function alternatesCase(token) {
  const parts = token.match(/[A-Z]?[a-z]+|[A-Z]+/g) || [];
  return parts.length >= 4 && token.length / parts.length < 2.7;
}

const UNIT = /^\d{1,4}(?:k|gb|mb|tb|hz|w|v|l|ml|kg|g|cm|mm|m|p|px)$/i;
// Medida ou versão comum em nome de produto e de arquivo: 16gb, 55, 4k, i5, v2, i18n.
const MEASURE = /^(?:\d{1,4}(?:k|gb|mb|tb|hz|w|v|l|ml|kg|g|cm|mm|m|p|px|x\d{1,4})?|[vihr]\d{1,2}|[a-z]\d{2}[a-z]|e2e|b2b|b2c|w3c)$/i;

// Pedaço gerado por máquina: hash de build, id longo, token.
function looksGenerated(raw) {
  const token = raw.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  // Só dígitos fica para a contagem de reduceSegment, que tira o nome inteiro.
  if (/^\d+$/.test(token)) return false;
  // Outra escrita: não dá para saber se é palavra.
  if (!/^[a-z0-9]+$/i.test(token)) return token.length >= 4;
  const digits = digitCount(token);
  if (!digits) {
    if (token.length >= 8 && alternatesCase(token)) return true;
    return token.length >= 10 && looksScrambled(token);
  }
  if (token.length >= 16 || (token.length >= 8 && digits >= 3)) return true;
  if (/^[0-9a-f]{8,}$/i.test(token)) return true;
  // Dígitos em dois lugares, ou um no meio de letras que mal formam palavra.
  if (token.length >= 8 && /\d[a-z]+\d/i.test(token) && !MEASURE.test(token)) return true;
  if (token.length >= 10 && !isWordy([token]) &&
    (/[a-z]\d+[a-z]/i.test(token) || commonPairRate(token.toLowerCase().split(/\d+/)).rate < 0.75)) return true;
  return token.length >= 8 && ((/[a-z]/.test(token) && /[A-Z]/.test(token) && !/^[A-Za-z]+\d{1,2}$/.test(token)) || looksScrambled(token));
}

const isWord = (token) => /^[A-Za-z][a-z]{3,}$|^[A-Z]{4,}$/.test(token) && commonPairRate([token.toLowerCase()]).rate >= MIN_COMMON_PAIRS;

// Letras da palavra, ou das palavras de um nome em camelCase, que são de verdade.
function wordLength(token) {
  if (isWord(token)) return token.length;
  return (token.match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])/g) || []).filter(isWord).join("").length;
}
const isWordy = (tokens) => tokens.reduce((sum, token) => sum + wordLength(token), 0) * 2 >= tokens.join("").length;

// Letra com dígito, ou maiúscula fora de lugar, que não é medida nem nome.
const isOdd = (token) => !MEASURE.test(token) && !isWordy([token]) &&
  ((/\d/.test(token) && /[a-z]/i.test(token)) || /[a-z][A-Z]|^[A-Z]{2,}[a-z]/.test(token));

// Três ou mais grupos seguidos do mesmo tamanho, com letras e dígitos: A2F-91B-C04.
function sameSizeRun(tokens) {
  for (let from = 0; from < tokens.length; from += 1) {
    let to = from + 1;
    while (to < tokens.length && tokens[to].length === tokens[from].length) to += 1;
    const text = tokens.slice(from, to).join("");
    if (to - from >= 3 && tokens[from].length >= 3 && /\d/.test(text) && /[a-z]/i.test(text)) return [from, to];
  }
  return null;
}

// Grupos curtos que só fazem sentido juntos (LVXV-3OU0-0INQ, a1b!c2d): sorteados quando as
// palavras de verdade não chegam a metade do texto.
function groupsLookGenerated(all) {
  if (all.length < 2 || all.join("").length < 8) return false;
  if (sameSizeRun(all) && !all.every((token) => MEASURE.test(token) || isWord(token))) return true;
  const tokens = all.filter((token) => !MEASURE.test(token));
  const text = tokens.join("");
  if (!text || isWordy(tokens)) return false;
  const odd = tokens.filter(isOdd).length;
  if (odd >= 2 || (odd && tokens.length >= 3)) return true;
  if (digitCount(text) && (all.join("").length >= 12 ||
    (text.length >= 10 && commonPairRate(tokens.map((token) => token.toLowerCase())).rate < MIN_COMMON_PAIRS))) return true;
  const { count, rate } = commonPairRate(tokens.flatMap((token) => token.toLowerCase().split(/\d+/)));
  const digits = digitCount(all.join(""));
  if (odd || digits >= 3) return digits >= 2 && (count < 3 || rate < MIN_COMMON_PAIRS);
  // Só letras: nomes com siglas ("css-masks") também têm poucos pares comuns, a régua é maior.
  return text.length >= 12 && count >= 4 && rate < 0.45;
}

// "!", "(", "~" e outros sinais são raros em endereço de página: só ficam entre palavras.
const RARE_PUNCTUATION = /[~+$!,()'* ]/;
function rarePunctuationInCode(text) {
  const tokens = text.split(NOT_ALNUM).filter(Boolean);
  return RARE_PUNCTUATION.test(text) && tokens.join("").length >= 8 &&
    !tokens.every((token) => MEASURE.test(token) || wordLength(token) === token.length || /^[a-z]{1,3}$/.test(token));
}

// Código dividido em segmentos do caminho (/LVXV/3OU0/0INQ/): conferido como um grupo só.
function groupedSegments(segments) {
  const hidden = new Set();
  let run = [];
  const close = () => {
    run.forEach(({ text }, at) => {
      const twin = [run[at - 1], run[at + 1]].some((other) => other && other.text.length === text.length && looksGenerated(other.text));
      if (twin && text.length >= 6 && !isWordy([text])) hidden.add(run[at].index);
    });
    const same = sameSizeRun(run.map(({ text }) => text));
    if (same) run.slice(...same).forEach(({ index }) => hidden.add(index));
    const wordy = ({ text }) => text.length < 3 || isWordy(text.split(NOT_ALNUM).filter(Boolean));
    while (run.length && wordy(run[0])) run.shift();
    while (run.length && wordy(run.at(-1))) run.pop();
    const long = run.length === 2 && run.every(({ text }) => text.length >= 6);
    if ((run.length >= 3 || long) && groupsLookGenerated(run.flatMap(({ text }) => text.split(NOT_ALNUM)).filter(Boolean))) run.forEach(({ index }) => hidden.add(index));
    run = [];
  };
  segments.forEach((text, index) => {
    if (text && text.length <= 16 && digitCount(text) < 6 && !FILE_EXTENSION.test(text) && !ROUTE_WORDS.has(text.toLowerCase())) run.push({ text, index });
    else close();
  });
  close();
  return hidden;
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

function joinOddPieces(name) {
  const pieces = name.split(/([-_]+)/);
  const strange = (piece) => piece && !MEASURE.test(piece) && !isWord(piece) && /^[a-z0-9]+$/i.test(piece) && (/[A-Z0-9]/.test(piece) || piece.length <= 2);
  const masked = (piece) => /(?:^|\.)\*(?:$|\.)/.test(piece || "");
  for (let pass = 0; pass < 2; pass += 1) {
    const order = pass ? [...pieces.keys()].reverse() : [...pieces.keys()];
    order.filter((index) => index % 2 === 0).forEach((index) => {
      if (!masked(pieces[index - 2]) && !masked(pieces[index + 2])) return;
      // "arquivo.AbI" colado a "_*": só a parte depois do ponto é do código.
      const dot = pieces[index].lastIndexOf(".") + 1;
      if (strange(pieces[index].slice(dot))) pieces[index] = `${pieces[index].slice(0, dot)}*`;
    });
  }
  return pieces.join("");
}

function maskGeneratedTokens(text) {
  let name = text.replace(UUID, "*").split(/([^\p{L}\p{N}]+)/u).map((token, index) => (index % 2 === 0 && token && looksGenerated(token) ? "*" : token)).join("");
  // base64url tem "-" e "_" dentro: o pedaço estranho colado ao trocado é do mesmo código.
  name = joinOddPieces(name);
  const rest = name.split(NOT_ALNUM).filter(Boolean);
  // Só sobrou pontuação e pedaços sem palavra ao lado do que foi trocado: era tudo um código.
  if (groupsLookGenerated(rest) || (name !== text && !rest.some(isWord))) return "*";
  return name;
}

function looksLikeData(text) {
  if (!SAFE_SEGMENT.test(text) || text.length > MAX_SEGMENT_LENGTH || PATH_SESSION.test(text) || JWT.test(text) || KNOWN_TOKEN.test(text)) return true;
  // Algarismo de outra escrita, número sozinho e JWT cortado.
  return /[^\P{N}0-9]/u.test(text) || /^\d+$/.test(text) || /^eyJ[\w-]{8,}/.test(text);
}

// Código colado ao nome (placa, reserva, número de pedido). Em arquivo a régua é outra: nome de
// chunk e de foto tem números e precisa continuar reconhecível.
function hasCode(stem, isFile) {
  if (PLATE.test(stem) || digitCount(stem.split(NOT_ALNUM).filter((token) => !UNIT.test(token)).join("")) >= 6) return true;
  if (isFile) return false;
  return /\d{5}/.test(stem) || stem.split(NOT_ALNUM).some((token) =>
    (/^\d{4}$/.test(token) && !/^(?:19|20)/.test(token)) || /^(?=.*\d)(?=.*[A-Z])[A-Z\d]{5,}$/.test(token));
}

function reduceSegment(text, afterFolder, isFieldValue) {
  if (text === null) return MASKED_SEGMENT;
  const extension = (FILE_EXTENSION.exec(text) || [""])[0];
  const stem = extension ? text.slice(0, -extension.length) : text;
  const masked = MASKED_SEGMENT + extension.toLowerCase();
  if (looksLikeData(stem) || rarePunctuationInCode(stem) || isFieldValue(stem) || (extension && isFieldValue(text))) return masked;
  if (afterFolder && !CODE_FILE.test(text)) return masked;
  const name = maskGeneratedTokens(stem);
  if (hasCode(extension ? name : stem, Boolean(extension)) || name === "*" || (!extension && name !== stem)) return masked;
  return encodeURI(name).replace(/#/g, "%23") + extension;
}

function reducePath(pathname, isFieldValue) {
  // "" fora de pasta sensível, "next" logo depois dela e "inside" daí em diante.
  let folder = "";
  const segments = pathname.split("/").map((raw) => {
    const [segment, ...params] = raw.split(";");
    // ";nome=valor" é parâmetro e sai; ";" no meio de um código denuncia o código inteiro.
    if (params.some((param) => param && !/^[\w.-]+=/.test(param))) return null;
    return segment ? decodeSegment(segment) : "";
  });
  const grouped = groupedSegments(segments);
  return segments.map((text, index) => {
    // Segmento vazio ("//") não muda a pasta de que o próximo faz parte.
    if (text === "") return "";
    const word = plain(String(text || "").replace(/([a-z])([A-Z])/g, "$1-$2"));
    const hidden = grouped.has(index) || folder === "next" || (folder === "inside" && !ROUTE_WORDS.has(word) && !FOLDER_NAME.test(word));
    if (folder !== "next" && FOLDER.test(word)) folder = "next";
    else if (folder) folder = "inside";
    return reduceSegment(text, hidden, isFieldValue);
  }).join("/");
}

function reduceHost(url, isFieldValue) {
  const { hostname, port } = url;
  if (/^[\d.]+$/.test(hostname) || hostname.startsWith("[")) return url.host;
  const labels = hostname.split(".");
  // O domínio (as duas últimas partes) identifica o site testado; só os subdomínios são
  // conferidos. Em nomes locais, sem domínio registrado, tudo antes do sufixo é conferido.
  const kept = LOCAL_SUFFIX.test(hostname) ? 1 : labels.length === 1 ? 0 : 2;
  const reduced = labels.map((label, index) => {
    if (index >= labels.length - kept) return label;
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
