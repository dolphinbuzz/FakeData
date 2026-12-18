// Dados de veículo: placa, chassi (VIN), Renavam, FIPE e encargos.
import { random } from "../domain/random-source.js";
import { digits, formatarData, letters, normalizar, pick, randomInt, todosIguais } from "./core.js";

const VIN_ALPHABET = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789";

const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

const VIN_VALUES = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2,
  T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
  0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9
};

const RENAVAM_WEIGHTS = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

export const VEHICLE_COLORS = [
  ["Preto", "#000000"],
  ["Branco", "#FFFFFF"],
  ["Prata", "#C0C0C0"],
  ["Azul", "#0000FF"],
  ["Vermelho", "#FF0000"],
  ["Cinza", "#808080"],
  ["Verde", "#008000"]
];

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

export function validarChassi(value) {
  const normalized = String(value || "").toUpperCase();
  if (normalized.length !== 17 || !new RegExp(`^[${VIN_ALPHABET}]{17}$`).test(normalized)) return false;
  return normalized[8] === vinCheckDigit(normalized);
}

// Renavam (Portaria DENATRAN 27/2013): 11 dígitos numéricos, sem pontuação. Os 10 primeiros
// recebem os pesos 3,2,9,8,7,6,5,4,3,2; o DV é 11 − (soma mod 11), e resto 0 ou 1 → 0.
export function gerarRenavam() {
  const base = Array.from({ length: 10 }, () => randomInt(0, 9));
  if (todosIguais(base.join(""))) base[9] = (base[9] + 1) % 10;
  const soma = base.reduce((acc, digito, i) => acc + digito * RENAVAM_WEIGHTS[i], 0);
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return [...base, dv].join("");
}

export function validarRenavam(valor) {
  const numeros = String(valor ?? "").trim();
  if (!/^\d{11}$/.test(numeros) || todosIguais(numeros)) return false;
  const base = numeros.slice(0, 10).split("").map(Number);
  const dvInformado = Number(numeros[10]);
  const soma = base.reduce((acc, digito, i) => acc + digito * RENAVAM_WEIGHTS[i], 0);
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return dv === dvInformado;
}
