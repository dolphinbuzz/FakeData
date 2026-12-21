// Mapeamento automático durante a navegação: regras puras (sem DOM nem chrome.*).
// Usado pelo content script (por import() dinâmico, por isso está em
// web_accessible_resources) e pela interface da extensão. Decisões no ADR 016.
import { getBaseUrl, normalizePageUrl } from "./url-utils.js";
import { getMappingAudit } from "./mapping-audit.js";

// Chave da sessão em chrome.storage.local: { active, paused, origin, startedAt }.
export const AUTO_MAP_SESSION_KEY = "fakedata-auto-map";
// Id do content script registrado com chrome.scripting.registerContentScripts.
export const AUTO_MAP_SCRIPT_ID = "fakedata-auto-map";

export const AUTO_MAP_LIMITS = Object.freeze({
  // Teto de elementos guardados num estado (campos + botões).
  maxElementsPerState: 100,
  // Teto de estados (mapeamentos) por caminho normalizado.
  maxStatesPerRoute: 5,
  // Teto de caminhos com mapeamento automático por site (base URL).
  maxRoutesPerSite: 20,
  // Menos que isso de elementos novos é "mudança pequena": entra no estado mais parecido.
  minNewElementsForNewState: 3,
  // Se essa fração (ou mais) do que está na tela já é conhecida, continua o mesmo estado.
  sameStateSimilarity: 0.8,
  // Espera sem mudanças no DOM antes de capturar a tela.
  debounceMs: 800
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_ID_PATTERN = /^(?=.*\d)[0-9a-f]{12,}$/i;
const LONG_TOKEN_PATTERN = /^(?=.*\d)(?=.*[a-z])[a-z0-9_-]{20,}$/i;

// Segmento de caminho que é um identificador (muda a cada registro), não um nome de rota.
export function isDynamicSegment(segment) {
  const value = String(segment || "");
  if (!value) return false;
  return /^\d+$/.test(value) || UUID_PATTERN.test(value) || HEX_ID_PATTERN.test(value) || LONG_TOKEN_PATTERN.test(value);
}

function normalizePath(pathname) {
  const segments = pathname.split("/").filter(Boolean).map((segment) => (isDynamicSegment(segment) ? ":id" : segment));
  return `/${segments.join("/")}`;
}

// Caminho normalizado da URL: IDs viram ":id", query string e âncora comum são ignoradas.
// Rotas de SPA por hash (#/... ou #!/...) entram no caminho, normalizadas do mesmo jeito.
export function normalizeRoute(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(parsed.protocol)) return null;
  let path = normalizePath(parsed.pathname);
  const hashRoute = /^#!?\//.test(parsed.hash) ? parsed.hash.replace(/^#!?/, "").split("?")[0] : "";
  if (hashRoute) path = `${path === "/" ? "/" : `${path}/`}#${normalizePath(hashRoute)}`;
  return { origin: parsed.origin, path, key: `${parsed.origin}${path}` };
}

// Base URL do grupo de perfis (o mesmo agrupamento do salvamento manual).
export function siteKeyFor(url) {
  return getBaseUrl(url);
}

const ALLOWED_ELEMENT_KEYS = [
  "label",
  "inferredType",
  "tagName",
  "inputType",
  "required",
  "selectorRule",
  "selectorStatus",
  "selectorSuggestion",
  "locatorName"
];

// Lista de permissão: só seletor e metadados. Valor digitado, "checked" e qualquer
// outra propriedade que venha do scan ficam de fora (ex.: senhas).
export function sanitizeAutoMapElement(item) {
  if (!item || typeof item.selector !== "string" || !item.selector.trim()) return null;
  const sanitized = { key: `auto::${item.selector}`, selector: item.selector };
  ALLOWED_ELEMENT_KEYS.forEach((key) => {
    if (item[key] !== undefined) sanitized[key] = item[key];
  });
  const isButton = item.kind === "button";
  if (isButton) sanitized.kind = "button";
  sanitized.dataType = isButton ? "button" : (item.inferredType || "text");
  sanitized.fixed = false;
  sanitized.fixedValue = "";
  return sanitized;
}

function uniqueSanitized(snapshot) {
  const seen = new Set();
  const result = [];
  (Array.isArray(snapshot) ? snapshot : []).forEach((item) => {
    const sanitized = sanitizeAutoMapElement(item);
    if (!sanitized || seen.has(sanitized.selector)) return;
    seen.add(sanitized.selector);
    result.push(sanitized);
  });
  return result;
}

function stateName(path, state) {
  return `Automático ${path} · estado ${state}`;
}

function plural(count, singular, pluralForm) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function buildOutcome(status, extra = {}) {
  return { status, added: 0, truncated: 0, warning: "", ...extra };
}

// Junta o que está na tela (snapshot) aos estados salvos do caminho.
// Devolve as páginas novas (a mesma lista quando nada muda) e o resultado.
export function applyAutoMapSnapshot(pages, snapshot, { url, now = Date.now(), limits = AUTO_MAP_LIMITS } = {}) {
  const currentPages = Array.isArray(pages) ? pages : [];
  const route = normalizeRoute(url);
  if (!route) return { pages: currentPages, outcome: buildOutcome("invalid-url") };
  const elements = uniqueSanitized(snapshot);
  if (!elements.length) return { pages: currentPages, outcome: buildOutcome("empty", { route: route.key }) };

  const routeStates = currentPages.filter((page) => page && page.autoMap && page.autoMap.route === route.key);
  const selectors = elements.map((item) => item.selector);

  let best = null;
  let bestKnown = -1;
  routeStates.forEach((page) => {
    const known = new Set((page.fields || []).map((field) => field.selector));
    const count = selectors.filter((selector) => known.has(selector)).length;
    if (count > bestKnown) {
      best = page;
      bestKnown = count;
    }
  });

  const baseInfo = { route: route.key, path: route.path };
  if (best) {
    const known = new Set((best.fields || []).map((field) => field.selector));
    const fresh = elements.filter((item) => !known.has(item.selector));
    if (!fresh.length) {
      return {
        pages: currentPages,
        outcome: buildOutcome("unchanged", { ...baseInfo, state: best.autoMap.state, stateCount: routeStates.length, elementCount: known.size })
      };
    }
    const similarity = bestKnown / selectors.length;
    const smallChange = fresh.length < limits.minNewElementsForNewState || similarity >= limits.sameStateSimilarity;
    if (smallChange) {
      const room = Math.max(0, limits.maxElementsPerState - (best.fields || []).length);
      const accepted = fresh.slice(0, room);
      const truncated = fresh.length - accepted.length;
      const warning = truncated
        ? `Limite de ${limits.maxElementsPerState} elementos por estado atingido: ${plural(truncated, "elemento ficou", "elementos ficaram")} de fora.`
        : "";
      if (!accepted.length) {
        return {
          pages: currentPages,
          outcome: buildOutcome("limit-elements", { ...baseInfo, state: best.autoMap.state, stateCount: routeStates.length, elementCount: known.size, truncated, warning })
        };
      }
      const fields = (best.fields || []).concat(accepted);
      const updated = {
        ...best,
        fields,
        audit: getMappingAudit(fields),
        autoMap: { ...best.autoMap, updatedAt: now }
      };
      return {
        pages: currentPages.map((page) => (page === best ? updated : page)),
        outcome: buildOutcome("updated", {
          ...baseInfo,
          state: best.autoMap.state,
          added: accepted.length,
          truncated,
          warning,
          stateCount: routeStates.length,
          elementCount: fields.length
        })
      };
    }
    if (routeStates.length >= limits.maxStatesPerRoute) {
      return {
        pages: currentPages,
        outcome: buildOutcome("limit-states", {
          ...baseInfo,
          stateCount: routeStates.length,
          warning: `Limite de ${plural(limits.maxStatesPerRoute, "estado", "estados")} por caminho atingido em ${route.path}: a nova tela não foi salva.`
        })
      };
    }
  } else {
    const routes = new Set(currentPages.filter((page) => page && page.autoMap).map((page) => page.autoMap.route));
    if (routes.size >= limits.maxRoutesPerSite) {
      return {
        pages: currentPages,
        outcome: buildOutcome("limit-routes", {
          ...baseInfo,
          stateCount: 0,
          warning: `Limite de ${plural(limits.maxRoutesPerSite, "caminho", "caminhos")} com mapeamento automático neste site atingido: ${route.path} não foi salvo.`
        })
      };
    }
  }

  const state = routeStates.reduce((max, page) => Math.max(max, Number(page.autoMap.state) || 0), 0) + 1;
  const fields = elements.slice(0, limits.maxElementsPerState);
  const truncated = elements.length - fields.length;
  const created = {
    id: `auto::${route.key}::${state}`,
    name: stateName(route.path, state),
    pageUrl: normalizePageUrl(url),
    fields,
    audit: getMappingAudit(fields),
    autoMap: { route: route.key, path: route.path, state, createdAt: now, updatedAt: now }
  };
  return {
    pages: currentPages.concat(created),
    outcome: buildOutcome("created", {
      ...baseInfo,
      state,
      added: fields.length,
      truncated,
      warning: truncated
        ? `Limite de ${limits.maxElementsPerState} elementos por estado atingido: ${plural(truncated, "elemento ficou", "elementos ficaram")} de fora.`
        : "",
      stateCount: routeStates.length + 1,
      elementCount: fields.length
    })
  };
}

// Perfis antigos casam pela URL normalizada; os automáticos, por qualquer URL do mesmo caminho.
export function profileMatchesPage(profile, pageUrl) {
  if (!profile) return false;
  if (!profile.autoMap || !profile.autoMap.route) {
    return normalizePageUrl(profile.pageUrl) === normalizePageUrl(pageUrl);
  }
  const route = normalizeRoute(pageUrl);
  return Boolean(route) && route.key === profile.autoMap.route;
}

export function isAutoMapSessionActiveFor(session, url) {
  if (!session || session.active !== true || !session.origin) return false;
  try {
    return new URL(url).origin === session.origin;
  } catch {
    return false;
  }
}

// Padrão de correspondência do content script registrado. Match patterns não aceitam
// porta: o padrão vale para o host e o content script confere a origem exata.
export function autoMapMatchPattern(origin) {
  try {
    const parsed = new URL(origin);
    if (!/^https?:$/.test(parsed.protocol)) return "";
    return `${parsed.protocol}//${parsed.hostname}/*`;
  } catch {
    return "";
  }
}

// Quantos estados e caminhos foram gravados (criados ou atualizados) desde `since`.
export function countAutoMapResults(pages, since) {
  const touched = (Array.isArray(pages) ? pages : [])
    .filter((page) => page && page.autoMap && Number(page.autoMap.updatedAt) >= since);
  return { states: touched.length, routes: new Set(touched.map((page) => page.autoMap.route)).size };
}
