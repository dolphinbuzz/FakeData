// Aviso "✓" dos botões de copiar. O conteúdo original é guardado uma vez por aviso, e não a
// cada clique: um segundo clique só reinicia o tempo, sem tomar o "✓" como original.
export const COPY_NOTICE_MS = 1200;

// botão -> { mark, content, timer }. WeakMap: botão removido da tela não fica retido depois do aviso.
const activeNotices = new WeakMap();

// O conteúdo do botão pode ter sido trocado por outro código durante o aviso.
function isShowingMark(button, notice) {
  return button.childNodes.length === 1 && button.firstChild === notice.mark;
}

/** Tira o aviso e devolve o conteúdo original; sem aviso ativo, não faz nada. */
export function clearCopied(button) {
  const notice = activeNotices.get(button);
  if (!notice) return;
  clearTimeout(notice.timer);
  activeNotices.delete(button);
  if (isShowingMark(button, notice)) button.replaceChildren(...notice.content);
  button.classList.remove("copied");
}

/** Mostra o "✓" por COPY_NOTICE_MS a partir desta chamada. */
export function showCopied(button) {
  clearCopied(button);
  // Guarda os nós (não só o texto) para devolver também o ícone SVG.
  const notice = { mark: document.createTextNode("✓"), content: [...button.childNodes] };
  button.replaceChildren(notice.mark);
  button.classList.add("copied");
  notice.timer = setTimeout(() => clearCopied(button), COPY_NOTICE_MS);
  activeNotices.set(button, notice);
}
