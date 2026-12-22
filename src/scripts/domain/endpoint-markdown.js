// Documentação da collection em Markdown: descrição da collection, das pastas e de cada
// requisição no Postman e blocos docs do Bruno. Todo texto da página ou da pessoa passa por
// markdownText(); nada vira link, HTML, título ou coluna de tabela por conta própria.
import { DEDUCED_NOTICE, describeObservation, fieldRows, statusText, typeLabel } from "./endpoint-docs.js";

/** Texto numa linha só, sem nenhum efeito de Markdown ou HTML. */
export function markdownText(value) {
  return String(value ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .replace(/[\\`*_[\]|~]/g, "\\$&")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    // Links automáticos: "https://", "www." e e-mail.
    .replace(/:(?=\/\/)/g, "\\:")
    .replace(/\bwww\./gi, "www\\.")
    .replace(/@/g, "\\@")
    // Marcadores que só valem no começo da linha (título, lista, régua, bloco).
    .replace(/^(\s*)([#+=-])/, "$1\\$2")
    .replace(/^(\s*\d+)([.)])/, "$1\\$2")
    .trim();
}

// Texto da pessoa em várias linhas: mantém as quebras, escapando linha a linha.
export function markdownParagraphs(value) {
  return String(value ?? "").split(/\r\n|[\n\r\u2028\u2029]/).map(markdownText).join("  \n").replace(/(?: {2}\n){2,}/g, "\n\n").trim();
}

// Código na linha: só quando o texto não consegue sair dele; senão vai como texto escapado.
function code(value) {
  const text = String(value);
  return /^[^`|<>\\\s]+$/.test(text) ? `\`${text}\`` : markdownText(text);
}

function table(headers, rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [line(headers), line(headers.map(() => "---")), ...rows.map(line)].join("\n");
}

const yesNo = (value) => (value ? "sim" : "não");
const exampleText = (example) => (example === undefined || example === "" ? "" : markdownText(typeof example === "object" ? JSON.stringify(example) : example));

function paramTable(params) {
  return table(["Nome", "Tipo", "Obrigatório", "Exemplo"], params.map(({ name, shape, required, example }) =>
    [markdownText(name), markdownText(typeLabel(shape)), yesNo(required), exampleText(example)]));
}

function shapeSection(content) {
  if (!content.shape) return "Estrutura não registrada na captura.";
  const rows = fieldRows(content.shape, content.example);
  const type = `Tipo: ${typeLabel(content.shape)}.`;
  if (!rows.length) return type;
  const cut = content.shape.cut || rows.some((row) => row.cut) ? "\n\nEstrutura cortada no limite de captura: pode haver mais campos." : "";
  return `${table(["Campo", "Tipo", "Sempre presente", "Exemplo"], rows.map((row) =>
    [markdownText(row.path), markdownText(row.type), yesNo(row.required), exampleText(row.example)]))}${cut}`;
}

function jsonExample({ mediaType, example }) {
  if (!/json/.test(mediaType) || example === undefined) return "";
  // Os valores são dos geradores e os nomes de campo passam por isDataName: sem crase.
  return `Exemplo (dados falsos):\n\n\`\`\`json\n${JSON.stringify(example, null, 2).replace(/`/g, "'")}\n\`\`\``;
}

const AUTH_LABELS = { bearer: "Bearer", basic: "Basic", apiKey: "Chave" };

/** Frases da autenticação, sem marcação (o Markdown e o HTML fazem o próprio escape). */
export function authSentences({ auth, credentialsRemoved }) {
  if (credentialsRemoved) return ["As credenciais desta requisição foram retiradas na exportação."];
  return auth.map(({ kind, in: location, name, variable, required }) =>
    `${AUTH_LABELS[kind]} em ${name} (${location === "query" ? "query" : "header"}), variável ${variable} do ambiente${required ? "" : "; nem toda chamada usou"}.`);
}

/** Documentação de um endpoint, em Markdown. */
export function endpointMarkdown(endpoint) {
  const parts = [];
  if (endpoint.description) parts.push(markdownParagraphs(endpoint.description));
  parts.push(`**${endpoint.method}** ${code(endpoint.path)}`, markdownText(endpoint.observation));
  const auth = authSentences(endpoint);
  parts.push("## Autenticação", auth.length ? auth.map((text) => `- ${markdownText(text)}`).join("\n") : "Nenhuma credencial observada.");
  if (endpoint.pathParams.length) parts.push("## Parâmetros do caminho", paramTable(endpoint.pathParams));
  if (endpoint.query.length) parts.push("## Parâmetros de query", paramTable(endpoint.query));
  if (endpoint.headers.length) parts.push("## Headers", paramTable(endpoint.headers));
  if (endpoint.body) {
    parts.push("## Corpo da requisição");
    if (endpoint.body.truncated) parts.push("O corpo foi cortado no limite de captura: a estrutura pode estar incompleta.");
    endpoint.body.contents.forEach((content) => parts.push(`Formato: ${code(content.mediaType)}`, shapeSection(content)));
  }
  parts.push("## Respostas");
  if (!endpoint.responses.length) parts.push("Nenhuma resposta observada na captura.");
  endpoint.responses.forEach((response) => {
    parts.push(`### ${response.status} ${statusText(response.status)}`, describeObservation(response));
    if (!response.contents.length) parts.push("Sem corpo.");
    response.contents.forEach((content) => {
      parts.push(`Formato: ${code(content.mediaType)}`);
      if (/json/.test(content.mediaType)) parts.push(shapeSection(content), jsonExample(content));
    });
  });
  return parts.filter(Boolean).join("\n\n");
}

const endpointLine = (endpoint) => `- **${endpoint.method}** ${code(endpoint.path)}${endpoint.name ? `: ${markdownText(endpoint.name)}` : ""}`;

/** Explicação de cada variável do ambiente, sem os valores. */
export function environmentRows(environment) {
  return environment.map(({ key, value, secret }) => {
    if (secret) return { key, hint: "Credencial. Preencha antes de rodar; o valor capturado não foi guardado." };
    if (/^baseUrl/.test(key) && /^https?:\/\//.test(value)) return { key, hint: `Endereço de ${value}.` };
    return { key, hint: value ? "Identificador usado no caminho. Troque por um que exista no seu ambiente." : "Variável escrita no cURL. Preencha antes de rodar." };
  });
}

export const ENVIRONMENT_STEPS = "O ambiente vem junto com a collection do Postman e a do Bruno. Selecione-o e preencha as variáveis abaixo. Os segredos vêm vazios de propósito. Quando a resposta do login traz um token, o script da requisição guarda o valor sozinho.";

/** Visão geral da collection: aviso, ambiente, endpoints e avisos da captura. */
export function overviewMarkdown(docs) {
  const parts = [DEDUCED_NOTICE];
  if (docs.environment.length) {
    parts.push("## Como preencher o ambiente", ENVIRONMENT_STEPS, table(["Variável", "O que é"], environmentRows(docs.environment).map(({ key, hint }) => [markdownText(key), markdownText(hint)])));
  }
  parts.push("## Endpoints");
  docs.folders.forEach((folder) => parts.push(`### ${markdownText(folder.label)}`, folder.endpoints.map(endpointLine).join("\n")));
  if (docs.warnings.length) parts.push("## Avisos da captura", docs.warnings.map((text) => `- ${text}`).join("\n"));
  return parts.join("\n\n");
}

/** Documentação de uma pasta (site ou recurso) com os endpoints dela. */
export function folderMarkdown(origins, endpoints) {
  return `Endpoints de ${origins.map(markdownText).join(" e ")}:\n\n${endpoints.map(endpointLine).join("\n")}`;
}
