import { DDDS, ESTADOS } from "./data/estados.js";
import {
  BANCOS, CARTAO_BANDEIRAS, CNH_CATEGORIAS, ESTADOS_CIVIS,
  NACIONALIDADES, PIX_CHAVE_ALEATORIA_ALPHABET, PIX_TIPOS,
  TIPOS_SANGUINEOS, TITULO_UF_CODES, USER_AGENTS
} from "./data/person-data.js";
import {
  CNAES, FUNCIONARIOS_POR_PORTE, NOME_FANTASIA_SUFIXOS,
  PORTES_EMPRESA, REGIMES_TRIBUTARIOS, STATUS_CADASTRAL
} from "./data/company-data.js";
import { pickModelYear, pickVehicle } from "./data/vehicle-catalog.js";
import { random } from "./domain/random-source.js";
import { generateMaskedValue } from "./domain/mask.js";

const DEFAULT_PROVIDERS = ["gmail.com", "outlook.com", "hotmail.com", "yahoo.com", "icloud.com"];
const VIN_ALPHABET = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789";
const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
const VIN_VALUES = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2,
  T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
  0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9
};
const RENAVAM_WEIGHTS = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const PERSON_FEMALE_FIRST_NAMES = [
  "Ana Beatriz", "Mariana", "Julia", "Beatriz", "Camila", "Larissa", "Isabela",
  "Aline", "Leticia", "Sofia", "Helena", "Manuela", "Amanda", "Bianca", "Eduarda",
  "Fabiana", "Giovana", "Karen", "Livia", "Nicole", "Priscila", "Talita",
  "Valentina", "Vitoria", "Yasmin", "Alice Maria", "Maria Clara", "Maria Eduarda",
  "Alessandra", "Cecilia", "Heloisa", "Isadora", "Joana", "Laura", "Raquel", "Sara"
];
const PERSON_MALE_FIRST_NAMES = [
  "Carlos Eduardo", "Rafael", "Lucas", "Pedro Henrique", "Gustavo", "Felipe",
  "Thiago", "Bruno", "Mateus", "Joao Vitor", "Diego", "Vinicius", "Arthur",
  "Caio", "Daniel", "Enzo", "Gabriel", "Henrique", "Igor", "Joaquim",
  "Leonardo", "Marcelo", "Otavio", "Rodrigo", "Samuel", "Wesley", "Joao Gabriel",
  "Luiz Felipe", "Bernardo", "Davi", "Emanuel", "Fernando", "Miguel",
  "Nicolas", "Theo", "Yuri"
];
const PERSON_SURNAMES = [
  "Ferreira", "Costa", "Ribeiro", "Gomes", "Barbosa", "Moura", "Cardoso",
  "Nascimento", "Teixeira", "Araujo", "Monteiro", "Freitas", "Pereira",
  "Alves", "Carvalho", "Mendes", "Lopes", "Correia", "Dias", "Moreira",
  "Martins", "Rocha", "Santos", "Oliveira", "Souza", "Goncalves", "Melo",
  "Pinto", "Macedo", "Barros", "Nogueira", "Batista", "Campos", "Cavalcanti",
  "Andrade", "Rezende", "Borges", "Duarte", "Farias", "Leal", "Miranda",
  "Ramos", "Moraes", "Vieira", "Fonseca", "Matos", "Siqueira", "Tavares",
  "Peixoto", "Coelho", "Neves", "Assis", "Braga", "Macedo", "Vasconcelos"
];
const VEHICLE_COLORS = [
  ["Preto", "#000000"],
  ["Branco", "#FFFFFF"],
  ["Prata", "#C0C0C0"],
  ["Azul", "#0000FF"],
  ["Vermelho", "#FF0000"],
  ["Cinza", "#808080"],
  ["Verde", "#008000"]
];
const COMPANY_SEGMENTS = ["Tecnologia", "Varejo", "Consultoria", "Educação", "Saúde", "Logística", "Construção", "Alimentos", "Finanças", "Marketing"];

function pickDistinct(items, count) {
  const available = [...items];
  const selected = [];
  const selectedKeys = new Set();
  while (selected.length < count && available.length) {
    const index = Math.floor(random() * available.length);
    const item = available.splice(index, 1)[0];
    const key = String(item).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
    if (!selectedKeys.has(key)) {
      selected.push(item);
      selectedKeys.add(key);
    }
  }
  return selected;
}

export function pick(items) {
  return items[Math.floor(random() * items.length)];
}

export function randomInt(min, max) {
  return Math.floor(random() * (max - min + 1)) + min;
}

export function digits(length) {
  return Array.from({ length }, () => randomInt(0, 9)).join("");
}

export function letters(length) {
  return Array.from({ length }, () => String.fromCharCode(randomInt(65, 90))).join("");
}

export function randomWord() {
  return pick(["acme", "qa-lab", "teste", "sandbox", "exemplo"]) + randomInt(10, 99);
}

function todosIguais(texto) {
  return /^(.)\1*$/.test(texto);
}

export function pad(value) {
  return String(value).padStart(2, "0");
}

export function normalizar(texto) {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function gerarEmailPessoa(nome, sobrenome) {
  const primeiroNome = normalizar(String(nome || "contato").split(" ")[0]);
  const sobrenomeNorm = normalizar(String(sobrenome || "teste")).replace(/\s+/g, ".");
  return `${primeiroNome}.${sobrenomeNorm}${randomInt(1, 999)}@${pick(DEFAULT_PROVIDERS)}`;
}

export function gerarEmailEmpresa() {
  return `contato${randomInt(10, 999)}@${pick(DEFAULT_PROVIDERS)}`;
}

export function gerarSite(nome) {
  return `https://www.${normalizar(nome).replace(/\s+/g, "")}${randomInt(1, 99)}.com.br`;
}

export function gerarInscricaoEstadual() {
  return `${digits(3)}.${digits(3)}.${digits(3)}-${digits(2)}`;
}

export function gerarDataAbertura() {
  return `${pad(randomInt(1, 28))}/${pad(randomInt(1, 12))}/${randomInt(1980, 2025)}`;
}

export function gerarNomeFiliacao() {
  const nomes = [
    "Maria Aparecida", "Jose Antonio", "Sandra Regina", "Roberto Carlos",
    "Patricia Cristina", "Marcos Aurelio", "Luciana Maria", "Antonio Carlos",
    "Claudia Regina", "Fernando Luiz", "Adriana Cristina", "Paulo Roberto",
    "Ana Lucia", "Jose Carlos", "Maria Helena", "Luiz Fernando", "Regina Celia",
    "Francisco Jose", "Tereza Cristina", "Carlos Alberto"
  ];
  return `${pick(nomes)} ${pickDistinct(PERSON_SURNAMES, 2).join(" ")}`;
}

export function gerarRG() {
  return `${digits(2)}.${digits(3)}.${digits(3)}-${randomInt(0, 9)}`;
}

export function gerarTelefoneCelular(estado, ddds = DDDS) {
  return `(${pick(estado ? estado.ddds : ddds)}) 9${digits(4)}-${digits(4)}`;
}

export function gerarTelefoneFixo(estado, ddds = DDDS) {
  return `(${pick(estado ? estado.ddds : ddds)}) ${digits(4)}-${digits(4)}`;
}

export function gerarPlaca() {
  return random() < 0.6
    ? `${letters(3)}${digits(1)}${letters(1)}${digits(2)}`   // Mercosul: ABC1D23
    : `${letters(3)}-${digits(4)}`                            // Antiga: ABC-1234
    ;
}

export function validarPlaca(value) {
  const limpo = String(value || "").toUpperCase().replace(/-/g, "");
  if (limpo.length !== 7) return false;
  const mercosul = /^[A-Z]{3}\d[A-Z]\d{2}$/;   // ABC1D23
  const antiga = /^[A-Z]{3}\d{4}$/;             // ABC1234
  return mercosul.test(limpo) || antiga.test(limpo);
}

export function gerarAno() {
  const fabricacao = randomInt(2015, 2026);
  const modelo = fabricacao + (random() < 0.7 ? 0 : 1);
  return `${fabricacao}/${modelo}`;
}

const COMBUSTIVEIS = ["Gasolina", "Etanol", "Flex", "Diesel", "Elétrico"];
const CAMBIOS = ["Manual", "Automático", "CVT"];
const MOTORIZACOES = ["1.0", "1.3", "1.4", "1.6", "2.0", "2.5", "3.0"];
const FIPE_BASE = {
  Toyota: 130000, Volkswagen: 110000, Chevrolet: 100000, Honda: 125000,
  Fiat: 85000, Hyundai: 95000, Nissan: 105000, Renault: 80000,
  Ford: 140000, Jeep: 160000, Kia: 150000, BYD: 180000
};

function ehVeiculoEletrico(veiculo = {}) {
  const texto = normalizar(`${veiculo.marca || ""} ${veiculo.modelo || ""}`);
  return texto.includes("byd") || texto.includes("dolphin") || texto.includes("eletrico");
}

export function gerarCombustivel(veiculo = {}) {
  if (ehVeiculoEletrico(veiculo)) return "Elétrico";
  if (/diesel/i.test(String(veiculo.modelo || "")) || /ranger|hilux|amarok/i.test(String(veiculo.modelo || ""))) {
    return "Diesel";
  }
  return pick(COMBUSTIVEIS.filter((item) => item !== "Elétrico"));
}

export function gerarCambio() {
  return pick(CAMBIOS);
}

export function gerarPortas() {
  return pick([2, 3, 4, 5]);
}

export function gerarMotorizacao(veiculo = {}) {
  if (ehVeiculoEletrico(veiculo)) return "Elétrico";
  if (/ranger|hilux|amarok|compass/i.test(String(veiculo.modelo || ""))) return pick(["2.0", "2.5", "3.0"]);
  return pick(MOTORIZACOES.slice(0, 5));
}

export function gerarQuilometragem(ano) {
  const anoBase = Number.isInteger(Number(ano)) && Number(ano) > 1900 ? Number(ano) : new Date().getFullYear();
  const idade = Math.max(0, new Date().getFullYear() - anoBase);
  const quilometragem = idade * randomInt(8000, 20000) + randomInt(0, 5000);
  return `${quilometragem.toLocaleString("pt-BR")} km`;
}

export function gerarValorFipe(veiculo = {}) {
  const base = FIPE_BASE[veiculo.marca] || 90000;
  const anoBase = Number.isInteger(Number(veiculo.ano)) && Number(veiculo.ano) > 1900
    ? Number(veiculo.ano)
    : new Date().getFullYear();
  const idade = Math.max(0, new Date().getFullYear() - anoBase);
  const fator = Math.max(0.45, 1 - idade * 0.07);
  const valor = Math.round((base * fator + randomInt(0, 8000)) / 100) * 100;
  return `R$ ${valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function gerarDataFabricacao(ano) {
  const anoBase = Number.isInteger(Number(ano)) && Number(ano) > 1900 ? Number(ano) : new Date().getFullYear();
  return formatarData(new Date(anoBase, randomInt(0, 11), randomInt(1, 28)));
}

export function gerarDataLicenciamento(ano) {
  const anoBase = Math.min(
    new Date().getFullYear(),
    Number.isInteger(Number(ano)) && Number(ano) > 1900 ? Number(ano) : new Date().getFullYear()
  );
  return formatarData(new Date(anoBase, randomInt(0, 11), randomInt(1, 28)));
}

export function gerarIpva(valorFipe) {
  const numeros = String(valorFipe || "").replace(/\D/g, "");
  const base = numeros ? Number(numeros) / 100 : randomInt(30000, 180000);
  const valor = Math.round(base * 0.04);
  return `R$ ${valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function gerarDpvat() {
  return `R$ ${randomInt(100, 220).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function gerarSeguro() {
  return `R$ ${randomInt(1200, 6500).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function vinCheckDigit(value) {
  const total = [...value].reduce((sum, character, index) =>
    sum + VIN_VALUES[character] * VIN_WEIGHTS[index], 0);
  const remainder = total % 11;
  return remainder === 10 ? "X" : String(remainder);
}

export function gerarChassi() {
  const prefix = `9BW${Array.from({ length: 5 }, () => pick(VIN_ALPHABET)).join("")}`;
  const yearAndPlant = `${pick(VIN_ALPHABET)}${pick(VIN_ALPHABET)}`;
  const serial = digits(6);
  const withoutCheckDigit = `${prefix}${pick(VIN_ALPHABET)}${yearAndPlant}${serial}`;
  return `${withoutCheckDigit.slice(0, 8)}${vinCheckDigit(withoutCheckDigit)}${withoutCheckDigit.slice(9)}`;
}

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


export function validarChassi(value) {
  const normalized = String(value || "").toUpperCase();
  if (normalized.length !== 17 || !new RegExp(`^[${VIN_ALPHABET}]{17}$`).test(normalized)) return false;
  return normalized[8] === vinCheckDigit(normalized);
}

export function cpf(formatado = true) {
  const calcularDigito = (digitos) => {
    let soma = 0;
    let peso = digitos.length + 1;
    for (const num of digitos) {
      soma += num * peso;
      peso--;
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  let numeros = Array.from({ length: 9 }, () => Math.floor(random() * 10));
  if (todosIguais(numeros.join(""))) numeros = [...numeros.slice(0, 8), (numeros[8] + 1) % 10];
  const dv1 = calcularDigito(numeros);
  const dv2 = calcularDigito([...numeros, dv1]);
  const numeroCompleto = [...numeros, dv1, dv2].join("");
  return formatado ? numeroCompleto.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : numeroCompleto;
}

export function validarCPF(valor) {
  const numeros = String(valor).replace(/\D/g, "");
  if (numeros.length !== 11 || /^(\d)\1{10}$/.test(numeros)) return false;
  const digitosBase = numeros.slice(0, 9).split("").map(Number);
  const calcularDigito = (digitos) => {
    let soma = 0;
    let peso = digitos.length + 1;
    for (const num of digitos) {
      soma += num * peso;
      peso--;
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const dv1 = calcularDigito(digitosBase);
  const dv2 = calcularDigito([...digitosBase, dv1]);
  return numeros === [...digitosBase, dv1, dv2].join("");
}

export function cnpj(formatado = true, alfanumerico = false) {
  const alfabetoValido = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const valorCaractere = (c) => c.charCodeAt(0) - 48;
  const gerarPosicao = () => alfanumerico
    ? alfabetoValido[randomInt(0, alfabetoValido.length - 1)]
    : String(randomInt(0, 9));
  const calcularDigito = (caracteres, pesos) => {
    const soma = caracteres.reduce((acc, c, i) => acc + valorCaractere(c) * pesos[i], 0);
    const resto = soma % 11;
    return String(resto < 2 ? 0 : 11 - resto);
  };
  const base = Array.from({ length: 12 }, gerarPosicao);
  if (todosIguais(base.join(""))) base[11] = base[11] === "1" ? "2" : "1";
  const dv1 = calcularDigito(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const dv2 = calcularDigito([...base, dv1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const numeroCompleto = [...base, dv1, dv2].join("");
  return formatado ? numeroCompleto.replace(/(.{2})(.{3})(.{3})(.{4})(.{2})/, "$1.$2.$3/$4-$5") : numeroCompleto;
}

export function validarCNPJ(valor) {
  const limpo = String(valor).replace(/[.\-/]/g, "").toUpperCase();
  if (limpo.length !== 14 || !/^[A-Z0-9]{12}\d{2}$/.test(limpo) || todosIguais(limpo)) return false;
  const valorCaractere = (c) => c.charCodeAt(0) - 48;
  const base = limpo.slice(0, 12).split("");
  const [dv1Informado, dv2Informado] = limpo.slice(12).split("");
  const calcularDigito = (caracteres, pesos) => {
    const soma = caracteres.reduce((acc, c, i) => acc + valorCaractere(c) * pesos[i], 0);
    const resto = soma % 11;
    return String(resto < 2 ? 0 : 11 - resto);
  };
  const dv1 = calcularDigito(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const dv2 = calcularDigito([...base, dv1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return dv1 === dv1Informado && dv2 === dv2Informado;
}

export function gerarRenavam(formatado = true) {
  const base = Array.from({ length: 10 }, () => randomInt(0, 9));
  if (todosIguais(base.join(""))) base[9] = (base[9] + 1) % 10;
  const soma = base.reduce((acc, digito, i) => acc + digito * RENAVAM_WEIGHTS[i], 0);
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  const numeroCompleto = [...base, dv].join("");
  return formatado ? numeroCompleto.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : numeroCompleto;
}

export function validarRenavam(valor) {
  const numeros = String(valor).replace(/\D/g, "");
  if (numeros.length !== 11 || todosIguais(numeros)) return false;
  const base = numeros.slice(0, 10).split("").map(Number);
  const dvInformado = Number(numeros[10]);
  const soma = base.reduce((acc, digito, i) => acc + digito * RENAVAM_WEIGHTS[i], 0);
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return dv === dvInformado;
}

function formatarData(data) {
  return `${pad(data.getDate())}/${pad(data.getMonth() + 1)}/${data.getFullYear()}`;
}

function dataAleatoria({ minAnosAtras = 0, maxAnosAtras = 10 } = {}) {
  const hoje = new Date();
  const ano = hoje.getFullYear() - randomInt(minAnosAtras, maxAnosAtras);
  const mes = randomInt(0, 11);
  const dia = randomInt(1, 28);
  return new Date(ano, mes, dia);
}

function adicionarAnos(data, anos) {
  const resultado = new Date(data.getTime());
  resultado.setFullYear(resultado.getFullYear() + anos);
  return resultado;
}

export function gerarSegundoEmail(nome, sobrenome) {
  const primeiroNome = normalizar(String(nome || "contato").split(" ")[0]);
  const sobrenomeNorm = normalizar(String(sobrenome || "teste")).replace(/\s+/g, "");
  return `${primeiroNome}${randomInt(10, 999)}.${sobrenomeNorm}@${pick(["outlook.com", "hotmail.com", "yahoo.com", "proton.me"])}`;
}

export function gerarWhatsapp(estado, ddds = DDDS) {
  return gerarTelefoneCelular(estado, ddds);
}

export function gerarNacionalidade() {
  return pick(NACIONALIDADES);
}

export function gerarNaturalidade(estado) {
  const uf = estado && estado.sigla ? estado.sigla : pick(ESTADOS).sigla;
  const cidades = estado && Array.isArray(estado.cidades) && estado.cidades.length
    ? estado.cidades
    : pick(ESTADOS).cidades;
  return `${pick(cidades)} - ${uf}`;
}

export function gerarEstadoCivil() {
  return pick(ESTADOS_CIVIS);
}

export function gerarTipoSanguineo() {
  return pick(TIPOS_SANGUINEOS);
}

export function gerarPesoAltura() {
  const peso = randomInt(45, 120);
  const altura = (1.5 + random() * 0.45).toFixed(2).replace(".", ",");
  return `${peso} kg / ${altura} m`;
}

// Número de registro da CNH: 9 dígitos + 2 verificadores (módulo 11, resto < 2 → 0).
// DV1: pesos 2..10 sobre os 9 dígitos. DV2: pesos 3..11 sobre os 9 dígitos e 2 sobre o DV1.
function digitosCnh(base) {
  const dv = (soma) => (soma % 11 < 2 ? 0 : 11 - (soma % 11));
  const dv1 = dv(base.reduce((total, digito, index) => total + digito * (index + 2), 0));
  const dv2 = dv(base.reduce((total, digito, index) => total + digito * (index + 3), 0) + dv1 * 2);
  return `${dv1}${dv2}`;
}

export function validarCnh(valor) {
  const numeros = String(valor ?? "").replace(/\D/g, "");
  if (numeros.length !== 11 || todosIguais(numeros)) return false;
  return numeros.slice(9) === digitosCnh(numeros.slice(0, 9).split("").map(Number));
}

export function gerarCnh() {
  const emissao = dataAleatoria({ minAnosAtras: 1, maxAnosAtras: 10 });
  const base = Array.from({ length: 9 }, () => randomInt(0, 9));
  if (todosIguais(base.join(""))) base[8] = (base[8] + 1) % 10;
  return {
    numero: `${base.join("")}${digitosCnh(base)}`,
    categoria: pick(CNH_CATEGORIAS),
    emissao: formatarData(emissao),
    validade: formatarData(adicionarAnos(emissao, 10))
  };
}

export function gerarPis(formatado = true) {
  const base = Array.from({ length: 10 }, () => randomInt(0, 9));
  const pesos = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const soma = base.reduce((total, digito, index) => total + digito * pesos[index], 0);
  const resto = soma % 11;
  const digito = resto < 2 ? 0 : 11 - resto;
  const numero = [...base, digito].join("");
  return formatado ? numero.replace(/(\d{3})(\d{5})(\d{2})(\d)/, "$1.$2.$3-$4") : numero;
}

export function validarPis(valor) {
  const numeros = String(valor || "").replace(/\D/g, "");
  if (numeros.length !== 11) return false;
  const base = numeros.slice(0, 10).split("").map(Number);
  const pesos = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const soma = base.reduce((total, digito, index) => total + digito * pesos[index], 0);
  const resto = soma % 11;
  const digito = resto < 2 ? 0 : 11 - resto;
  return digito === Number(numeros[10]);
}

export function gerarCtps() {
  return `${digits(7)}/${digits(4)}-${digits(1)}`;
}

export function gerarTituloEleitor(estado) {
  const uf = estado && TITULO_UF_CODES[estado.sigla]
    ? TITULO_UF_CODES[estado.sigla]
    : pick(Object.values(TITULO_UF_CODES));
  let sequencial = digits(8);
  if (todosIguais(sequencial)) sequencial = `${sequencial.slice(0, 7)}${(Number(sequencial[7]) + 1) % 10}`;
  const numero = `${sequencial}${uf}${digitosTitulo(sequencial, uf)}`;
  return numero.replace(/(\d{4})(\d{4})(\d{4})/, "$1 $2 $3");
}

// Título de eleitor: 8 dígitos sequenciais + código da UF (2) + 2 verificadores (módulo 11).
// DV1: pesos 2..9 sobre o sequencial. DV2: pesos 7, 8, 9 sobre a UF e o DV1.
// Resto 10 vira 0; em SP (01) e MG (02), resto 0 vira 1.
function calcularDigitoTitulo(digitos, pesos, uf) {
  const soma = digitos.reduce((total, digito, index) => total + digito * pesos[index], 0);
  const resto = soma % 11;
  if (resto === 10) return 0;
  if (resto === 0 && (uf === "01" || uf === "02")) return 1;
  return resto;
}

function digitosTitulo(sequencial, uf) {
  const dv1 = calcularDigitoTitulo(sequencial.split("").map(Number), [2, 3, 4, 5, 6, 7, 8, 9], uf);
  const dv2 = calcularDigitoTitulo([...uf.split("").map(Number), dv1], [7, 8, 9], uf);
  return `${dv1}${dv2}`;
}

export function validarTituloEleitor(valor) {
  const numeros = String(valor || "").replace(/\D/g, "");
  if (numeros.length !== 12 || /^(\d)\1{11}$/.test(numeros)) return false;
  return numeros.slice(10) === digitosTitulo(numeros.slice(0, 8), numeros.slice(8, 10));
}

export function gerarDataAdmissao() {
  return formatarData(dataAleatoria({ minAnosAtras: 0, maxAnosAtras: 10 }));
}

export function gerarDataNascimento({ minAge = 18, maxAge = 80 } = {}) {
  // Intervalo fechado de idades: o limite superior é "hoje - minAge" e o
  // inferior é "hoje - (maxAge + 1) + 1 dia", garantindo idade entre min e max.
  const menor = Math.max(0, Math.min(minAge, maxAge));
  const maior = Math.max(menor, Math.max(minAge, maxAge));
  const hoje = new Date();
  const limiteSuperior = new Date(hoje.getFullYear() - menor, hoje.getMonth(), hoje.getDate());
  const limiteInferior = new Date(hoje.getFullYear() - maior - 1, hoje.getMonth(), hoje.getDate());
  limiteInferior.setDate(limiteInferior.getDate() + 1);
  const intervalo = Math.max(0, limiteSuperior.getTime() - limiteInferior.getTime());
  return formatarData(new Date(limiteInferior.getTime() + random() * intervalo));
}

export function gerarDadosBancarios() {
  return {
    banco: pick(BANCOS),
    agencia: `${digits(4)}-${digits(1)}`,
    conta: `${digits(7)}-${digits(1)}`,
    saldo: `R$ ${randomInt(0, 250000).toLocaleString("pt-BR")},${digits(2)}`
  };
}

export function gerarChavePix(tipo, context = {}) {
  const tipoEscolhido = PIX_TIPOS.includes(tipo) ? tipo : pick(PIX_TIPOS);
  if (tipoEscolhido === "cpf") return cpf(false);
  if (tipoEscolhido === "cnpj") return cnpj(false);
  if (tipoEscolhido === "email") {
    return gerarEmailPessoa(context.nome || "contato", context.sobrenome || "teste");
  }
  if (tipoEscolhido === "telefone") {
    const ddd = context.estado && context.estado.ddds ? pick(context.estado.ddds) : pick(DDDS);
    return `+55${ddd}9${digits(8)}`;
  }
  return Array.from({ length: 32 }, () => pick([...PIX_CHAVE_ALEATORIA_ALPHABET])).join("");
}

function luhnCheckDigit(parcial) {
  const numeros = String(parcial).split("").map(Number).reverse();
  const soma = numeros.reduce((total, digito, index) =>
    total + (index % 2 === 0 ? (digito * 2 > 9 ? digito * 2 - 9 : digito * 2) : digito), 0);
  return String((10 - (soma % 10)) % 10);
}

export function validarLuhn(numero) {
  const texto = String(numero || "").replace(/\D/g, "");
  if (texto.length < 12) return false;
  let soma = 0;
  let dobrar = false;
  for (let index = texto.length - 1; index >= 0; index -= 1) {
    let digito = Number(texto[index]);
    if (dobrar) {
      digito *= 2;
      if (digito > 9) digito -= 9;
    }
    soma += digito;
    dobrar = !dobrar;
  }
  return soma % 10 === 0;
}

export function gerarCartaoCredito() {
  const bandeira = pick(CARTAO_BANDEIRAS);
  let base = pick(bandeira.prefixos);
  while (base.length < bandeira.tamanho - 1) base += String(randomInt(0, 9));
  const numero = `${base}${luhnCheckDigit(base)}`;
  const validade = `${pad(randomInt(1, 12))}/${String(new Date().getFullYear() + randomInt(1, 5)).slice(-2)}`;
  return {
    numero: numero.replace(/(\d{4})(?=\d)/g, "$1 ").trim(),
    bandeira: bandeira.nome,
    validade,
    cvv: digits(bandeira.cvv)
  };
}

export function cpfInvalido(formatado = true) {
  const numeros = cpf(false).split("");
  numeros[10] = String((Number(numeros[10]) + randomInt(1, 9)) % 10);
  const valor = numeros.join("");
  return formatado ? valor.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : valor;
}

export function cnpjInvalido(formatado = true) {
  const numeros = cnpj(false).split("");
  numeros[13] = String((Number(numeros[13]) + randomInt(1, 9)) % 10);
  const valor = numeros.join("");
  return formatado ? valor.replace(/(.{2})(.{3})(.{3})(.{4})(.{2})/, "$1.$2.$3/$4-$5") : valor;
}

export function gerarNomeFantasia(nome) {
  const base = String(nome || pick(["Horizonte", "Norte", "Ponto", "Viva", "Nexo", "Aurora"])).trim();
  return `${base} ${pick(NOME_FANTASIA_SUFIXOS)}`;
}

export function gerarCnae() {
  const cnae = pick(CNAES);
  return `${cnae.codigo} - ${cnae.descricao}`;
}

export function gerarRegimeTributario() {
  return pick(REGIMES_TRIBUTARIOS);
}

export function gerarPorte() {
  return pick(PORTES_EMPRESA);
}

export function gerarCapitalSocial() {
  return `R$ ${randomInt(10000, 5000000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function gerarNumeroFuncionarios(porte) {
  const faixa = FUNCIONARIOS_POR_PORTE[porte] || FUNCIONARIOS_POR_PORTE.ME;
  return String(randomInt(faixa[0], faixa[1]));
}

export function gerarInscricaoMunicipal() {
  return `${digits(7)}-${digits(1)}`;
}

export function gerarAlvaraFuncionamento() {
  return `ALV-${randomInt(2000, new Date().getFullYear())}-${digits(6)}`;
}

export function gerarStatusCadastral() {
  return pick(STATUS_CADASTRAL);
}

export function gerarSocios() {
  const quantidade = randomInt(1, 3);
  const nomes = Array.from({ length: quantidade }, () => gerarNomeFiliacao());
  let restante = 100;
  return nomes.map((nome, index) => {
    const participacao = index === nomes.length - 1
      ? restante
      : randomInt(1, restante - (nomes.length - index - 1));
    restante -= participacao;
    return { nome, participacao };
  });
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

export function gerarTokenJwt() {
  const header = base64UrlEncode({ alg: "HS256", typ: "JWT" });
  const payload = base64UrlEncode({
    sub: gerarUuid(),
    name: pick([...PERSON_FEMALE_FIRST_NAMES, ...PERSON_MALE_FIRST_NAMES]),
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600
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

export function gerarNomeUsuario(nome, sobrenome) {
  const primeiro = normalizar(String(nome || "user").split(" ")[0]).replace(/[^a-z0-9]/g, "");
  const ultimo = normalizar(String(sobrenome || "teste").split(" ")[0]).replace(/[^a-z0-9]/g, "");
  return `${primeiro}.${ultimo}${randomInt(1, 999)}`;
}

const PROFISSOES = [
  "Analista de QA", "Desenvolvedor(a)", "Designer", "Gerente de projetos",
  "Contador(a)", "Enfermeiro(a)", "Professor(a)", "Advogado(a)", "Arquiteto(a)",
  "Administrador(a)", "Jornalista", "Engenheiro(a)", "Vendedor(a)",
  "Nutricionista", "Fotógrafo(a)"
];

function normalizarSexo(value) {
  const texto = normalizar(String(value || "")).trim();
  if (!texto) return "";
  if (["f", "feminino", "female", "mulher"].includes(texto)) return "Feminino";
  if (["m", "masculino", "male", "homem"].includes(texto)) return "Masculino";
  return "";
}

function resolverLocalidadePessoa(estadoSelecionado, cidadeInformada) {
  const cidadeTexto = String(cidadeInformada || "").trim();
  if (!cidadeTexto) {
    return {
      estado: estadoSelecionado,
      cidade: pick(estadoSelecionado.cidades)
    };
  }

  const cidadeNormalizada = normalizar(cidadeTexto);
  const estadoDaCidade = ESTADOS.find((estado) =>
    estado.cidades.some((cidade) => normalizar(cidade) === cidadeNormalizada));

  if (estadoDaCidade) {
    const cidade = estadoDaCidade.cidades.find((item) => normalizar(item) === cidadeNormalizada);
    return { estado: estadoDaCidade, cidade };
  }

  const cidadeDaUf = estadoSelecionado.cidades.find((cidade) =>
    normalizar(cidade) === cidadeNormalizada);
  return {
    estado: estadoSelecionado,
    cidade: cidadeDaUf || cidadeTexto
  };
}

export function parseAgeRange(value) {
  if (value && typeof value === "object") {
    const minAge = Number(value.minAge);
    const maxAge = Number(value.maxAge);
    if (Number.isFinite(minAge) && Number.isFinite(maxAge)) return { minAge, maxAge };
    return { minAge: 18, maxAge: 80 };
  }
  const texto = String(value || "").trim();
  if (!texto || texto === "all" || texto === "todas") return { minAge: 18, maxAge: 80 };
  const match = texto.match(/^(\d{1,3})\s*[-–]\s*(\d{1,3})$/);
  if (!match) return { minAge: 18, maxAge: 80 };
  return { minAge: Number(match[1]), maxAge: Number(match[2]) };
}

export function createGeneratorData({
  getState = () => pick(ESTADOS),
  ddds = DDDS,
  getCpfFormatted = () => true,
  getCnpjFormatted = () => true,
  getCnpjAlphanumeric = () => false,
  getRenavamFormatted = () => true,
  getVehicleCatalog = () => [],
  getGender = () => "",
  getAgeRange = () => ({ minAge: 18, maxAge: 80 }),
  getCity = () => "",
  getPixType = () => "aleatoria",
  getPasswordRules = () => ({ length: 12, upper: true, lower: true, digits: true, symbols: true }),
  getCustomMask = () => "###.###.###-##",
  getAddressOverride = () => null
} = {}) {
  function personContext() {
    const sexo = normalizarSexo(getGender()) || pick(["Feminino", "Masculino"]);
    const nome = pick(sexo === "Feminino" ? PERSON_FEMALE_FIRST_NAMES : PERSON_MALE_FIRST_NAMES);
    const sobrenome = pickDistinct(PERSON_SURNAMES, 2).join(" ");
    const estadoSelecionado = getState();
    const localidade = resolverLocalidadePessoa(estadoSelecionado, getCity());
    const estado = localidade.estado;
    const cidade = localidade.cidade;
    const addressOverride = getAddressOverride();
    const estadoEndereco = addressOverride && typeof addressOverride.state === "string"
      ? ESTADOS.find((item) => item.sigla === String(addressOverride.state).toUpperCase()) || estado
      : estado;
    const coordenadasEndereco = addressOverride
      && addressOverride.latitude
      && addressOverride.longitude
      ? { latitude: addressOverride.latitude, longitude: addressOverride.longitude }
      : null;
    return {
      nome, sobrenome, sexo, mae: gerarNomeFiliacao(), pai: gerarNomeFiliacao(),
      cep: addressOverride?.cep || `${digits(5)}-${digits(3)}`,
      endereco: addressOverride?.street || pick(["Rua das Flores", "Avenida Brasil", "Rua das Acácias", "Avenida Central", "Rua do Comércio"]),
      numero: String(randomInt(10, 1999)),
      bairro: addressOverride?.neighborhood || pick(["Centro", "Jardim América", "Vila Nova", "Bela Vista", "Jardim Paulista"]),
      cidade: addressOverride?.city || cidade,
      estado: estadoEndereco,
      dataNascimento: gerarDataNascimento(parseAgeRange(getAgeRange())),
      usuario: gerarNomeUsuario(nome, sobrenome),
      cnh: gerarCnh(),
      banco: gerarDadosBancarios(),
      cartao: gerarCartaoCredito(),
      coordenadas: coordenadasEndereco || gerarCoordenadas()
    };
  }

  return {
    person: {
      title: "Pessoa gerada",
      label: "Pessoa",
      context: personContext,
      fields: [
        ["Nome", (ctx) => `${ctx.nome} ${ctx.sobrenome}`],
        ["CPF", () => cpf(getCpfFormatted())],
        ["RG", () => gerarRG()],
        ["Sexo", (ctx) => ctx.sexo],
        ["E-mail", (ctx) => gerarEmailPessoa(ctx.nome, ctx.sobrenome)],
        ["Telefone", (ctx) => gerarTelefoneCelular(ctx.estado, ddds)],
        ["Data nasc.", (ctx) => ctx.dataNascimento],
        ["Mãe", (ctx) => ctx.mae], ["Pai", (ctx) => ctx.pai], ["CEP", (ctx) => ctx.cep],
        ["Endereço", (ctx) => ctx.endereco], ["Número", (ctx) => ctx.numero], ["Bairro", (ctx) => ctx.bairro],
        ["Cidade", (ctx) => ctx.cidade], ["Estado", (ctx) => `${ctx.estado.sigla} - ${ctx.estado.nome}`],
        ["Profissão", () => pick(PROFISSOES)],
        ["Renda mensal", () => `R$ ${randomInt(1800, 18000).toLocaleString("pt-BR")},00`],
        ["Telefone fixo", (ctx) => gerarTelefoneFixo(ctx.estado, ddds)],
        ["WhatsApp", (ctx) => gerarWhatsapp(ctx.estado, ddds)],
        ["Segundo e-mail", (ctx) => gerarSegundoEmail(ctx.nome, ctx.sobrenome)],
        ["Nacionalidade", () => gerarNacionalidade()],
        ["Naturalidade", (ctx) => gerarNaturalidade(ctx.estado)],
        ["Estado civil", () => gerarEstadoCivil()],
        ["Tipo sanguíneo", () => gerarTipoSanguineo()],
        ["Peso / Altura", () => gerarPesoAltura()],
        ["CNH", (ctx) => (ctx.cnh || gerarCnh()).numero],
        ["Categoria CNH", (ctx) => (ctx.cnh || gerarCnh()).categoria],
        ["Emissão CNH", (ctx) => (ctx.cnh || gerarCnh()).emissao],
        ["Validade CNH", (ctx) => (ctx.cnh || gerarCnh()).validade],
        ["PIS/PASEP", () => gerarPis()],
        ["CTPS", () => gerarCtps()],
        ["Título de eleitor", (ctx) => gerarTituloEleitor(ctx.estado)],
        ["Data de admissão", () => gerarDataAdmissao()],
        ["Banco", (ctx) => (ctx.banco || gerarDadosBancarios()).banco],
        ["Agência", (ctx) => (ctx.banco || gerarDadosBancarios()).agencia],
        ["Conta", (ctx) => (ctx.banco || gerarDadosBancarios()).conta],
        ["Saldo", (ctx) => (ctx.banco || gerarDadosBancarios()).saldo],
        ["Chave Pix", (ctx) => gerarChavePix(getPixType(), ctx)],
        ["Cartão (teste)", (ctx) => (ctx.cartao || gerarCartaoCredito()).numero],
        ["Bandeira", (ctx) => (ctx.cartao || gerarCartaoCredito()).bandeira],
        ["Validade cartão", (ctx) => (ctx.cartao || gerarCartaoCredito()).validade],
        ["CVV", (ctx) => (ctx.cartao || gerarCartaoCredito()).cvv],
        ["Senha", () => gerarSenha(getPasswordRules())],
        ["Usuário", (ctx) => ctx.usuario || gerarNomeUsuario(ctx.nome, ctx.sobrenome)],
        ["Token JWT", () => gerarTokenJwt()],
        ["API key", () => gerarApiKey()],
        ["User agent", () => gerarUserAgent()],
        ["Valor com máscara", () => gerarValorMascarado(getCustomMask())],
        ["UUID", () => gerarUuid()],
        ["IP", () => gerarIp("ipv4")],
        ["MAC", () => gerarMacAddress()],
        ["Latitude", (ctx) => (ctx.coordenadas || gerarCoordenadas()).latitude],
        ["Longitude", (ctx) => (ctx.coordenadas || gerarCoordenadas()).longitude],
        ["CPF inválido", () => cpfInvalido(getCpfFormatted())]
      ]
    },
    vehicle: {
      title: "Veículo gerado", label: "Veículo",
      context: () => {
        const estado = getState();
        const veiculo = pickVehicle(getVehicleCatalog(), pick);
        const anoBase = Number.isInteger(veiculo.ano) ? veiculo.ano : new Date().getFullYear();
        const valorFipe = gerarValorFipe({ ...veiculo, ano: anoBase });
        return {
          estado, ...veiculo,
          combustivel: gerarCombustivel(veiculo),
          cambio: gerarCambio(),
          portas: gerarPortas(),
          motorizacao: gerarMotorizacao(veiculo),
          quilometragem: gerarQuilometragem(anoBase),
          valorFipe,
          fabricacao: gerarDataFabricacao(anoBase),
          licenciamento: gerarDataLicenciamento(anoBase),
          ipva: gerarIpva(valorFipe),
          dpvat: gerarDpvat(),
          seguro: gerarSeguro()
        };
      },
      fields: [
        ["Marca", (ctx) => ctx.marca],
        ["Modelo", (ctx) => ctx.modelo],
        ["Placa", () => gerarPlaca()], ["Chassi", () => gerarChassi()], ["Ano", (ctx) => ctx.ano ? `${ctx.ano}/${ctx.ano + 1}` : gerarAno()],
        ["Renavam", () => gerarRenavam(getRenavamFormatted())],
        ["Cor", () => pick(VEHICLE_COLORS)[0]],
        ["UF", (ctx) => `${ctx.estado.sigla} - ${ctx.estado.nome}`],
        ["Combustível", (ctx) => ctx.combustivel],
        ["Câmbio", (ctx) => ctx.cambio],
        ["Portas", (ctx) => String(ctx.portas)],
        ["Motorização", (ctx) => ctx.motorizacao],
        ["Quilometragem", (ctx) => ctx.quilometragem],
        ["Valor FIPE", (ctx) => ctx.valorFipe],
        ["Data de fabricação", (ctx) => ctx.fabricacao],
        ["Primeiro licenciamento", (ctx) => ctx.licenciamento],
        ["IPVA", (ctx) => ctx.ipva],
        ["DPVAT", (ctx) => ctx.dpvat],
        ["Seguro", (ctx) => ctx.seguro]
      ]
    },
    company: {
      title: "Empresa gerada", label: "Empresa",
      context: () => {
        const nome = pick(["Horizonte", "Norte", "Ponto", "Viva", "Nexo", "Aurora", "Integra", "Prisma", "Conecta", "Aliança", "Pleno", "Vértice", "Origem", "Soma", "Mosaico"]);
        const segmento = pick(COMPANY_SEGMENTS);
        const estado = getState();
        const porte = gerarPorte();
        const socios = gerarSocios();
        return {
          nome, segmento, estado, cidade: pick(estado.cidades),
          endereco: pick(["Rua das Flores", "Avenida Brasil", "Rua das Acácias", "Avenida Central", "Rua do Comércio"]),
          numero: String(randomInt(10, 1999)), bairro: pick(["Centro", "Jardim América", "Vila Nova", "Bela Vista", "Jardim Paulista"]),
          cep: `${digits(5)}-${digits(3)}`,
          nomeFantasia: gerarNomeFantasia(nome),
          cnae: gerarCnae(),
          regimeTributario: gerarRegimeTributario(),
          porte,
          capitalSocial: gerarCapitalSocial(),
          funcionarios: gerarNumeroFuncionarios(porte),
          inscricaoMunicipal: gerarInscricaoMunicipal(),
          alvara: gerarAlvaraFuncionamento(),
          statusCadastral: gerarStatusCadastral(),
          socios,
          responsavelLegal: socios[0].nome
        };
      },
      fields: [
        ["Razão social", (ctx) => `${ctx.nome} ${pick(["Tecnologia", "Soluções", "Serviços", "Comércio", "Digital", "Inovação", "Negócios", "Logística"])} ${pick(["Ltda.", "S.A.", "e Participações Ltda.", " do Brasil Ltda."])}`],
        ["CNPJ", () => cnpj(getCnpjFormatted(), getCnpjAlphanumeric())],
        ["Inscrição Estadual", () => gerarInscricaoEstadual()], ["Data de abertura", () => gerarDataAbertura()],
        ["E-mail", () => gerarEmailEmpresa()], ["Site", (ctx) => gerarSite(ctx.nome)],
        ["Telefone", (ctx) => gerarTelefoneFixo(ctx.estado, ddds)], ["Segmento", (ctx) => ctx.segmento],
        ["CEP", (ctx) => ctx.cep], ["Endereço", (ctx) => ctx.endereco], ["Número", (ctx) => ctx.numero],
        ["Bairro", (ctx) => ctx.bairro], ["Cidade", (ctx) => ctx.cidade],
        ["Estado", (ctx) => `${ctx.estado.sigla} - ${ctx.estado.nome}`],
        ["Nome fantasia", (ctx) => ctx.nomeFantasia],
        ["CNAE", (ctx) => ctx.cnae],
        ["Regime tributário", (ctx) => ctx.regimeTributario],
        ["Porte", (ctx) => ctx.porte],
        ["Capital social", (ctx) => ctx.capitalSocial],
        ["Funcionários", (ctx) => ctx.funcionarios],
        ["Inscrição municipal", (ctx) => ctx.inscricaoMunicipal],
        ["Alvará de funcionamento", (ctx) => ctx.alvara],
        ["Status cadastral", (ctx) => ctx.statusCadastral],
        ["Sócios", (ctx) => ctx.socios.map((socio) => `${socio.nome} (${socio.participacao}%)`).join("; ")],
        ["Responsável legal", (ctx) => ctx.responsavelLegal],
        ["CNPJ inválido", () => cnpjInvalido(getCnpjFormatted())]
      ]
    }
  };
}

export function generateMappedValue(type, context, inputType = "", options = {}) {
  if (inputType === "checkbox") return random() >= 0.35;
  if (inputType === "radio") return true;
  const data = createGeneratorData(options);
  // Contextos de empresa/veículo não têm todos os campos de pessoa; completa
  // apenas o que falta para os tipos mapeáveis continuarem disponíveis.
  const resolvedContext = context
    ? { ...data.person.context(), ...context }
    : data.person.context();
  const vehicle = options.vehicleContext ||
    pickVehicle(options.getVehicleCatalog ? options.getVehicleCatalog() : [], pick);
  const ano = vehicle.ano ?? pickModelYear(vehicle.marca, vehicle.modelo, pick);
  const year = ano === undefined ? gerarAno() : `${ano}/${ano + 1}`;
  const vehicleYear = ano === undefined ? new Date().getFullYear() : ano;
  const fipeValue = gerarValorFipe({ ...vehicle, ano: vehicleYear });
  const [vehicleColor, vehicleColorValue] = pick(VEHICLE_COLORS);
  const cnh = resolvedContext.cnh || gerarCnh();
  const banco = resolvedContext.banco || gerarDadosBancarios();
  const cartao = resolvedContext.cartao || gerarCartaoCredito();
  const coordenadas = resolvedContext.coordenadas || gerarCoordenadas();
  const birthDate = resolvedContext.dataNascimento ||
    gerarDataNascimento(parseAgeRange(options.getAgeRange ? options.getAgeRange() : ""));
  const personValues = {
    name: `${resolvedContext.nome} ${resolvedContext.sobrenome}`,
    cpf: cpf(options.getCpfFormatted ? options.getCpfFormatted() : true),
    rg: gerarRG(),
    email: gerarEmailPessoa(resolvedContext.nome, resolvedContext.sobrenome),
    phone: gerarTelefoneCelular(resolvedContext.estado, options.ddds || []),
    fixedPhone: gerarTelefoneFixo(resolvedContext.estado, options.ddds || []),
    whatsapp: gerarWhatsapp(resolvedContext.estado, options.ddds || []),
    secondaryEmail: gerarSegundoEmail(resolvedContext.nome, resolvedContext.sobrenome),
    nationality: gerarNacionalidade(),
    birthPlace: gerarNaturalidade(resolvedContext.estado),
    birthDate,
    gender: resolvedContext.sexo || pick(["Feminino", "Masculino"]),
    maritalStatus: gerarEstadoCivil(),
    bloodType: gerarTipoSanguineo(),
    weightHeight: gerarPesoAltura(),
    mother: resolvedContext.mae, father: resolvedContext.pai,
    cep: resolvedContext.cep, address: resolvedContext.endereco, number: resolvedContext.numero,
    neighborhood: resolvedContext.bairro, city: resolvedContext.cidade,
    state: `${resolvedContext.estado.sigla} - ${resolvedContext.estado.nome}`,
    profession: pick(PROFISSOES),
    income: `R$ ${randomInt(1800, 18000).toLocaleString("pt-BR")},00`,
    cnh: cnh.numero,
    cnhCategory: cnh.categoria,
    cnhIssueDate: cnh.emissao,
    cnhExpiryDate: cnh.validade,
    pis: gerarPis(),
    ctps: gerarCtps(),
    voterId: gerarTituloEleitor(resolvedContext.estado),
    admissionDate: gerarDataAdmissao(),
    bank: banco.banco,
    bankAgency: banco.agencia,
    bankAccount: banco.conta,
    bankBalance: banco.saldo,
    pixKey: gerarChavePix(options.getPixType ? options.getPixType() : "aleatoria", resolvedContext),
    creditCard: cartao.numero,
    cardBrand: cartao.bandeira,
    cardExpiry: cartao.validade,
    cardCvv: cartao.cvv,
    password: gerarSenha(options.getPasswordRules ? options.getPasswordRules() : undefined),
    username: resolvedContext.usuario || gerarNomeUsuario(resolvedContext.nome, resolvedContext.sobrenome),
    jwt: gerarTokenJwt(),
    apiKey: gerarApiKey(),
    userAgent: gerarUserAgent(),
    maskedValue: gerarValorMascarado(options.getCustomMask ? options.getCustomMask() : "###.###.###-##"),
    uuid: gerarUuid(),
    ip: gerarIp("ipv4"),
    mac: gerarMacAddress(),
    latitude: coordenadas.latitude,
    longitude: coordenadas.longitude,
    invalidCpf: cpfInvalido(options.getCpfFormatted ? options.getCpfFormatted() : true),
    company: `${pick(["Horizonte", "Norte", "Ponto", "Viva", "Nexo", "Aurora", "Integra", "Prisma", "Conecta", "Aliança", "Pleno", "Vértice"])} Tecnologia Ltda.`,
    tradeName: gerarNomeFantasia(resolvedContext.nome),
    cnae: gerarCnae(),
    taxRegime: gerarRegimeTributario(),
    companySize: gerarPorte(),
    shareCapital: gerarCapitalSocial(),
    employeeCount: (() => {
      const porte = gerarPorte();
      return gerarNumeroFuncionarios(porte);
    })(),
    municipalRegistration: gerarInscricaoMunicipal(),
    businessLicense: gerarAlvaraFuncionamento(),
    registrationStatus: gerarStatusCadastral(),
    partners: gerarSocios().map((socio) => `${socio.nome} (${socio.participacao}%)`).join("; "),
    legalRepresentative: gerarSocios()[0].nome,
    invalidCnpj: cnpjInvalido(options.getCnpjFormatted ? options.getCnpjFormatted() : true),
    cnpj: cnpj(options.getCnpjFormatted ? options.getCnpjFormatted() : true, options.getCnpjAlphanumeric ? options.getCnpjAlphanumeric() : false),
    brand: vehicle.marca, model: vehicle.modelo, year,
    fuel: gerarCombustivel(vehicle),
    transmission: gerarCambio(),
    doors: String(gerarPortas()),
    engine: gerarMotorizacao(vehicle),
    mileage: gerarQuilometragem(vehicleYear),
    fipeValue,
    manufactureDate: gerarDataFabricacao(vehicleYear),
    firstLicenseDate: gerarDataLicenciamento(vehicleYear),
    ipva: gerarIpva(fipeValue),
    dpvat: gerarDpvat(),
    insurance: gerarSeguro(),
    plate: gerarPlaca(), chassi: gerarChassi(), renavam: gerarRenavam(false),
    website: gerarSite(pick(["Horizonte", "Norte", "Ponto", "Viva", "Nexo", "Aurora", "Integra", "Prisma"])),
    color: inputType === "color" ? vehicleColorValue : vehicleColor,
    stateRegistration: gerarInscricaoEstadual(),
    openingDate: gerarDataAbertura(),
    segment: pick(COMPANY_SEGMENTS),
    text: randomWord()
  };
  return personValues[type] || personValues.text;
}
