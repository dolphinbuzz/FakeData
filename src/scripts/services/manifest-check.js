// O Chrome lê o código de src/ do disco a cada abertura, mas só relê o manifest.json quando a
// extensão é recarregada. "debugger" é permissão obrigatória: sem chrome.debugger, o manifest em
// uso é anterior a ela, e os arquivos novos de web_accessible_resources também não estão liberados.
export function isManifestOutdated() {
  return !chrome.debugger;
}
