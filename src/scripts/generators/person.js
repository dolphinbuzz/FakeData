// Dados de pessoa física: nomes, contatos, filiação, nascimento.
import { DDDS, ESTADOS } from "../data/estados.js";
import { ESTADOS_CIVIS, NACIONALIDADES, TIPOS_SANGUINEOS } from "../data/person-data.js";
import { random } from "../domain/random-source.js";
import { dataAleatoria, digits, formatarData, normalizar, pick, pickDistinct, randomInt } from "./core.js";

export const DEFAULT_PROVIDERS = ["gmail.com", "outlook.com", "hotmail.com", "yahoo.com", "icloud.com"];

export const PERSON_FEMALE_FIRST_NAMES = [
  "Ana Beatriz", "Mariana", "Julia", "Beatriz", "Camila", "Larissa", "Isabela",
  "Aline", "Leticia", "Sofia", "Helena", "Manuela", "Amanda", "Bianca", "Eduarda",
  "Fabiana", "Giovana", "Karen", "Livia", "Nicole", "Priscila", "Talita",
  "Valentina", "Vitoria", "Yasmin", "Alice Maria", "Maria Clara", "Maria Eduarda",
  "Alessandra", "Cecilia", "Heloisa", "Isadora", "Joana", "Laura", "Raquel", "Sara"
];

export const PERSON_MALE_FIRST_NAMES = [
  "Carlos Eduardo", "Rafael", "Lucas", "Pedro Henrique", "Gustavo", "Felipe",
  "Thiago", "Bruno", "Mateus", "Joao Vitor", "Diego", "Vinicius", "Arthur",
  "Caio", "Daniel", "Enzo", "Gabriel", "Henrique", "Igor", "Joaquim",
  "Leonardo", "Marcelo", "Otavio", "Rodrigo", "Samuel", "Wesley", "Joao Gabriel",
  "Luiz Felipe", "Bernardo", "Davi", "Emanuel", "Fernando", "Miguel",
  "Nicolas", "Theo", "Yuri"
];

export const PERSON_SURNAMES = [
  "Ferreira", "Costa", "Ribeiro", "Gomes", "Barbosa", "Moura", "Cardoso",
  "Nascimento", "Teixeira", "Araujo", "Monteiro", "Freitas", "Pereira",
  "Alves", "Carvalho", "Mendes", "Lopes", "Correia", "Dias", "Moreira",
  "Martins", "Rocha", "Santos", "Oliveira", "Souza", "Goncalves", "Melo",
  "Pinto", "Macedo", "Barros", "Nogueira", "Batista", "Campos", "Cavalcanti",
  "Andrade", "Rezende", "Borges", "Duarte", "Farias", "Leal", "Miranda",
  "Ramos", "Moraes", "Vieira", "Fonseca", "Matos", "Siqueira", "Tavares",
  "Peixoto", "Coelho", "Neves", "Assis", "Braga", "Macedo", "Vasconcelos"
];

export function gerarEmailPessoa(nome, sobrenome) {
  const primeiroNome = normalizar(String(nome || "contato").split(" ")[0]);
  const sobrenomeNorm = normalizar(String(sobrenome || "teste")).replace(/\s+/g, ".");
  return `${primeiroNome}.${sobrenomeNorm}${randomInt(1, 999)}@${pick(DEFAULT_PROVIDERS)}`;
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

export function gerarTelefoneCelular(estado, ddds = DDDS) {
  return `(${pick(estado ? estado.ddds : ddds)}) 9${digits(4)}-${digits(4)}`;
}

export function gerarTelefoneFixo(estado, ddds = DDDS) {
  return `(${pick(estado ? estado.ddds : ddds)}) ${digits(4)}-${digits(4)}`;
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

export function gerarNomeUsuario(nome, sobrenome) {
  const primeiro = normalizar(String(nome || "user").split(" ")[0]).replace(/[^a-z0-9]/g, "");
  const ultimo = normalizar(String(sobrenome || "teste").split(" ")[0]).replace(/[^a-z0-9]/g, "");
  return `${primeiro}.${ultimo}${randomInt(1, 999)}`;
}

export const PROFISSOES = [
  "Analista de QA", "Desenvolvedor(a)", "Designer", "Gerente de projetos",
  "Contador(a)", "Enfermeiro(a)", "Professor(a)", "Advogado(a)", "Arquiteto(a)",
  "Administrador(a)", "Jornalista", "Engenheiro(a)", "Vendedor(a)",
  "Nutricionista", "Fotógrafo(a)"
];

export function normalizarSexo(value) {
  const texto = normalizar(String(value || "")).trim();
  if (!texto) return "";
  if (["f", "feminino", "female", "mulher"].includes(texto)) return "Feminino";
  if (["m", "masculino", "male", "homem"].includes(texto)) return "Masculino";
  return "";
}

export function resolverLocalidadePessoa(estadoSelecionado, cidadeInformada) {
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
