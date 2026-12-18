// Listas de apoio para dados de pessoa física. Sem dependência de DOM ou chrome.

export const NACIONALIDADES = [
  "Brasileira",
  "Brasileira (naturalizada)",
  "Portuguesa",
  "Argentina",
  "Uruguaia",
  "Paraguaia",
  "Chilena",
  "Colombiana",
  "Peruana",
  "Venezuelana",
  "Boliviana",
  "Equatoriana",
  "Italiana",
  "Espanhola",
  "Alemã",
  "Francesa",
  "Japonesa",
  "Chinesa",
  "Libanesa",
  "Angolana"
];

export const ESTADOS_CIVIS = [
  "Solteiro(a)",
  "Casado(a)",
  "Divorciado(a)",
  "Viúvo(a)",
  "União estável",
  "Separado(a)"
];

export const TIPOS_SANGUINEOS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

export const CNH_CATEGORIAS = ["A", "B", "AB", "C", "D", "E", "AC", "AD", "AE"];

export const BANCOS = [
  "Banco do Brasil",
  "Caixa Econômica Federal",
  "Itaú Unibanco",
  "Bradesco",
  "Santander",
  "Nubank",
  "Banco Inter",
  "C6 Bank",
  "Banco Original",
  "Sicredi",
  "Sicoob",
  "BTG Pactual"
];

export const PIX_TIPOS = ["aleatoria", "cpf", "cnpj", "email", "telefone"];

// Códigos de UF usados no título de eleitor (TSE).
export const TITULO_UF_CODES = {
  SP: "01", MG: "02", RJ: "03", RS: "04", BA: "05", PR: "06", CE: "07",
  PE: "08", SC: "09", GO: "10", MA: "11", PB: "12", ES: "13", PA: "14",
  RN: "15", AL: "16", PI: "17", MT: "18", MS: "19", AM: "20", AP: "21",
  RR: "22", AC: "23", DF: "24", TO: "25", RO: "26", SE: "27"
};

export const CARTAO_BANDEIRAS = [
  { nome: "Visa", prefixos: ["4"], tamanho: 16, cvv: 3 },
  { nome: "Mastercard", prefixos: ["51", "52", "53", "54", "55"], tamanho: 16, cvv: 3 },
  { nome: "Elo", prefixos: ["4011", "4312", "4389"], tamanho: 16, cvv: 3 },
  { nome: "American Express", prefixos: ["34", "37"], tamanho: 15, cvv: 4 }
];

export const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
];

export const PIX_CHAVE_ALEATORIA_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
