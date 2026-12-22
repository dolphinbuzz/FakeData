// Menu de ações aberto por um botão (⋯): abre e fecha pelo botão, fecha com Escape,
// com clique fora ou depois de escolher um item, e navega pelos itens com as setas, Home e End.
// Itens de opção (menuitemradio/menuitemcheckbox, como no menu Aparência) não fecham o menu:
// a pessoa vê a mudança na hora e pode ajustar outra opção.
// `initialFocus` (opcional) devolve o item que recebe o foco ao abrir (ex.: o último formato usado).
// `keepInViewport` (opcional): menu que abre para a direita do botão passa a abrir para a
// esquerda (classe opens-left) quando passaria da borda da janela.
export function initActionMenu(button, menu, { initialFocus, keepInViewport = false } = {}) {
  if (!button || !menu) return { open() {}, close() {} };

  const visibleItems = () => [...menu.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]')]
    .filter((item) => !item.hidden && !item.disabled);

  function onDocumentClick(event) {
    if (button.contains(event.target) || menu.contains(event.target)) return;
    close();
  }

  function open() {
    menu.hidden = false;
    if (keepInViewport) {
      menu.classList.remove("opens-left");
      if (menu.getBoundingClientRect().right > document.documentElement.clientWidth) menu.classList.add("opens-left");
    }
    button.setAttribute("aria-expanded", "true");
    document.addEventListener("click", onDocumentClick, true);
    const items = visibleItems();
    const preferred = initialFocus ? initialFocus() : null;
    const target = preferred && items.includes(preferred) ? preferred : items[0];
    if (target) target.focus();
  }

  function close({ restoreFocus = false } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", onDocumentClick, true);
    if (restoreFocus) button.focus();
  }

  button.addEventListener("click", () => {
    if (menu.hidden) open();
    else close();
  });

  // O listener do item (registrado pelo módulo dono da ação) roda antes deste, na fase de bolha.
  menu.addEventListener("click", (event) => {
    if (event.target.closest('[role="menuitem"]')) close();
  });

  menu.addEventListener("keydown", (event) => {
    const items = visibleItems();
    const index = items.indexOf(document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      close({ restoreFocus: true });
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!items.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(index + step + items.length) % items.length].focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      if (items.length) items[event.key === "Home" ? 0 : items.length - 1].focus();
    } else if (event.key === "Tab") {
      close();
    }
  });

  return { open, close };
}

// Painel "Opções de preenchimento", aberto pelo item do menu Mais.
export function initFillOptionsPanel({ openButton, closeButton, panel, returnFocusTo, shortcuts = [] }) {
  if (!panel) return;
  // Abre o painel e leva o foco ao controle pedido (abrindo o bloco recolhível que o contém).
  function openAt(target) {
    panel.hidden = false;
    const details = target && target.closest("details");
    if (details) details.open = true;
    const focusTarget = target || panel.querySelector("select, input, textarea, summary");
    if (!focusTarget) return;
    focusTarget.focus();
    if (target && typeof target.scrollIntoView === "function") target.scrollIntoView({ block: "nearest" });
  }
  if (openButton) openButton.addEventListener("click", () => openAt(null));
  // Itens do menu ⋯ que vão direto a uma parte do painel (nenhum no momento; mantido para uso futuro).
  shortcuts.forEach(({ button, target }) => {
    if (button && target) button.addEventListener("click", () => openAt(target));
  });
  if (closeButton) {
    closeButton.addEventListener("click", () => {
      panel.hidden = true;
      if (returnFocusTo) returnFocusTo.focus();
    });
  }
}
