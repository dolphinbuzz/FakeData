// Documentação dos endpoints num HTML só, para abrir no navegador: sem script, sem arquivos
// externos e com uma CSP que só aceita a folha de estilo abaixo (pelo hash). Todo texto passa
// por escapeHtml.
import { escapeHtml } from "./html-utils.js";
import { DEDUCED_NOTICE, describeObservation, fieldRows, statusText, typeLabel } from "./endpoint-docs.js";
import { authSentences, ENVIRONMENT_STEPS, environmentRows } from "./endpoint-markdown.js";

// SHA-256 do texto de STYLE (tests/endpoint-docs.test.js confere). Mudou o estilo, mude o hash.
const STYLE_HASH = "sha256-zWxDnJiBE7WD++/kfVrshnVClsKAdLzavcMlN9gsNy0=";
export const STYLE = `:root{color-scheme:light dark;--paper:#fff;--ink:#1a1d22;--soft:#5a6371;--line:#d5dae1;--band:#f2f4f7;--link:#1d43c4}
@media (prefers-color-scheme:dark){:root{--paper:#15181d;--ink:#eceef1;--soft:#a7b0bb;--line:#3a414b;--band:#1e2228;--link:#8fabff}}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 system-ui,sans-serif}
main,header{max-width:68rem;margin:0 auto;padding:0 1.25rem}
header{padding-top:2.5rem}
h1{margin:0 0 .75rem;font-size:1.75rem;line-height:1.2;overflow-wrap:anywhere}
h2{margin:3rem 0 .75rem;font-size:1.35rem;overflow-wrap:anywhere}
h3{margin:0 0 .5rem;font-size:1.1rem;overflow-wrap:anywhere}
h4{margin:1.5rem 0 .4rem;font-size:1rem}
p{max-width:46rem;margin:.5rem 0}
a{color:var(--link)}
a:focus-visible,.scroll:focus-visible{outline:3px solid var(--link);outline-offset:2px}
code,pre{font-family:ui-monospace,Consolas,monospace;font-size:.9em}
code{overflow-wrap:anywhere}
.note{color:var(--soft)}
.text{white-space:pre-line}
nav ul{margin:.25rem 0 1rem;padding:0;list-style:none}
nav li{display:flex;gap:.75rem;padding:.2rem 0}
.method{flex:0 0 4.5rem;font-weight:700;font-family:ui-monospace,Consolas,monospace;font-size:.9em}
.endpoint{margin-top:2rem;padding-top:1.5rem;border-top:2px solid var(--ink)}
.address{margin:0 0 .75rem}
.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:.92rem}
th,td{padding:.4rem .75rem .4rem 0;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{font-weight:600}
td{overflow-wrap:anywhere;min-width:5rem}
pre{margin:.5rem 0;padding:.75rem 1rem;background:var(--band);overflow-x:auto}
footer{max-width:68rem;margin:3rem auto 2rem;padding:0 1.25rem;color:var(--soft)}
@media print{.endpoint{break-inside:avoid-page}nav{display:none}}`;

const yesNo = (value) => (value ? "sim" : "não");
const cell = (value) => (value === undefined || value === "" ? "" : `<code>${escapeHtml(typeof value === "object" ? JSON.stringify(value) : value)}</code>`);

// Região com rolagem própria precisa de foco e nome para o teclado e o leitor de tela.
function table(caption, headers, rows) {
  return `<div class="scroll" role="region" tabindex="0" aria-label="${escapeHtml(caption)}"><table><thead><tr>${headers.map((text) => `<th scope="col">${text}</th>`).join("")}</tr></thead><tbody>${rows.map((cells) => `<tr>${cells.map((text) => `<td>${text}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function paramSection(title, params, label) {
  if (!params.length) return "";
  return `<h4>${title}</h4>${table(`${title} de ${label}`, ["Nome", "Tipo", "Obrigatório", "Exemplo"], params.map(({ name, shape, required, example }) =>
    [`<code>${escapeHtml(name)}</code>`, escapeHtml(typeLabel(shape)), yesNo(required), cell(example)]))}`;
}

function contentSection(content, caption, { showText = false } = {}) {
  const format = `<p>Formato: <code>${escapeHtml(content.mediaType)}</code></p>`;
  if (!showText && !/json/.test(content.mediaType)) return format;
  if (!content.shape) return `${format}<p class="note">Estrutura não registrada na captura.</p>`;
  const rows = fieldRows(content.shape, content.example);
  if (!rows.length) return `${format}<p>Tipo: ${escapeHtml(typeLabel(content.shape))}.</p>`;
  const cut = content.shape.cut || rows.some((row) => row.cut) ? '<p class="note">Estrutura cortada no limite de captura: pode haver mais campos.</p>' : "";
  const example = /json/.test(content.mediaType) && content.example !== undefined
    ? `<p>Exemplo (dados falsos):</p><pre>${escapeHtml(JSON.stringify(content.example, null, 2))}</pre>`
    : "";
  return format + table(caption, ["Campo", "Tipo", "Sempre presente", "Exemplo"], rows.map((row) =>
    [`<code>${escapeHtml(row.path)}</code>`, escapeHtml(row.type), yesNo(row.required), cell(row.example)])) + cut + example;
}

function endpointSection(endpoint, id) {
  const address = `${endpoint.method} ${endpoint.path}`;
  const auth = authSentences(endpoint);
  const body = endpoint.body
    ? `<h4>Corpo da requisição</h4>${endpoint.body.truncated ? '<p class="note">O corpo foi cortado no limite de captura: a estrutura pode estar incompleta.</p>' : ""}${endpoint.body.contents.map((content) => contentSection(content, `Campos do corpo de ${address}`, { showText: true })).join("")}`
    : "";
  const responses = endpoint.responses.length
    ? endpoint.responses.map((response) => `<h4>Resposta ${response.status}: ${escapeHtml(statusText(response.status))}</h4><p>${escapeHtml(describeObservation(response))}</p>${response.contents.map((content) => contentSection(content, `Campos da resposta ${response.status} de ${address}`)).join("") || "<p>Sem corpo.</p>"}`).join("")
    : "<h4>Respostas</h4><p>Nenhuma resposta observada na captura.</p>";
  return `<section class="endpoint" id="${id}" aria-labelledby="${id}-title">
<h3 id="${id}-title">${escapeHtml(endpoint.name || address)}</h3>
<p class="address"><strong>${escapeHtml(endpoint.method)}</strong> <code>${escapeHtml(endpoint.origin + endpoint.path)}</code></p>
${endpoint.description ? `<p class="text">${escapeHtml(endpoint.description)}</p>` : ""}
<p class="note">${escapeHtml(endpoint.observation)}</p>
<h4>Autenticação</h4>${auth.length ? auth.map((text) => `<p>${escapeHtml(text)}</p>`).join("") : "<p>Nenhuma credencial observada.</p>"}
${paramSection("Parâmetros do caminho", endpoint.pathParams, address)}${paramSection("Parâmetros de query", endpoint.query, address)}${paramSection("Headers", endpoint.headers, address)}${body}${responses}
</section>`;
}

/** Página HTML autocontida com a documentação de buildApiDocs(). */
export function buildHtmlDocs(docs) {
  let next = 0;
  const folders = docs.folders.map((folder) => ({
    label: folder.label,
    endpoints: folder.endpoints.map((endpoint) => {
      next += 1;
      return { endpoint, id: `endpoint-${next}` };
    })
  }));
  const menu = folders.map(({ label, endpoints }) => `<h3>${escapeHtml(label)}</h3><ul>${endpoints.map(({ endpoint, id }) =>
    `<li><span class="method">${escapeHtml(endpoint.method)}</span><a href="#${id}">${escapeHtml(endpoint.name || endpoint.path)}</a></li>`).join("")}</ul>`).join("");
  const environment = docs.environment.length
    ? `<h2>Como preencher o ambiente</h2><p>${escapeHtml(ENVIRONMENT_STEPS)}</p>${table("Variáveis do ambiente", ["Variável", "O que é"], environmentRows(docs.environment).map(({ key, hint }) => [`<code>${escapeHtml(key)}</code>`, escapeHtml(hint)]))}`
    : "";
  const warnings = docs.warnings.length ? `<h2>Avisos da captura</h2><ul>${docs.warnings.map((text) => `<li>${escapeHtml(text)}</li>`).join("")}</ul>` : "";
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src '${STYLE_HASH}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(docs.title)}: documentação da API</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<h1>${escapeHtml(docs.title)}</h1>
<p>${escapeHtml(DEDUCED_NOTICE)}</p>
</header>
<main>
<nav aria-labelledby="lista"><h2 id="lista">Endpoints</h2>${menu}</nav>
${environment}
${warnings}
${folders.map(({ label, endpoints }) => `<h2>${escapeHtml(label)}</h2>\n${endpoints.map(({ endpoint, id }) => endpointSection(endpoint, id)).join("\n")}`).join("\n")}
</main>
<footer>Gerado pelo FakeData.</footer>
</body>
</html>
`;
}
