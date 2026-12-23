// Arquivos de cada formato de exportação do mapeamento de endpoints: conteúdo, nome, tipo e a
// mensagem mostrada depois do download.
import { buildApiDocs } from "../domain/endpoint-docs.js";
import { buildBrunoFiles, buildEnvironmentVariables, buildPostmanFiles, createZip } from "../domain/endpoint-export.js";
import { buildHtmlDocs } from "../domain/endpoint-html.js";
import { buildOpenApiFile } from "../domain/endpoint-openapi.js";

const ZIP = "application/zip";

function openApi(groups, options, format) {
  const { path, content, mimeType } = buildOpenApiFile(groups, options, format);
  return { content, filename: path, mimeType, message: `Swagger em ${format.toUpperCase()} exportado (OpenAPI 3.0, deduzido da captura).` };
}

function html(groups, options) {
  const environment = buildEnvironmentVariables(groups, options);
  return {
    content: buildHtmlDocs(buildApiDocs(groups, { ...options, environment })),
    filename: `${options.fileBase}-documentacao.html`,
    mimeType: "text/html;charset=utf-8",
    message: "Documentação em HTML exportada (abra o arquivo no navegador)."
  };
}

function all(groups, options) {
  const inside = (folder) => (file) => ({ ...file, path: `${folder}/${file.path}` });
  const single = ({ filename, content }) => ({ path: filename, content });
  return {
    content: createZip([
      ...buildPostmanFiles(groups, options).map(inside("postman")),
      ...buildBrunoFiles(groups, options).map(inside("bruno")),
      single(openApi(groups, options, "yaml")),
      single(openApi(groups, options, "json")),
      single(html(groups, options))
    ]),
    filename: `${options.fileBase}-completo.zip`,
    mimeType: ZIP,
    message: "Postman, Bruno, Swagger e HTML exportados num ZIP."
  };
}

/** Por formato: (grupos, opções) => { content, filename, mimeType, message }. */
export const endpointExports = {
  postman: (groups, options) => ({
    content: createZip(buildPostmanFiles(groups, options)),
    filename: `${options.fileBase}-postman.zip`,
    mimeType: ZIP,
    message: "Collection e ambiente do Postman exportados (descompacte e importe os dois arquivos juntos)."
  }),
  bruno: (groups, options) => ({
    content: createZip(buildBrunoFiles(groups, options)),
    filename: `${options.fileBase}-bruno.zip`,
    mimeType: ZIP,
    message: "Collection e ambiente do Bruno exportados (descompacte e use Open Collection)."
  }),
  "openapi-yaml": (groups, options) => openApi(groups, options, "yaml"),
  "openapi-json": (groups, options) => openApi(groups, options, "json"),
  html,
  all
};
