// Medições salvas: Salvar, lista com escolha de duas para comparar, Abrir e Apagar marcadas
// (com o modal de confirmação da extensão). Ficam em chrome.storage.local.
import { MAX_REPORT_BYTES, MAX_SAVED_REPORTS, MAX_TOTAL_REPORT_BYTES } from "../domain/perf-report-store.js";
import { compareReports } from "../domain/perf-compare.js";
import { deletePerfReports, listPerfReports, loadPerfReport, savePerfReport } from "../services/perf-reports-repository.js";
import { renderComparison, renderSavedList } from "./performance-render.js";

// Mesmo conteúdo da política de privacidade, resumido; tests/perf-privacy-texts.test.js confere.
export const SAVE_NOTICE = "Ela fica só neste navegador. Guarda números, endereços sem query, fragmento, usuário e senha, " +
  "e seletores; não guarda textos, trechos de HTML nem o que foi digitado. " +
  "Um nome escrito no endereço ou num id pode não ser reconhecido e continuar, e também códigos curtos ou só com letras " +
  "(token, convite, reserva, placa, número de pedido; curtos são os de até 15 caracteres ou divididos em pedaços curtos): confira antes de compartilhar.";

export function initPerformanceSaved({ root, ctx, confirmDialog }) {
  const $ = (id) => root.querySelector(`#${id}`);
  const els = {
    count: $("perf-saved-count"), list: $("perf-saved-list"), title: $("perf-saved-title"), error: $("perf-saved-error"),
    actions: $("perf-saved-actions"), save: $("perf-save"), saveLabel: $("perf-save-label"), saveStatus: $("perf-save-status"),
    comparison: $("perf-comparison"), compareTitle: $("perf-compare-title"), compare: $("perf-compare-button")
  };
  let index = [];
  let picked = new Set();

  function setIndex(next) {
    index = next;
    picked = new Set([...picked].filter((id) => index.some((entry) => entry.id === id)));
    els.count.textContent = String(index.length);
    els.list.innerHTML = renderSavedList(index, picked);
    els.actions.hidden = !index.length;
  }

  function refresh(callback = () => {}) {
    listPerfReports((error, list) => {
      if (error) ctx.announce("Não deu para ler as medições salvas.");
      else setIndex(list);
      callback();
    });
  }

  function open() {
    els.error.textContent = "";
    ctx.showSaved();
    els.title.focus();
    refresh();
  }

  function tellSaved(message) {
    els.saveStatus.textContent = message;
    els.saveStatus.hidden = false;
    ctx.announce(message);
  }

  function save() {
    const report = ctx.report;
    if (!report) return;
    savePerfReport(report, (error, result) => {
      if (error) {
        tellSaved(`Não deu para salvar a medição: ${error.message}`);
        return;
      }
      setIndex(result.index);
      if (!result.saved) {
        const messages = {
          limit: `Você chegou ao limite de ${MAX_SAVED_REPORTS} medições salvas. Apague uma em Medições salvas para salvar esta.`,
          total: `As medições salvas já ocupam quase ${MAX_TOTAL_REPORT_BYTES / 1024 / 1024} MB, o espaço reservado para elas. Apague uma em Medições salvas para salvar esta.`,
          "too-large": `Esta medição passa de ${MAX_REPORT_BYTES / 1024} KB e não cabe no armazenamento. Exporte em JSON ou HTML.`
        };
        tellSaved(messages[result.reason]);
        return;
      }
      els.saveLabel.textContent = "Salvo";
      tellSaved(`Medição salva (${index.length} de ${MAX_SAVED_REPORTS}). ${SAVE_NOTICE}`);
    });
  }

  // Medição nova, ou a mesma com INP novo: dá para salvar de novo.
  function resetSaveState() {
    els.saveLabel.textContent = "Salvar";
    els.saveStatus.hidden = true;
    els.saveStatus.textContent = "";
  }

  function missing() {
    ctx.announce("Essa medição não foi encontrada. Ela pode ter sido apagada em outra janela.");
    refresh();
  }

  function openReport(id) {
    loadPerfReport(id, (error, report) => {
      if (error || !report) missing();
      else ctx.openSavedReport(report);
    });
  }

  function compare() {
    if (picked.size !== 2) {
      els.error.textContent = "Marque exatamente duas medições.";
      return;
    }
    const [first, second] = picked;
    loadPerfReport(first, (firstError, a) => {
      loadPerfReport(second, (secondError, b) => {
        if (firstError || secondError || !a || !b) {
          missing();
          return;
        }
        els.comparison.innerHTML = renderComparison(compareReports(a, b));
        ctx.showView("compare");
        els.compareTitle.focus();
      });
    });
  }

  async function removePicked() {
    if (!picked.size) {
      els.error.textContent = "Marque as medições que quer apagar.";
      return;
    }
    const ids = [...picked];
    const one = ids.length === 1;
    const confirmed = await confirmDialog({
      title: one ? "Apagar a medição marcada?" : `Apagar ${ids.length} medições?`,
      message: one ? "Ela sai da lista e não pode ser recuperada." : "Elas saem da lista e não podem ser recuperadas.",
      confirmLabel: "Apagar",
      returnFocusTo: els.title
    });
    if (!confirmed) return;
    deletePerfReports(ids, (error, next) => {
      if (error) {
        els.error.textContent = `Não deu para apagar: ${error.message}`;
        return;
      }
      setIndex(next);
      ctx.announce(one ? "Medição apagada." : `${ids.length} medições apagadas.`);
      els.title.focus();
    });
  }

  $("perf-saved-button").addEventListener("click", open);
  $("perf-saved-back").addEventListener("click", () => ctx.leaveSaved());
  $("perf-compare-back").addEventListener("click", () => {
    ctx.showView("saved");
    els.compare.focus();
  });
  els.save.addEventListener("click", save);
  els.compare.addEventListener("click", compare);
  $("perf-delete-button").addEventListener("click", removePicked);
  els.list.addEventListener("change", (event) => {
    const id = event.target.dataset.perfPick;
    if (!id) return;
    if (event.target.checked) picked.add(id);
    else picked.delete(id);
    els.error.textContent = "";
  });
  els.list.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("[data-perf-open]") : null;
    if (button) openReport(button.dataset.perfOpen);
  });

  return { refresh, resetSaveState };
}
