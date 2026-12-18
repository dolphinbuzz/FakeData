// Dados digitais e de rede: UUID, IP, MAC, coordenadas, senhas e tokens.
import { PIX_CHAVE_ALEATORIA_ALPHABET, USER_AGENTS } from "../data/person-data.js";
import { generateMaskedValue } from "../domain/mask.js";
import { isSeeded, random } from "../domain/random-source.js";
import { pick, randomInt } from "./core.js";
import { PERSON_FEMALE_FIRST_NAMES, PERSON_MALE_FIRST_NAMES } from "./person.js";

export function gerarUuid() {
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16));
  hex[12] = "4";
  hex[16] = ((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8).join("")}-${hex.slice(8, 12).join("")}-${hex.slice(12, 16).join("")}-${hex.slice(16, 20).join("")}-${hex.slice(20).join("")}`;
}

export function gerarIp(tipo = "ipv4") {
  if (String(tipo).toLowerCase() === "ipv6") {
    return Array.from({ length: 8 }, () => randomInt(0, 0xffff).toString(16).padStart(4, "0")).join(":");
  }
  return Array.from({ length: 4 }, () => randomInt(1, 254)).join(".");
}

export function gerarMacAddress() {
  return Array.from({ length: 6 }, () => randomInt(0, 255).toString(16).padStart(2, "0").toUpperCase()).join(":");
}

export function gerarCoordenadas() {
  const latitude = -33.75 + random() * (5.27 + 33.75);
  const longitude = -73.99 + random() * (-34.79 + 73.99);
  return {
    latitude: latitude.toFixed(6),
    longitude: longitude.toFixed(6)
  };
}

export function gerarSenha({
  length = 12,
  upper = true,
  lower = true,
  digits: includeDigits = true,
  symbols = true
} = {}) {
  const size = Number.isInteger(length) ? Math.min(64, Math.max(4, length)) : 12;
  const groups = [];
  if (upper) groups.push("ABCDEFGHJKLMNPQRSTUVWXYZ");
  if (lower) groups.push("abcdefghijkmnopqrstuvwxyz");
  if (includeDigits) groups.push("23456789");
  if (symbols) groups.push("!@#$%&*?-_=+");
  const activeGroups = groups.length ? groups : ["abcdefghijkmnopqrstuvwxyz"];
  const all = activeGroups.join("");
  const characters = activeGroups.map((group) => pick([...group]));
  while (characters.length < size) characters.push(pick([...all]));
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [characters[index], characters[target]] = [characters[target], characters[index]];
  }
  return characters.join("");
}

const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

// Base64url sem `Buffer`: o popup e o content script rodam no navegador, onde
// `Buffer` não existe. Usado pelo JWT, que é montado a partir de JSON UTF-8.
function base64UrlEncode(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let encoded = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = index + 1 < bytes.length ? bytes[index + 1] : 0;
    const third = index + 2 < bytes.length ? bytes[index + 2] : 0;
    const chunk = (first << 16) | (second << 8) | third;
    encoded += BASE64URL_ALPHABET[(chunk >> 18) & 63];
    encoded += BASE64URL_ALPHABET[(chunk >> 12) & 63];
    if (index + 1 < bytes.length) encoded += BASE64URL_ALPHABET[(chunk >> 6) & 63];
    if (index + 2 < bytes.length) encoded += BASE64URL_ALPHABET[chunk & 63];
  }
  return encoded;
}

// Com seed, `iat` é o início do dia (UTC) para que a mesma seed reproduza o mesmo token;
// sem seed, é o instante atual.
function instanteEmissaoJwt() {
  const agora = Date.now();
  const emissao = isSeeded() ? agora - (agora % 86400000) : agora;
  return Math.floor(emissao / 1000);
}

export function gerarTokenJwt() {
  const header = base64UrlEncode({ alg: "HS256", typ: "JWT" });
  const iat = instanteEmissaoJwt();
  const payload = base64UrlEncode({
    sub: gerarUuid(),
    name: pick([...PERSON_FEMALE_FIRST_NAMES, ...PERSON_MALE_FIRST_NAMES]),
    iat,
    exp: iat + 3600
  });
  const signature = Array.from({ length: 43 }, () => pick([...PIX_CHAVE_ALEATORIA_ALPHABET, ...PIX_CHAVE_ALEATORIA_ALPHABET.toUpperCase()])).join("");
  return `${header}.${payload}.${signature}`;
}

export function gerarApiKey() {
  return `sk_test_${Array.from({ length: 32 }, () => pick([...PIX_CHAVE_ALEATORIA_ALPHABET, ...PIX_CHAVE_ALEATORIA_ALPHABET.toUpperCase()])).join("")}`;
}

export function gerarUserAgent() {
  return pick(USER_AGENTS);
}

export function gerarValorMascarado(mask) {
  return generateMaskedValue(mask, random);
}
