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
