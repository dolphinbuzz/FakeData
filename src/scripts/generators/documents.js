// Documentos pessoais brasileiros: geração e validação de dígitos verificadores.
import { CNH_CATEGORIAS, TITULO_UF_CODES } from "../data/person-data.js";
import { random } from "../domain/random-source.js";
import { adicionarAnos, dataAleatoria, digits, formatarData, pick, randomInt, todosIguais } from "./core.js";

export function gerarInscricaoEstadual() {
  return `${digits(3)}.${digits(3)}.${digits(3)}-${digits(2)}`;
}

export function gerarRG() {
  return `${digits(2)}.${digits(3)}.${digits(3)}-${randomInt(0, 9)}`;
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
