// Resumo "como corrigir" de cada elemento, em português, a partir das checagens do axe-core
// que falharam. Os textos vêm de data/axe-texts-pt-br.js (fixos, sem template): a tradução do
// axe não é aplicada com axe.configure({ locale }), que compilaria templates com new Function.
// Checagem sem texto fixo em português usa a mensagem que o próprio axe montou (em inglês).
import { AXE_CHECK_TEXTS_PT } from "../data/axe-texts-pt-br.js";

function checkText(check) {
  const texts = AXE_CHECK_TEXTS_PT[check && check.id];
  if (typeof texts === "string") return texts;
  if (texts && typeof texts === "object") return texts[check.key] || texts.default || String(check.message || "");
  return String((check && check.message) || "");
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
