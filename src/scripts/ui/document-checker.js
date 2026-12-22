// "Conferir documento" (aba Gerar dados): valida, detecta o tipo e copia com ou sem máscara.
// O usuário cola documentos reais aqui. Por isso: nada vai para rede, storage, histórico ou
// console; o texto é inserido só com textContent; e o campo é limpo ao sair do painel.
import {
  DOCUMENT_TYPE_LABELS,
  DOCUMENT_TYPE_ORDER,
  analyzeDocument,
  describeDocumentCheck,
  formatDocument,
  unformatDocument
} from "../domain/document-check.js";

const AUTO = "auto";

function capitalize(text) {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

export function initDocumentChecker({ refs, copyText }) {
  const { panel, input, typeSelect, result, message, detail, copyMaskedButton, copyRawButton } = refs;
  if (!input || !typeSelect || !result) return { clear: () => {} };

  DOCUMENT_TYPE_ORDER.forEach((type) => {
    const option = document.createElement("option");
    option.value = type;
    option.textContent = capitalize(DOCUMENT_TYPE_LABELS[type]);
    typeSelect.append(option);
  });

  // Tipo usado na cópia com máscara; null quando nenhum tipo foi reconhecido.
  let activeType = null;

  function render() {
    const analysis = analyzeDocument(input.value, typeSelect.value || AUTO);
    const description = describeDocumentCheck(analysis);
    activeType = analysis.activeType;
    result.dataset.tone = description.tone;
    message.textContent = description.message;
    detail.textContent = description.detail;
    detail.hidden = !description.detail;
    copyRawButton.disabled = !unformatDocument(activeType, input.value);
    copyMaskedButton.disabled = !activeType || formatDocument(activeType, input.value) === null;
  }

  function clear() {
    input.value = "";
    typeSelect.value = AUTO;
    render();
  }

  // Durante o aviso "✓" do copyText, copia sem reiniciar o aviso: o copyText guarda o HTML
  // atual como rótulo original, e um segundo clique deixaria o botão preso no "✓".
  function copy(value, button) {
    if (!value) return;
    if (button.classList.contains("copied")) {
      navigator.clipboard.writeText(value).catch(() => {});
      return;
    }
    copyText(value, button);
  }

  input.addEventListener("input", render);
  typeSelect.addEventListener("change", render);
  copyMaskedButton.addEventListener("click", () => {
    copy(activeType ? formatDocument(activeType, input.value) : null, copyMaskedButton);
  });
  copyRawButton.addEventListener("click", () => {
    copy(unformatDocument(activeType, input.value), copyRawButton);
  });

  // Sair do painel (trocar de aba, por clique ou atalho) apaga o documento da tela.
  if (panel && typeof MutationObserver === "function") {
    new MutationObserver(() => {
      if (panel.hidden) clear();
    }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  }

  render();
  return { clear };
}
