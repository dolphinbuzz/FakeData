// Edição de um endpoint capturado (nome, descrição e cURL): interpreta o cURL editado, passa pelo mesmo
// mascaramento da captura e aplica a versão editada aos grupos antes de listar, copiar e
// exportar. Lógica pura, sem acesso a chrome.* nem ao DOM.
import { removeCredentials } from "./credential-text.js";
import { parseCurl } from "./curl-parser.js";
import {
  BODY_LIMIT,
  ENDPOINT_METHODS,
  normalizePath,
  restorePathPlaceholders,
  sanitizeCapturedRequest
} from "./endpoint-capture.js";

// Uma chave por grupo editado em chrome.storage.session: `${ENDPOINT_EDIT_PREFIX}${group.key}`.
export const ENDPOINT_EDIT_PREFIX = "fakedata-endpoint-edit:";
export const ENDPOINT_NAME_LIMIT = 120;
export const ENDPOINT_DESCRIPTION_LIMIT = 2000;

/**
 * Nome e descrição digitados pela pessoa: sem caracteres de controle, dentro dos limites e sem
 * credencial colada. O texto continua não confiável: cada formato exportado faz o seu escape.
 * @returns {{name: string, description: string, masked: boolean}}
 */
export function cleanEndpointDocs({ name = "", description = "" } = {}) {
  const clean = (text) => String(text ?? "").replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, " ");
  const cleanName = clean(name).replace(/\s+/g, " ").trim();
  const cleanDescription = clean(description).trim();
  // Tira antes de cortar no limite, para o corte não deixar meia credencial.
  const safeName = removeCredentials(cleanName);
  const safeDescription = removeCredentials(cleanDescription);
  return {
    name: safeName.slice(0, ENDPOINT_NAME_LIMIT).trim(),
    description: safeDescription.slice(0, ENDPOINT_DESCRIPTION_LIMIT).trim(),
    masked: [[safeName, cleanName], [safeDescription, cleanDescription]].some(([safe, typed]) => !typed.startsWith(safe))
  };
}

/**
 * Interpreta o cURL editado e devolve a requisição no formato da captura (com credenciais
 * mascaradas). Valores que já são {{variável}} ficam como o usuário escreveu; o que parece
 * segredo (Authorization, Cookie, token/senha em query, corpo ou formulário) vira variável e
 * aparece em masked, para a tela avisar.
 * @param {string} curlText
 * @param {object} sample amostra capturada do grupo (para manter a marca de corpo cortado)
 * @returns {{ok: true, request: object, masked: Array<{location: string, name: string, variable: string}>} | {ok: false, error: string}}
 */
export function buildEditedRequest(curlText, sample = {}) {
  const parsed = parseCurl(curlText);
  if (!parsed.ok) return parsed;
  const { method, url, headers, body, formData } = parsed.request;
  if (!ENDPOINT_METHODS.includes(method)) {
    return { ok: false, error: `Método ${method} não suportado (use ${ENDPOINT_METHODS.join(", ")}).` };
  }
  if (body && body.length > BODY_LIMIT) {
    return { ok: false, error: `O corpo passou do limite de ${BODY_LIMIT / 1024} KB.` };
  }
  const clean = sanitizeCapturedRequest(
    { type: sample.type === "xhr" ? "xhr" : "fetch", method, url, headers, body, formData },
    { keepPlaceholders: true }
  );
  if (!clean) return { ok: false, error: "A requisição passou dos limites da captura (URL, headers ou campos de formulário)." };
  const masked = clean.sensitive.filter((item) => !item.kept).map(({ location, name, variable }) => ({ location, name, variable }));
  return {
    ok: true,
    masked,
    request: {
      method: clean.method,
      url: clean.url,
      headers: clean.headers,
      body: clean.body,
      bodyMode: clean.bodyMode,
      // O corpo cortado na captura continua cortado se o usuário não mexeu nele.
      bodyTruncated: Boolean(sample.bodyTruncated && clean.body === sample.body),
      formData: clean.formData,
      sensitive: clean.sensitive.map(({ location, name, variable }) => ({ location, name, variable }))
    }
  };
}

/**
 * Aplica as edições aos grupos de groupRequests(). A edição vale para o grupo inteiro (todas
 * as capturas deduplicadas nele): a amostra passa a ser a requisição editada, mantendo o que
 * o cURL não tem (status, tempo, campos de token da resposta), e método, origem, host e path
 * são recalculados da URL editada. A chave e a ordem dos grupos não mudam. O nome e a
 * descrição da pessoa valem mesmo sem edição do cURL.
 * @param {Array} groups
 * @param {Record<string, {request?: object, name?: string, description?: string}>} edits por group.key
 */
export function applyEndpointEdits(groups, edits) {
  return (groups || []).map((captured) => {
    const edit = edits && edits[captured.key];
    if (!edit) return captured;
    const { name, description } = cleanEndpointDocs(edit);
    const group = name || description ? { ...captured, name, description } : captured;
    if (!edit.request) return group;
    let parsed;
    try {
      parsed = new URL(edit.request.url);
    } catch (_error) {
      return group;
    }
    const sample = { ...group.sample, ...edit.request };
    const { template, variables } = normalizePath(restorePathPlaceholders(parsed.pathname));
    return {
      ...group,
      method: sample.method,
      origin: parsed.origin,
      host: parsed.host,
      pathTemplate: template,
      pathVariables: variables,
      sample,
      edited: true
    };
  });
}
