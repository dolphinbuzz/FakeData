// Leitura do Java gerado como o javac faz, sem depender do javac: primeiro a tradução de
// \uXXXX (JLS 3.3, antes de qualquer análise, inclusive em comentários e strings), depois um
// léxico mínimo de comentários de linha e literais de string. Lança erro em string sem fim,
// escape inválido ou comentário de bloco.

export function translateJavaUnicode(source) {
  return source.replace(/(\\+)u+([0-9a-fA-F]{4})/g, (match, slashes, hex) =>
    slashes.length % 2 === 1 ? `${slashes.slice(1)}${String.fromCharCode(parseInt(hex, 16))}` : match);
}

function decodeEscape(code) {
  if (/^[0-7]+$/.test(code)) return String.fromCharCode(parseInt(code, 8));
  const simple = { n: "\n", t: "\t", b: "\b", f: "\f", r: "\r", s: " ", '"': '"', "'": "'", "\\": "\\" }[code];
  if (simple === undefined) throw new Error(`escape inválido em Java: \\${code}`);
  return simple;
}

/** @returns {{ strings: string[], comments: string[], code: string }} */
export function scanJava(source) {
  const text = translateJavaUnicode(source);
  const strings = [];
  const comments = [];
  let code = "";
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === "/" && text[index + 1] === "*") throw new Error("comentário de bloco no Java gerado");
    if (char === "/" && text[index + 1] === "/") {
      const end = text.indexOf("\n", index);
      const stop = end === -1 ? text.length : end;
      comments.push(text.slice(index + 2, stop));
      index = stop;
      continue;
    }
    if (char === "'") throw new Error("literal de caractere inesperado no Java gerado");
    if (char === '"') {
      let value = "";
      index += 1;
      for (;;) {
        const current = text[index];
        if (current === undefined || current === "\n" || current === "\r") throw new Error("string Java sem fim na linha");
        if (current === '"') break;
        if (current === "\\") {
          const octal = /^[0-7]{1,3}/.exec(text.slice(index + 1, index + 4));
          const escape = octal ? octal[0] : text[index + 1];
          value += decodeEscape(escape);
          index += 1 + escape.length;
          continue;
        }
        value += current;
        index += 1;
      }
      strings.push(value);
      code += '""';
      index += 1;
      continue;
    }
    code += char;
    index += 1;
  }
  return { strings, comments, code };
}
