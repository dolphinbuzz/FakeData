import { nextTick } from "./app-loader.js";

// Modal de confirmação da extensão (#confirm-modal), que substitui o window.confirm.

export function confirmModal() {
  return document.querySelector("#confirm-modal");
}

export function isConfirmOpen() {
  const modal = confirmModal();
  return Boolean(modal) && !modal.hidden;
}

// Responde ao modal aberto: true clica em Excluir, false em Cancelar. Falha se o modal não
// estiver aberto, para o teste não passar sem a confirmação ter sido pedida.
export async function answerConfirm(accept) {
  if (!isConfirmOpen()) throw new Error("O modal de confirmação não está aberto.");
  document.querySelector(accept ? "#confirm-modal-confirm" : "#confirm-modal-cancel").click();
  await nextTick();
}

// Título e mensagem mostrados no modal aberto.
export function confirmTexts() {
  return {
    title: document.querySelector("#confirm-modal-title").textContent,
    message: document.querySelector("#confirm-modal-message").textContent
  };
}
