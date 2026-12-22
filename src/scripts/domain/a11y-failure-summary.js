// Resumo "como corrigir" de cada elemento, em português, a partir das checagens do axe-core
// que falharam. Os textos vêm de data/axe-texts-pt-br.js (fixos, sem template): a tradução do
// axe não é aplicada com axe.configure({ locale }), que compilaria templates com new Function.
// Checagem sem texto fixo em português ganha uma frase genérica com o id: a mensagem montada
// pelo axe não é usada, porque pode embutir valores de atributos da página.
import { AXE_CHECK_TEXTS_PT } from "../data/axe-texts-pt-br.js";

function checkText(check) {
  const id = String((check && check.id) || "");
  const texts = AXE_CHECK_TEXTS_PT[id];
  const generic = id ? `A checagem ${id} do axe-core falhou.` : "";
  if (typeof texts === "string") return texts;
  if (texts && typeof texts === "object") return texts[check.key] || texts.default || generic;
  return generic;
}

function section(header, checks) {
  const lines = (Array.isArray(checks) ? checks : []).map(checkText).filter(Boolean);
  return lines.length ? [header, ...lines.map((line) => `  ${line}`)] : [];
}

export function failureSummaryPt(checks) {
  if (!checks) return "";
  return [
    ...section("Corrija pelo menos um destes pontos:", checks.any),
    ...section("Corrija todos estes pontos:", checks.all)
  ].join("\n");
}
