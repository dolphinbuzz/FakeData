// Exportação e importação dos perfis de mapeamento da página em arquivo JSON.
import { mergeProfiles, parseProfilesFile, serializeProfiles } from "../domain/profiles-file.js";
import { downloadFile } from "./download.js";

/**
 * @param {object} deps
 * @param {object} deps.state store do app (usa activeBaseUrl)
 * @param {(baseUrl: string, cb: (profiles: object[]) => void) => void} deps.readProfiles
 * @param {(profiles: object[]) => void} deps.updateSavedProfiles
 * @param {(baseUrl: string, profiles: object[], cb: () => void) => void} [deps.writeProfiles]
 * @param {(message: string) => void} deps.setStatus
 */
export function createProfilesTransfer({ state, readProfiles, updateSavedProfiles, writeProfiles, setStatus }) {
  function exportProfilesFile() {
    if (!state.activeBaseUrl) {
      setStatus("Abra uma página para exportar os mapeamentos salvos.");
      return;
    }
    readProfiles(state.activeBaseUrl, (profiles) => {
      if (!profiles.length) {
        setStatus("Nenhum mapeamento salvo para exportar.");
        return;
      }
      const carimbo = new Date().toISOString().replace(/[:.]/g, "-");
      downloadFile(serializeProfiles(profiles), `fakedata-perfis-${carimbo}.json`, "application/json;charset=utf-8");
      setStatus(`${profiles.length} perfil(is) exportado(s).`);
    });
  }

  function importProfilesFile(file) {
    if (!file) return;
    if (!state.activeBaseUrl) {
      setStatus("Abra uma página para importar os mapeamentos.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      let imported;
      try {
        imported = parseProfilesFile(String(reader.result || ""));
      } catch (error) {
        setStatus(error.message);
        return;
      }
      readProfiles(state.activeBaseUrl, (existentes) => {
        const merged = mergeProfiles(existentes, imported);
        const finalizar = () => {
          updateSavedProfiles(merged);
          setStatus(`${imported.length} perfil(is) importado(s).`);
        };
        if (typeof writeProfiles === "function") writeProfiles(state.activeBaseUrl, merged, finalizar);
        else finalizar();
      });
    };
    reader.onerror = () => {
      setStatus("Não foi possível ler o arquivo de perfis.");
    };
    reader.readAsText(file);
  }

  return { exportProfilesFile, importProfilesFile };
}
