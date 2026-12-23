// Dados financeiros: conta bancária, Pix e cartão de crédito (Luhn).
import { DDDS } from "../data/estados.js";
import { BANCOS, CARTAO_BANDEIRAS, PIX_CHAVE_ALEATORIA_ALPHABET, PIX_TIPOS } from "../data/person-data.js";
import { digits, pad, pick, randomInt } from "./core.js";
import { cnpj, cpf } from "./documents.js";
import { gerarEmailPessoa } from "./person.js";

export function gerarDadosBancarios() {
  return {
    banco: pick(BANCOS),
    agencia: `${digits(4)}-${digits(1)}`,
    conta: `${digits(7)}-${digits(1)}`,
    saldo: `R$ ${randomInt(0, 250000).toLocaleString("pt-BR")},${digits(2)}`
  };
}

// Com `cpf`, `cnpj`, `email` ou `telefone` no contexto, a chave reaproveita esse dado (o
// Preencher todos usa o CPF, o e-mail e o telefone do mesmo registro). Sem eles, sorteia
// como antes: a saída de Gerar dados, que não passa esses dados, não muda.
export function gerarChavePix(tipo, context = {}) {
  const tipoEscolhido = PIX_TIPOS.includes(tipo) ? tipo : pick(PIX_TIPOS);
  if (tipoEscolhido === "cpf") return context.cpf ? String(context.cpf).replace(/\D/g, "") : cpf(false);
  if (tipoEscolhido === "cnpj") {
    return context.cnpj ? String(context.cnpj).replace(/[^0-9A-Z]/gi, "") : cnpj(false);
  }
  if (tipoEscolhido === "email") {
    if (context.email) return String(context.email);
    return gerarEmailPessoa(context.nome || "contato", context.sobrenome || "teste");
  }
  if (tipoEscolhido === "telefone") {
    if (context.telefone) return `+55${String(context.telefone).replace(/\D/g, "")}`;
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
