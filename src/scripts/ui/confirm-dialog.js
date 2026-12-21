// Modal de confirmação da própria extensão, no lugar do window.confirm do navegador.
// Um único #confirm-modal no popup.html, reaproveitado por todas as exclusões.
// createConfirmDialog(modal) devolve confirmDialog({ title, message, confirmLabel,
// cancelLabel, danger, returnFocusTo }), que resolve true (confirmou) ou false.
// Todo texto entra por textContent: nomes vindos do storage nunca viram HTML.

// O elemento que abriu o modal só recebe o foco de volta se ainda estiver na tela.
function canReceiveFocus(element) {
  return Boolean(element) && element.isConnected && typeof element.focus === "function" &&
    !element.disabled && !element.closest("[hidden]");
}

export function createConfirmDialog(modal) {
  if (!modal) return () => Promise.resolve(false);
  const dialog = modal.querySelector("[role='alertdialog']");
  const title = modal.querySelector("#confirm-modal-title");
  const message = modal.querySelector("#confirm-modal-message");
  const cancelButton = modal.querySelector("#confirm-modal-cancel");
  const confirmButton = modal.querySelector("#confirm-modal-confirm");
  const backdrop = modal.querySelector("[data-confirm-modal-close]");
  // Pedido em andamento: { resolve, opener, returnFocusTo }. Só um por vez.
  let pending = null;

  function close(result) {
    if (!pending) return;
    const { resolve, opener, returnFocusTo } = pending;
    pending = null;
    modal.hidden = true;
    // Volta ao elemento que abriu; se ele sumiu ou ficou escondido (item de menu fechado),
    // usa o alternativo. Quem chamou ainda pode mover o foco depois de excluir.
    const target = canReceiveFocus(opener) ? opener : returnFocusTo;
    if (canReceiveFocus(target)) target.focus();
    resolve(result);
  }

  // Esc cancela; Tab e Shift+Tab ficam entre Cancelar e Excluir.
  function onKeydown(event) {
    if (!pending) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(false);
      return;
    }
    if (event.key !== "Tab") return;
    const first = cancelButton;
    const last = confirmButton;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    } else if (!dialog.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    }
  }

  cancelButton.addEventListener("click", () => close(false));
  confirmButton.addEventListener("click", () => close(true));
  if (backdrop) backdrop.addEventListener("click", () => close(false));
  modal.addEventListener("keydown", onKeydown);

  return function confirmDialog({
    title: titleText = "",
    message: messageText = "",
    confirmLabel = "Excluir",
    cancelLabel = "Cancelar",
    danger = true,
    returnFocusTo = null
  } = {}) {
    // Não empilha: com um modal aberto, o pedido novo é recusado na hora.
    if (pending) return Promise.resolve(false);
    title.textContent = titleText;
    message.textContent = messageText;
    cancelButton.textContent = cancelLabel;
    confirmButton.textContent = confirmLabel;
    confirmButton.classList.toggle("is-danger", Boolean(danger));
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null;
    return new Promise((resolve) => {
      pending = { resolve, opener, returnFocusTo };
      modal.hidden = false;
      // Ação destrutiva: o foco começa em Cancelar, para Enter não excluir sem querer.
      cancelButton.focus();
    });
  };
}
