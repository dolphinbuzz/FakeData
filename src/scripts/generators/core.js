// Primitivas de aleatoriedade e datas usadas por todos os geradores.
import { random } from "../domain/random-source.js";

export function pickDistinct(items, count) {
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

export function todosIguais(texto) {
  return /^(.)\1*$/.test(texto);
}

export function pad(value) {
  return String(value).padStart(2, "0");
}

export function normalizar(texto) {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function formatarData(data) {
  return `${pad(data.getDate())}/${pad(data.getMonth() + 1)}/${data.getFullYear()}`;
}

export function dataAleatoria({ minAnosAtras = 0, maxAnosAtras = 10 } = {}) {
  const hoje = new Date();
  const ano = hoje.getFullYear() - randomInt(minAnosAtras, maxAnosAtras);
  const mes = randomInt(0, 11);
  const dia = randomInt(1, 28);
  return new Date(ano, mes, dia);
}

export function adicionarAnos(data, anos) {
  const resultado = new Date(data.getTime());
  resultado.setFullYear(resultado.getFullYear() + anos);
  return resultado;
}
