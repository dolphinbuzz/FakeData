import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve("src/styles/popup.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// Percorre o CSS e devolve cada regra com o seletor, as declarações e as at-rules em volta.
function rules(source) {
  const out = [];
  const stack = [];
  let buffer = "";
  for (const char of source) {
    if (char === "{") {
      stack.push(buffer.trim());
      buffer = "";
    } else if (char === "}") {
      const prelude = stack.pop();
      if (prelude !== undefined && !prelude.startsWith("@")) {
        out.push({ selector: prelude, body: buffer, context: stack.filter((p) => p.startsWith("@")) });
      }
      buffer = "";
    } else {
      buffer += char;
    }
  }
  return out;
}

// O botão cresce quando a regra dá flex-grow maior que zero (flex: 1 ..., flex-grow: 1).
function grows(body) {
  const flex = body.match(/(?:^|;)\s*flex\s*:\s*([^;]+)/);
  if (flex) {
    const first = flex[1].trim().split(/\s+/)[0];
    if (first === "auto") return true;
    if (!Number.isNaN(Number(first)) && Number(first) > 0) return true;
  }
  const grow = body.match(/(?:^|;)\s*flex-grow\s*:\s*([\d.]+)/);
  return Boolean(grow && Number(grow[1]) > 0);
}

describe("barra de ações - largura do Preencher todos", () => {
  it("o botão principal só cresce para ocupar a barra em larguras estreitas (até 440 px)", () => {
    const growing = rules(css).filter((rule) => /\.bar-button\.primary\b/.test(rule.selector) && grows(rule.body));
    for (const rule of growing) {
      const narrow = rule.context.some((at) => {
        const max = at.match(/^@media[^{]*max-width\s*:\s*(\d+)px/);
        return max && Number(max[1]) <= 440;
      });
      expect(narrow, `regra que estica o botão fora de largura estreita: ${rule.selector}`).toBe(true);
    }
  });

  it("com texto Grande ou Maior, o botão continua podendo ocupar a linha no painel estreito (até 360 px)", () => {
    const narrowLargeText = rules(css).some(
      (rule) =>
        /data-text-size="large"/.test(rule.selector) &&
        /\.bar-button\.primary\b/.test(rule.selector) &&
        grows(rule.body) &&
        rule.context.some((at) => /max-width\s*:\s*360px/.test(at))
    );
    expect(narrowLargeText).toBe(true);
  });
});
