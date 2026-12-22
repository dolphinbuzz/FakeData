// Dispara o download de um conteúdo de texto gerado no popup.
export function downloadFile(content, filename, mimeType) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Salva pelo "Salvar como" do navegador, que informa se a pessoa salvou ou cancelou (o
 * <a download> não informa). Não exige permissão no manifest, só um clique da pessoa.
 * Sem suporte, ou se o navegador recusar a janela, cai no download comum.
 * @returns {Promise<{ outcome: "saved" | "cancelled" | "failed" | "unconfirmed", name?: string }>}
 */
export async function saveFile(content, filename, { mimeType, extension, description }) {
  const fallback = () => {
    downloadFile(content, filename, `${mimeType};charset=utf-8`);
    return { outcome: "unconfirmed" };
  };
  if (typeof window.showSaveFilePicker !== "function") return fallback();

  let handle;
  try {
    handle = await window.showSaveFilePicker({
      suggestedName: filename,
      types: [{ description, accept: { [mimeType]: [extension] } }]
    });
  } catch (error) {
    return error && error.name === "AbortError" ? { outcome: "cancelled" } : fallback();
  }

  let writable;
  try {
    writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
    return { outcome: "saved", name: handle.name };
  } catch {
    // Descarta o arquivo temporário; o erro que importa é o da gravação.
    if (writable) await writable.abort().catch(() => {});
    return { outcome: "failed" };
  }
}
