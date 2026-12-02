// Máscaras customizadas para valores gerados.
// Placeholders: `#` dígito, `A` letra, `*` alfanumérico. Demais caracteres são
// mantidos como literais (pontos, traços, barras, parênteses etc.).

export const MASK_PLACEHOLDERS = Object.freeze(["#", "A", "*"]);

const DIGITOS = "0123456789";
const LETRAS = "abcdefghijklmnopqrstuvwxyz";
const ALFANUMERICOS = `${DIGITOS}${LETRAS}`;

function valorAleatorio(alfabeto, random) {
  return alfabeto[Math.floor(random() * alfabeto.length)];
}

function preencher(placeholder, random) {
  if (placeholder === "#") return valorAleatorio(DIGITOS, random);
  if (placeholder === "A") return valorAleatorio(LETRAS, random);
  return valorAleatorio(ALFANUMERICOS, random);
}

export function validateMask(mask) {
  const texto = String(mask == null ? "" : mask);
  if (!texto.trim()) throw new TypeError("Informe uma máscara.");
  if (!MASK_PLACEHOLDERS.some((placeholder) => texto.includes(placeholder))) {
    throw new TypeError("A máscara precisa conter ao menos um placeholder (#, A ou *).");
  }
  return texto;
}

export function applyMask(value, mask) {
  const textoMascara = validateMask(mask);
  const caracteres = String(value == null ? "" : value).split("");
  let indice = 0;
  let resultado = "";
  for (const token of textoMascara) {
    if (MASK_PLACEHOLDERS.includes(token)) {
      resultado += indice < caracteres.length ? caracteres[indice] : "";
      indice += 1;
    } else {
      resultado += token;
    }
  }
  return resultado;
}

export function generateMaskedValue(mask, random = Math.random) {
  const textoMascara = validateMask(mask);
  return textoMascara
    .split("")
    .map((token) => (MASK_PLACEHOLDERS.includes(token) ? preencher(token, random) : token))
    .join("");
}
