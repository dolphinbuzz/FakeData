// Último formato usado em "Exportar como" e "Copiar como" (Editar seletores), em
// chrome.storage.local. Falha de leitura ou gravação não atrapalha a exportação.
export const EXPORT_FORMAT_KEY = "fakedata-export-format";

export function readExportFormat(callback) {
  chrome.storage.local.get({ [EXPORT_FORMAT_KEY]: "" }, (result) => {
    if (chrome.runtime && chrome.runtime.lastError) {
      callback("");
      return;
    }
    callback(typeof result[EXPORT_FORMAT_KEY] === "string" ? result[EXPORT_FORMAT_KEY] : "");
  });
}

export function writeExportFormat(format, callback = () => {}) {
  chrome.storage.local.set({ [EXPORT_FORMAT_KEY]: format }, () => {
    callback(!(chrome.runtime && chrome.runtime.lastError));
  });
}
