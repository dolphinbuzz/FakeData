// Exportação e importação de perfis de mapeamento em arquivo JSON.
import { sanitizeProfiles } from "./profile-credentials.js";

const FILE_VERSION = 1;

function validarPerfil(profile, index) {
  if (!profile || typeof profile !== "object") {
    throw new TypeError(`Perfil ${index + 1}: formato inválido.`);
  }
  if (!profile.name || typeof profile.name !== "string") {
    throw new TypeError(`Perfil ${index + 1}: informe um nome.`);
  }
  if (!profile.pageUrl || typeof profile.pageUrl !== "string") {
    throw new TypeError(`Perfil ${index + 1}: informe a URL da página.`);
  }
  if (!Array.isArray(profile.fields)) {
    throw new TypeError(`Perfil ${index + 1}: informe a lista de campos.`);
  }
  return {
    ...profile,
    id: profile.id || `perfil-${index + 1}`,
    fields: profile.fields.map((field) => ({
      ...field,
      label: field && field.label ? String(field.label) : "Campo",
      selector: field && typeof field.selector === "string" ? field.selector : "",
      dataType: field && field.dataType ? field.dataType : "text"
    }))
  };
}

export function serializeProfiles(profiles, { exportedAt = new Date().toISOString() } = {}) {
  if (!Array.isArray(profiles)) throw new TypeError("Os perfis devem ser uma lista.");
  return JSON.stringify({
    version: FILE_VERSION,
    exportedAt,
    // Sem usuário e senha na URL, mesmo que a limpeza do storage ainda não tenha gravado.
    profiles: sanitizeProfiles(profiles.map(validarPerfil))
  }, null, 2);
}

export function parseProfilesFile(content) {
  let parsed;
  try {
    parsed = JSON.parse(String(content || ""));
  } catch {
    throw new SyntaxError("Arquivo de perfis inválido: JSON malformado.");
  }
  const lista = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.profiles) ? parsed.profiles : null;
  if (!lista) throw new TypeError("Arquivo de perfis inválido: lista de perfis ausente.");
  return sanitizeProfiles(lista.map(validarPerfil));
}

export function mergeProfiles(existing, imported) {
  const atuais = Array.isArray(existing) ? existing : [];
  const resultado = atuais.slice();
  const usados = new Set(atuais.map((profile) => profile.id));
  (imported || []).forEach((profile) => {
    let id = profile.id;
    let sufixo = 1;
    while (usados.has(id)) {
      id = `${profile.id}-importado-${sufixo}`;
      sufixo += 1;
    }
    usados.add(id);
    resultado.push({ ...profile, id });
  });
  return resultado;
}
