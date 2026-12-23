// Relatórios de acessibilidade salvos: Salvar, lista (data, página, nível e totais), Abrir e
// Excluir (com o modal de confirmação da extensão). Os dados ficam em chrome.storage.local.
import { MAX_REPORT_BYTES, MAX_SAVED_REPORTS, MAX_TOTAL_REPORT_BYTES, totalSavedBytes } from "../domain/a11y-report-store.js";
import { formatAnalyzedAt, reportWarnings } from "../domain/a11y-report.js";
import { deleteReport, listSavedReports, loadReport, saveReport } from "../services/a11y-reports-repository.js";
import { renderSavedList } from "./accessibility-render.js";

// O mesmo conteúdo da política de privacidade (PRIVACY_POLICY.md e privacy.html), resumido;
// tests/a11y-privacy-texts.test.js confere que os três dizem a mesma coisa.
export const SAVE_NOTICE = "Ele fica só neste navegador. Os valores dos campos lidos na hora da análise viram *** onde são reconhecidos, " +
  "mas o relatório guarda textos da página analisada, inclusive quando repetem o que foi digitado em outro formato, " +
  "áreas de texto livre, valores mostrados por componentes da página e estados como marcado e selecionado. " +
  "Confira o relatório antes de compartilhar.";

export function initAccessibilitySaved({ root, ctx, confirmDialog }) {
  const $ = (id) => root.querySelector(`#${id}`);
  const els = {
    button: $("a11y-saved-button"), count: $("a11y-saved-count"), list: $("a11y-saved-list"), note: $("a11y-saved-note"),
    title: $("a11y-saved-title"), back: $("a11y-saved-back"), save: $("a11y-save"), close: $("a11y-close-saved"),
    saveStatus: $("a11y-save-status")
  };
  let index = [];

  function updateCount() {
    els.count.textContent = String(index.length);
  }

  function renderList() {
    els.list.innerHTML = renderSavedList(index);
    const full = index.length >= MAX_SAVED_REPORTS;
    const usedKb = Math.round(totalSavedBytes(index) / 1024);
    const totalMb = MAX_TOTAL_REPORT_BYTES / (1024 * 1024);
    const nearTotal = totalSavedBytes(index) > MAX_TOTAL_REPORT_BYTES - MAX_REPORT_BYTES;
    els.note.textContent = `${index.length} de ${MAX_SAVED_REPORTS} relatórios, ${usedKb} KB de ${totalMb} MB. Ficam só neste navegador e guardam trechos das páginas analisadas.` +
      (full ? " Você chegou ao limite: exclua um para salvar outro." : nearTotal ? " O espaço está quase no fim: talvez seja preciso excluir um para salvar outro." : "");
  }

  function refresh(callback = () => {}) {
    listSavedReports((error, list) => {
      index = list;
      updateCount();
      if (error) ctx.announce("Não deu para ler os relatórios salvos.");
      if (!root.querySelector("#a11y-saved").hidden) renderList();
      callback();
    });
  }

  function open() {
    ctx.showSavedList();
    renderList();
    els.title.focus();
    refresh();
  }

  // Resultado de Salvar fica visível embaixo da barra (e é anunciado pela região viva).
  function tellSaved(message) {
    els.saveStatus.textContent = message;
    els.saveStatus.hidden = false;
    ctx.announce(message);
  }

  function save() {
    if (!ctx.report) return;
    saveReport(ctx.report, ctx.view(), (error, result) => {
      if (error) {
        tellSaved(`Não deu para salvar o relatório: ${error.message}`);
        return;
      }
      index = result.index;
      updateCount();
      if (!result.saved) {
        const messages = {
          limit: `Você chegou ao limite de ${MAX_SAVED_REPORTS} relatórios salvos. Exclua um em Relatórios salvos para salvar este.`,
          total: `Os relatórios salvos já ocupam quase ${MAX_TOTAL_REPORT_BYTES / (1024 * 1024)} MB, o espaço reservado para eles. Exclua um em Relatórios salvos para salvar este.`,
          "too-large": `Este relatório passa de ${Math.round(MAX_REPORT_BYTES / 1024)} KB e não cabe no armazenamento. Exporte em JSON ou HTML.`
        };
        tellSaved(messages[result.reason] || messages["too-large"]);
        return;
      }
      const full = index.length >= MAX_SAVED_REPORTS;
      const warnings = reportWarnings(ctx.report).map((warning) => ` ${warning}`).join("");
      tellSaved(`Relatório salvo (${index.length} de ${MAX_SAVED_REPORTS}). ${SAVE_NOTICE}${warnings}${full ? " Você chegou ao limite: para salvar outro, exclua um." : ""}`);
    });
  }

  function openSaved(id) {
    loadReport(id, (error, report) => {
      if (error || !report) {
        ctx.announce("Esse relatório não foi encontrado. Ele pode ter sido excluído em outra janela.");
        refresh();
        return;
      }
      ctx.openSavedReport(report);
    });
  }

  async function remove(id) {
    const entry = index.find((item) => item.id === id);
    if (!entry) return;
    const confirmed = await confirmDialog({
      title: "Excluir relatório?",
      message: `O relatório de ${entry.title || entry.url}, de ${formatAnalyzedAt(entry.analyzedAt)}, sai da lista e não pode ser recuperado.`,
      confirmLabel: "Excluir",
      returnFocusTo: els.title
    });
    if (!confirmed) return;
    const position = index.indexOf(entry);
    deleteReport(id, (error, next) => {
      if (error) {
        ctx.announce(`Não deu para excluir o relatório: ${error.message}`);
        return;
      }
      index = next;
      updateCount();
      renderList();
      if (ctx.reportSource === "saved" && ctx.report && ctx.report.id === id) ctx.closeSavedReport({ silent: true });
      ctx.announce("Relatório excluído.");
      // O foco vai para o próximo item (ou o anterior); sem itens, para o título.
      const buttons = [...els.list.querySelectorAll("[data-a11y-open-saved]")];
      const target = buttons[Math.min(position, buttons.length - 1)] || els.title;
      target.focus();
    });
  }

  els.button.addEventListener("click", open);
  els.back.addEventListener("click", () => ctx.leaveSavedList());
  els.save.addEventListener("click", save);
  els.close.addEventListener("click", () => ctx.closeSavedReport());
  els.list.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const openButton = target.closest("[data-a11y-open-saved]");
    if (openButton) {
      openSaved(openButton.dataset.a11yOpenSaved);
      return;
    }
    const deleteButton = target.closest("[data-a11y-delete-saved]");
    if (deleteButton) remove(deleteButton.dataset.a11yDeleteSaved);
  });

  return {
    refresh,
    save,
    // Relatório novo ou outro relatório aberto: o aviso de Salvar anterior some.
    clearStatus() {
      els.saveStatus.hidden = true;
      els.saveStatus.textContent = "";
    }
  };
}
