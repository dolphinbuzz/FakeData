// "Exportar tema" e "Importar tema" do menu Aparência: arquivo local para compartilhar o tema
// personalizado entre pessoas, separado da exportação de mapeamentos. Nada sai da máquina:
// download por Blob e leitura por FileReader, sem rede.
import { THEME_FILE_MAX_BYTES, exportableTheme, parseThemeFile, serializeTheme, themeFileName } from "../domain/theme-file.js";
import { downloadFile } from "./download.js";

const MIME = "application/json;charset=utf-8";
const READ_ERROR = "não foi possível ler o arquivo.";
const TOO_LARGE = "O arquivo passa de 4 KB: um tema tem bem menos que isso.";

export function initThemeTransfer({ refs, controller, openImportPreview }) {
  const { exportButton, importButton, input, status, statusText, statusClose, live, returnFocusTo } = refs;
  if (!exportButton || !importButton || !input || !status) return { exportTheme() {}, importFile() {} };

  // Aviso visível abaixo do cabeçalho + anúncio pela região viva (textContent: o nome do tema
  // pode ter vindo de arquivo de outra pessoa).
  function showStatus(message, { error = false } = {}) {
    statusText.textContent = message;
    status.classList.toggle("is-error", error);
    status.hidden = false;
    if (live) live.textContent = message;
  }

  function hideStatus() {
    status.hidden = true;
    statusText.textContent = "";
    if (live) live.textContent = "";
  }

  const reject = (reason) => showStatus(`Tema não importado: ${reason}`, { error: true });

  function exportTheme() {
    const appearance = controller.get();
    const theme = exportableTheme(appearance, controller.getMedia());
    const filename = themeFileName(theme.name);
    downloadFile(serializeTheme(theme), filename, MIME);
    // O download por <a download> não devolve resultado: a pessoa pode cancelar o "Salvar como"
    // ou o navegador pode bloquear. Por isso o aviso diz que o download começou, não que o
    // arquivo foi salvo (confirmar exigiria a permissão chrome.downloads).
    const isCustom = appearance.theme === "custom" && appearance.custom;
    showStatus(isCustom
      ? `Download de ${filename} iniciado (tema “${theme.name}”). Confira a pasta de downloads.`
      : `Download de ${filename} iniciado, com as cores de ${theme.name} como tema personalizado. Confira a pasta de downloads.`);
  }

  function preview(content) {
    let custom;
    try {
      custom = parseThemeFile(content);
    } catch (error) {
      reject(error.message);
      return;
    }
    hideStatus();
    openImportPreview(custom, {
      onApplied: (applied) => showStatus(`Tema “${applied.name || custom.name}” aplicado.`)
    });
  }

  function importFile(file) {
    if (!file) return;
    // Barra arquivo grande antes de ler: o tamanho vem do sistema de arquivos.
    if (file.size > THEME_FILE_MAX_BYTES) {
      reject(TOO_LARGE);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => preview(String(reader.result || ""));
    reader.onerror = () => reject(READ_ERROR);
    reader.readAsText(file);
  }

  exportButton.addEventListener("click", exportTheme);
  importButton.addEventListener("click", () => {
    // Uma ação nova começa: o aviso da anterior (ex.: o download) não pode parecer resultado dela.
    hideStatus();
    input.click();
  });
  input.addEventListener("change", () => {
    const [file] = input.files || [];
    // Limpa o campo para que o mesmo arquivo possa ser escolhido de novo.
    input.value = "";
    importFile(file);
  });
  if (statusClose) {
    statusClose.addEventListener("click", () => {
      hideStatus();
      // O botão some com o aviso: o foco não pode ficar num elemento oculto.
      if (returnFocusTo) returnFocusTo.focus();
    });
  }

  return { exportTheme, importFile };
}
