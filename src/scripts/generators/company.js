// Dados de pessoa jurídica.
import { CNAES, FUNCIONARIOS_POR_PORTE, NOME_FANTASIA_SUFIXOS, PORTES_EMPRESA, REGIMES_TRIBUTARIOS, STATUS_CADASTRAL } from "../data/company-data.js";
import { digits, normalizar, pad, pick, randomInt } from "./core.js";
import { DEFAULT_PROVIDERS, gerarNomeFiliacao } from "./person.js";

export const COMPANY_SEGMENTS = ["Tecnologia", "Varejo", "Consultoria", "Educação", "Saúde", "Logística", "Construção", "Alimentos", "Finanças", "Marketing"];

export function gerarEmailEmpresa() {
  return `contato${randomInt(10, 999)}@${pick(DEFAULT_PROVIDERS)}`;
}

export function gerarSite(nome) {
  return `https://www.${normalizar(nome).replace(/\s+/g, "")}${randomInt(1, 99)}.com.br`;
}

export function gerarDataAbertura() {
  return `${pad(randomInt(1, 28))}/${pad(randomInt(1, 12))}/${randomInt(1980, 2025)}`;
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
