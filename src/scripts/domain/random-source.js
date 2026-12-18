// Fonte de aleatoriedade central dos geradores.
//
// Sem seed, delega para `Math.random` (preservando spies em testes). Com seed,
// usa um PRNG determinístico (mulberry32) para reproduzir exatamente o mesmo
// conjunto de dados — útil em testes de QA e regressão.

let source = null;

function hashSeed(seed) {
  const text = String(seed);
  let hash = 1779033703 ^ text.length;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 3432918353);
    hash = (hash << 13) | (hash >>> 19);
  }
  return () => {
    hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
    hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
    return (hash ^= hash >>> 16) >>> 0;
  };
}

export function createSeededRandom(seed) {
  const nextSeed = hashSeed(seed);
  let state = nextSeed();
  return function seededRandom() {
    state |= 0;
    state = (state + 0x6D2B79F5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function random() {
  return source ? source() : Math.random();
}

export function normalizeSeed(seed) {
  if (seed === undefined || seed === null) return "";
  return String(seed).trim();
}

export function withSeed(seed, callback) {
  const previous = source;
  const normalized = normalizeSeed(seed);
  source = normalized ? createSeededRandom(normalized) : null;
  try {
    return callback();
  } finally {
    source = previous;
  }
}

export function isSeeded() {
  return source !== null;
}

// Usado apenas por testes para garantir isolamento entre casos.
export function resetRandomSource() {
  source = null;
}
