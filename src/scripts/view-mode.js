// Marca o modo de exibição (popup, painel lateral ou aba) antes da primeira pintura,
// para o CSS saber se a largura é fixa (popup) ou acompanha a janela.
(function applyViewMode() {
  const view = new URLSearchParams(window.location.search).get("view");
  document.documentElement.dataset.view = view === "sidepanel" || view === "tab" ? view : "popup";
})();
