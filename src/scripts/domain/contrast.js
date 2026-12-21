// Contraste de cores pela WCAG 2.x (luminância relativa). Lógica pura, sem DOM.
// Também usado pelo content script (por import dinâmico), por isso está em web_accessible_resources.

const HEX6 = /^#[0-9a-f]{6}$/;
const HEX3 = /^#[0-9a-f]{3}$/;

// Aceita "#rrggbb", "rrggbb" e "#rgb"; devolve "#rrggbb" minúsculo ou null.
export function normalizeHex(value) {
  if (typeof value !== "string") return null;
  let hex = value.trim().toLowerCase();
  if (!hex.startsWith("#")) hex = `#${hex}`;
  if (HEX3.test(hex)) hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  return HEX6.test(hex) ? hex : null;
}

function toRgb(hex) {
  const normalized = normalizeHex(hex);
  if (!normalized) throw new TypeError(`Cor inválida: ${hex}`);
  return [1, 3, 5].map((index) => parseInt(normalized.slice(index, index + 2), 16));
}

function toHex(rgb) {
  return `#${rgb.map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0")).join("")}`;
}

export function relativeLuminance(hex) {
  const [r, g, b] = toRgb(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(first, second) {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// Interpola em RGB: amount 0 devolve `from`, 1 devolve `to`.
export function mixColors(from, to, amount) {
  const a = toRgb(from);
  const b = toRgb(to);
  return toHex(a.map((channel, index) => channel + (b[index] - channel) * amount));
}

// Preto ou branco, o que tiver mais contraste com o fundo (sempre acima de 4,5:1).
export function readableOn(background) {
  return contrastRatio("#000000", background) >= contrastRatio("#ffffff", background) ? "#000000" : "#ffffff";
}

const worstRatio = (color, backgrounds) => Math.min(...backgrounds.map((background) => contrastRatio(color, background)));

// Empurra `color` para o preto ou o branco (o extremo que dá mais contraste com todos os fundos)
// até atingir `min` com cada um deles. Busca binária: muda o mínimo necessário.
// Se nem o extremo chega lá, devolve o extremo.
export function ensureContrast(color, backgrounds, min) {
  const list = Array.isArray(backgrounds) ? backgrounds : [backgrounds];
  if (worstRatio(color, list) >= min) return normalizeHex(color);
  const target = worstRatio("#000000", list) >= worstRatio("#ffffff", list) ? "#000000" : "#ffffff";
  if (worstRatio(target, list) < min) return target;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2;
    if (worstRatio(mixColors(color, target, middle), list) >= min) high = middle;
    else low = middle;
  }
  // O arredondamento para 8 bits pode deixar a cor um fio abaixo: avança até passar.
  let amount = high;
  let candidate = mixColors(color, target, amount);
  while (worstRatio(candidate, list) < min && amount < 1) {
    amount = Math.min(1, amount + 0.004);
    candidate = mixColors(color, target, amount);
  }
  return candidate;
}
