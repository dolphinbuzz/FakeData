// Edição do cURL de um endpoint capturado: interpreta o cURL editado, passa pelo mesmo
// mascaramento da captura e aplica a versão editada aos grupos antes de listar, copiar e
// exportar. Lógica pura, sem acesso a chrome.* nem ao DOM.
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
 * são recalculados da URL editada. A chave e a ordem dos grupos não mudam.
 * @param {Array} groups
 * @param {Record<string, {request: object}>} edits por group.key
 */
export function applyEndpointEdits(groups, edits) {
  return (groups || []).map((group) => {
    const edit = edits && edits[group.key];
    if (!edit || !edit.request) return group;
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
