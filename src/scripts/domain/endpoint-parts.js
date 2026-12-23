// Partes da requisição e da organização em pastas usadas por mais de um formato de exportação
// do mapeamento de endpoints (Postman, Bruno, Swagger e documentação).

function decode(value) {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch (_error) {
    return value;
  }
}

export function splitUrl(url) {
  const index = url.indexOf("?");
  return index === -1 ? { query: "" } : { query: url.slice(index + 1) };
}

export function parseQuery(query) {
  if (!query) return [];
  return query.split("&").filter(Boolean).map((pair) => {
    const separator = pair.indexOf("=");
    return separator === -1
      ? { key: decode(pair), value: "" }
      : { key: decode(pair.slice(0, separator)), value: decode(pair.slice(separator + 1)) };
  });
}

export function pathSegments(template) {
  return template.split("/").filter(Boolean);
}

// Agrupa os itens de um domínio pela primeira parte do path depois do prefixo comum.
// Com uma parte só (ou nenhuma), a lista fica sem subpastas.
export function splitByResource(items) {
  const fixedSegments = items.map((item) => pathSegments(item.group.pathTemplate).filter((segment) => !segment.startsWith(":") && !segment.includes("{{")));
  let prefix = 0;
  while (fixedSegments.length && fixedSegments.every((segments) => segments.length > prefix + 1 && segments[prefix] === fixedSegments[0][prefix])) {
    prefix += 1;
  }
  const folders = new Map();
  const loose = [];
  items.forEach((item, index) => {
    const resource = fixedSegments[index].length > prefix ? fixedSegments[index][prefix] : "";
    if (!resource) {
      loose.push(item);
      return;
    }
    if (!folders.has(resource)) folders.set(resource, []);
    folders.get(resource).push(item);
  });
  if (folders.size <= 1) return { loose: items, folders: [] };
  return { loose, folders: [...folders.entries()] };
}

export function byHost(prepared) {
  const hosts = new Map();
  prepared.forEach((item) => {
    if (!hosts.has(item.group.host)) hosts.set(item.group.host, []);
    hosts.get(item.group.host).push(item);
  });
  return [...hosts.entries()];
}
