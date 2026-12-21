// Lê um ZIP "stored" (sem compressão) como o de createZip(): entradas locais, diretório
// central e fim do diretório, conferindo a contagem. Devolve nome, CRC, dados e flags.
import { expect } from "vitest";

export function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries = [];
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const crc = view.getUint32(offset + 14, true);
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extraLength;
    const data = bytes.subarray(start, start + size);
    entries.push({ name, crc, data, flags, method });
    offset = start + size;
  }
  const centralCount = [];
  while (view.getUint32(offset, true) === 0x02014b50) {
    const nameLength = view.getUint16(offset + 28, true);
    const extra = view.getUint16(offset + 30, true);
    const comment = view.getUint16(offset + 32, true);
    centralCount.push(view.getUint32(offset + 42, true));
    offset += 46 + nameLength + extra + comment;
  }
  expect(view.getUint32(offset, true)).toBe(0x06054b50);
  expect(view.getUint16(offset + 10, true)).toBe(entries.length);
  return { entries, localOffsets: centralCount };
}

// Conteúdo de texto de cada entrada, por nome.
export function readZipText(bytes) {
  const decoder = new TextDecoder();
  return Object.fromEntries(readZip(bytes).entries.map((entry) => [entry.name, decoder.decode(entry.data)]));
}

// Leitura como a de um descompactador: parte do registro de fim do diretório central,
// segue cada entrada até o cabeçalho local e confere CRC32 e tamanhos. Falha se o
// arquivo estiver inconsistente (usado por zip.test.js e selector-export.test.js).
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function fail(message) {
  throw new Error(`ZIP inválido: ${message}`);
}

/**
 * @returns {{ entries: Array<{ name, data, text, crc, method, flags, time, day, localOffset }>, text: (name) => string }}
 */
export function readZipArchive(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const endOffset = bytes.length - 22;
  if (endOffset < 0 || view.getUint32(endOffset, true) !== 0x06054b50) fail("sem registro de fim do diretório central");
  const count = view.getUint16(endOffset + 10, true);
  if (view.getUint16(endOffset + 8, true) !== count) fail("contagem de entradas divergente");
  const centralSize = view.getUint32(endOffset + 12, true);
  const centralStart = view.getUint32(endOffset + 16, true);
  if (centralStart + centralSize !== endOffset) fail("diretório central fora do lugar");

  const entries = [];
  let offset = centralStart;
  for (let index = 0; index < count; index += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) fail(`entrada ${index} do diretório central sem assinatura`);
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const time = view.getUint16(offset + 12, true);
    const day = view.getUint16(offset + 14, true);
    const crc = view.getUint32(offset + 16, true);
    const compressed = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extra = view.getUint16(offset + 30, true);
    const comment = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));

    if (view.getUint32(localOffset, true) !== 0x04034b50) fail(`cabeçalho local de ${name} ausente`);
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtra = view.getUint16(localOffset + 28, true);
    const localName = decoder.decode(bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength));
    if (localName !== name) fail(`nome local diferente do central (${localName} / ${name})`);
    if (view.getUint32(localOffset + 14, true) !== crc) fail(`CRC local diferente do central em ${name}`);
    const start = localOffset + 30 + localNameLength + localExtra;
    const data = bytes.subarray(start, start + compressed);
    if (method !== 0 || compressed !== size) fail(`${name} não está "stored"`);
    if (crc32(data) !== crc) fail(`CRC32 incorreto em ${name}`);

    entries.push({ name, data, text: decoder.decode(data), crc, method, flags, time, day, localOffset });
    offset += 46 + nameLength + extra + comment;
  }
  return {
    entries,
    text(name) {
      const entry = entries.find((item) => item.name === name);
      if (!entry) fail(`arquivo ${name} não encontrado`);
      return entry.text;
    }
  };
}
