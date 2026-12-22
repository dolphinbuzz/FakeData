// Auditoria de acessibilidade do lado da página. Carregado sob demanda pelo content script
// (import dinâmico, por isso está em web_accessible_resources) quando a aba Acessibilidade
// pede uma análise. O axe-core já foi injetado no mesmo mundo isolado pela extensão
// (chrome.scripting.executeScript) e chega aqui como parâmetro: a página não o enxerga.
//
// Além do axe-core, faz as checagens que ele não cobre (origem "FakeData"), calcula o seletor
// de cada elemento com o selector-engine (regras de seletor do projeto, sem classes CSS) e a
// ordem do Tab. Tudo volta como dado serializável; nada sai do navegador.
//
// Valores dos campos: a página é a fonte única. collectFieldSecrets lê o valor atual de todos
// os campos do documento (inclusive ocultos e em shadow DOM aberto) e devolve as formas em que
// ele pode aparecer. A lista vai só na resposta interna para a extensão, que limpa o relatório
// inteiro com ela (domain/a11y-field-values.js) e a descarta. Aqui ela serve também para recalcular
// o seletor que espelharia um valor.
import { createSecretMatcher, secretVariants } from "./domain/a11y-field-values.js";

// Elementos do próprio FakeData na página (botões flutuantes, aviso de atalho).
const OWN_CONTROL = "[data-fakedata-control]";
const RUN_TAGS = ["wcag2a", "wcag2aa", "wcag2aaa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const MAX_OWN_NODES = 50;
const MAX_TAB_ITEMS = 500;
const MAX_HTML = 400;
const MASKED_VALUE = "***";
// Acima disso o trecho leva só a etiqueta de abertura, sem clonar a página inteira.
const LARGE_ELEMENT = 50;

export const OWN_RULES = Object.freeze([
  { id: "fakedata-placeholder-label", tags: ["wcag2a", "wcag332"], impact: "moderate" },
  { id: "fakedata-error-unlinked", tags: ["wcag2a", "wcag331"], impact: "moderate" },
  { id: "fakedata-invalid-without-message", tags: ["wcag2a", "wcag331"], impact: "moderate" },
  { id: "fakedata-click-no-keyboard", tags: ["wcag2a", "wcag211"], impact: "critical" },
  { id: "fakedata-pointer-no-keyboard", tags: ["wcag2a", "wcag211"], impact: "review" },
  { id: "fakedata-focus-invisible", tags: ["wcag2aa", "wcag247"], impact: "review" }
]);

const NATIVE_FOCUSABLE = [
  "a[href]", "area[href]", "button", "input:not([type='hidden'])", "select", "textarea", "summary", "iframe",
  "audio[controls]", "video[controls]", "[contenteditable]:not([contenteditable='false'])"
].join(", ");
const TAB_CANDIDATES = `${NATIVE_FOCUSABLE}, [tabindex]`;
const TEXT_FIELDS = "input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='reset']):not([type='image']):not([type='checkbox']):not([type='radio']):not([type='file']):not([type='range']):not([type='color']), textarea";
const FORM_FIELDS = "input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='reset']):not([type='image']), select, textarea";
const INTERACTIVE_ROLES = "[role='button'], [role='link'], [role='checkbox'], [role='menuitem'], [role='menuitemcheckbox'], [role='menuitemradio'], [role='switch'], [role='radio'], [role='tab']";
const ERROR_WORDS = /(^|[-_\s])(error|errors|erro|erros|invalid|invalido|inválido|invalid-feedback|field-error|help-block-error)([-_\s]|$)/i;

// ---------- caminho do elemento (para juntar com a árvore do chrome.debugger) ----------

export function elementPath(element) {
  if (!element || element.getRootNode() !== document) return null;
  const parts = [];
  let node = element;
  while (node && node !== document.documentElement) {
    const parent = node.parentElement;
    if (!parent) return null;
    parts.unshift(Array.prototype.indexOf.call(parent.children, node));
    node = parent;
  }
  return parts.join(".");
}

export function resolvePath(path) {
  if (typeof path !== "string") return null;
  let node = document.documentElement;
  if (path === "") return node;
  for (const part of path.split(".")) {
    if (!/^\d+$/.test(part)) return null;
    node = node && node.children[Number(part)];
    if (!node) return null;
  }
  return node;
}

// ---------- utilidades ----------

function textOf(element) {
  return (element.textContent || "").replace(/\s+/g, " ").trim();
}

// Campos cujo conteúdo entra no nome acessível de quem os contém ou referencia (o Chrome usa o
// valor da caixa de texto, a opção escolhida, o aria-valuetext ou o aria-valuenow).
const VALUE_FIELDS = [
  "input:not([type='submit']):not([type='button']):not([type='reset']):not([type='image'])", "select", "textarea",
  "meter", "progress", "[role='textbox']", "[role='searchbox']", "[role='combobox']", "[role='spinbutton']",
  "[role='slider']", "[role='listbox']", "[role='progressbar']", "[role='meter']", "[role='scrollbar']",
  "[aria-valuetext]", "[aria-valuenow]"
].join(", ");

function hasValueField(root, self) {
  if (root !== self && root.matches(VALUE_FIELDS)) return true;
  return Array.from(root.querySelectorAll(VALUE_FIELDS)).some((field) => field !== self);
}

// Texto do elemento sem nenhum campo dentro (nem o valor, nem as opções da lista).
function textWithoutFields(root) {
  if (root.matches(VALUE_FIELDS)) return "";
  const clone = root.cloneNode(true);
  clone.querySelectorAll(`${VALUE_FIELDS}, script, style, template`).forEach((field) => field.remove());
  return textOf(clone);
}

// Texto visível do elemento sem o que foi digitado. Elemento grande (html, body) não ganha
// rótulo: o texto dele seria a página inteira.
function visibleTextWithoutValues(element) {
  if (element.matches("input, textarea, select") || element.getElementsByTagName("*").length > LARGE_ELEMENT) return "";
  return textWithoutFields(element);
}

function idRefs(element, attribute) {
  return (element.getAttribute(attribute) || "").split(/\s+/).filter(Boolean)
    .map((id) => document.getElementById(id))
    .filter(Boolean);
}

// Nome acessível refeito quando ele viria de um rótulo, referência ou conteúdo com campo dentro:
// o texto sem o campo, em vez de procurar o valor no nome do Chrome. null = o nome não depende
// de campo e fica o da árvore.
export function rebuiltName(element) {
  if (!element || element.getRootNode() !== document) return null;
  const refs = idRefs(element, "aria-labelledby");
  if (refs.length) return refs.some((ref) => hasValueField(ref, element)) ? refs.map(textWithoutFields).join(" ").replace(/\s+/g, " ").trim() : null;
  if ((element.getAttribute("aria-label") || "").trim()) return null;
  const labels = Array.from(element.labels || []);
  if (labels.length) return labels.some((label) => hasValueField(label, element)) ? labels.map(textWithoutFields).join(" ").replace(/\s+/g, " ").trim() : null;
  if (element.matches(VALUE_FIELDS) || element.getElementsByTagName("*").length > LARGE_ELEMENT * 20) return null;
  return hasValueField(element, element) ? textWithoutFields(element) : null;
}

function shortLabel(element) {
  const text = element.getAttribute("aria-label") || visibleTextWithoutValues(element) || element.getAttribute("alt") ||
    element.getAttribute("placeholder") || element.getAttribute("name") || element.getAttribute("title") || "";
  return text.trim().slice(0, 80);
}

// Trechos de HTML vão para a tela, para os relatórios salvos e para as exportações. A limpeza
// estrutural é feita num clone (a página não muda): value de input, option e button vira "***"
// (inclusive input hidden, como tokens CSRF), textarea fica vazio, atributos de evento (on*)
// saem e links javascript: perdem o código. O que sobrar igual ao valor de algum campo (num
// atributo de um vizinho, num contêiner grande) sai na limpeza do relatório inteiro.

// Campos (e elementos que agem como campo) ficam só com atributos desta lista: o resto pode
// espelhar o que foi digitado (data-*, atributos de frameworks, estado interno).
const FIELD_TAGS = new Set(["input", "select", "textarea", "option", "button", "datalist", "output", "progress", "meter"]);
const FIELD_ROLES = new Set(["textbox", "searchbox", "combobox", "spinbutton", "slider", "listbox", "option", "checkbox", "radio", "switch", "menuitemcheckbox", "menuitemradio"]);
const FIELD_ATTRIBUTES = new Set([
  "id", "name", "type", "role", "class", "for", "form", "list", "lang", "dir", "hidden", "disabled", "required",
  "readonly", "multiple", "size", "tabindex", "title", "alt", "placeholder", "autocomplete", "inputmode", "pattern",
  "min", "max", "step", "minlength", "maxlength", "accept", "label", "data-cy", "data-test", "data-testid", "value"
]);
// Em qualquer elemento: atributos que carregam valor viram "***"; estados de escolha saem.
const VALUE_ATTRIBUTE = /^(value|data-value|aria-valuetext|aria-valuenow|ng-reflect-.+)$/;
const STATE_ATTRIBUTES = new Set(["selected", "checked"]);
const URL_ATTRIBUTES = new Set(["href", "src", "action", "formaction", "poster", "cite", "data", "background", "xlink:href", "ping"]);

function isFieldLike(node) {
  const tag = node.localName;
  return FIELD_TAGS.has(tag) || tag.includes("-") || FIELD_ROLES.has((node.getAttribute("role") || "").trim());
}

// Sem query nem fragmento (tokens de sessão em links, imagens e formulários). data: vira só o tipo.
function stripUrl(raw) {
  const text = String(raw || "").trim();
  if (/^data:/i.test(text)) return "data:…";
  if (/^\s*javascript:/i.test(text)) return "javascript:…";
  return text.split(/[?#]/)[0];
}

function stripSrcset(raw) {
  return String(raw || "").split(",").map((candidate) => {
    const [url, ...descriptor] = candidate.trim().split(/\s+/);
    return [stripUrl(url), ...descriptor].join(" ");
  }).join(", ");
}

function scrubElement(node) {
  const fieldLike = isFieldLike(node);
  [...node.attributes].forEach((attribute) => {
    const name = attribute.name.toLowerCase();
    if (STATE_ATTRIBUTES.has(name) || name.startsWith("on")) node.removeAttribute(attribute.name);
    else if (name === "srcdoc") node.setAttribute(attribute.name, "");
    else if (URL_ATTRIBUTES.has(name)) node.setAttribute(attribute.name, stripUrl(attribute.value));
    else if (name === "srcset" || name === "imagesrcset") node.setAttribute(attribute.name, stripSrcset(attribute.value));
    else if (VALUE_ATTRIBUTE.test(name)) node.setAttribute(attribute.name, MASKED_VALUE);
    else if (fieldLike && !FIELD_ATTRIBUTES.has(name) && !name.startsWith("aria-")) node.removeAttribute(attribute.name);
  });
  if (node.localName === "textarea") node.textContent = "";
  if (node.localName === "template" && node.content) scrubTree(node.content);
}

function scrubTree(root) {
  const nodes = root instanceof Element ? [root, ...root.querySelectorAll("*")] : [...root.querySelectorAll("*")];
  nodes.forEach((node) => scrubElement(node));
}

function truncateHtml(html) {
  return html.length > MAX_HTML ? `${html.slice(0, MAX_HTML)}…` : html;
}

// Trecho limpo e inteiro (sem o corte de tamanho).
export function sanitizedHtml(element) {
  if (!element || typeof element.cloneNode !== "function") return "";
  // Elemento grande (html, body, região inteira): só a etiqueta de abertura, sem clonar a página.
  const large = element.getElementsByTagName("*").length > LARGE_ELEMENT;
  const clone = element.cloneNode(!large);
  scrubTree(clone);
  const html = clone.outerHTML || "";
  return large ? html.replace(/<\/[^>]+>$/, "…") : html;
}

export function sanitizedSnippet(element) {
  return truncateHtml(sanitizedHtml(element));
}

// Trecho que chega só como texto (sem referência ao elemento): interpretado num <template>,
// que não executa script nem carrega imagem, e limpo do mesmo jeito.
export function sanitizeHtmlString(html) {
  const template = document.createElement("template");
  template.innerHTML = String(html || "");
  scrubTree(template.content);
  return truncateHtml(template.innerHTML);
}

function snippet(element) {
  return sanitizedSnippet(element);
}

function isOwnControl(element) {
  return Boolean(element.closest(OWN_CONTROL));
}

// Valores de atributo e ids citados num seletor, sem os escapes de CSS.
function selectorValues(selector) {
  const unescape = (text) => text.replace(/\\([0-9a-f]{1,6}) ?/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/\\(.)/g, "$1");
  const values = [...selector.matchAll(/="((?:\\.|[^"\\])*)"/g)].map((match) => unescape(match[1]));
  [...selector.matchAll(/#((?:\\.|[\w-])+)/g)].forEach((match) => values.push(unescape(match[1])));
  return values;
}

let currentMatcher = createSecretMatcher([]);

function selectorOf(selectorEngine, element) {
  if (!element || element.getRootNode() !== document) return null;
  try {
    // Sem o atributo value no seletor: alguns frameworks espelham nele o que foi digitado
    // (inclusive em senha). E nenhum candidato com atributo igual ao valor de algum campo: o
    // seletor vai para relatórios e exportações e não é mascarado (o Localizar precisa dele).
    const rejectSelector = (selector) => selectorValues(selector).some((text) => currentMatcher.contains(text));
    return selectorEngine.selectorFor(element, { allowTypedValue: false, rejectSelector }).selector || null;
  } catch (_error) {
    return null;
  }
}

function idRefsText(element, attribute) {
  return idRefs(element, attribute).map(textOf).join(" ").trim();
}

function isDisabled(element) {
  return element.disabled === true || element.getAttribute("aria-disabled") === "true" || Boolean(element.closest("[inert]"));
}

function toNode(selectorEngine, element, label = shortLabel(element)) {
  return { selector: selectorOf(selectorEngine, element), html: snippet(element), summary: "", label };
}

// ---------- checagens próprias ----------

function placeholderOnly(engine) {
  return Array.from(document.querySelectorAll(TEXT_FIELDS)).filter((field) => {
    if (isOwnControl(field) || !engine.visible(field)) return false;
    if (!(field.getAttribute("placeholder") || "").trim()) return false;
    if ((field.getAttribute("aria-label") || "").trim() || idRefsText(field, "aria-labelledby")) return false;
    if ((field.getAttribute("title") || "").trim()) return false;
    return !Array.from(field.labels || []).some((label) => textOf(label));
  });
}

function looksLikeError(element) {
  if (element.getAttribute("role") === "alert") return true;
  const hint = `${element.id || ""} ${element.getAttribute("class") || ""}`;
  return ERROR_WORDS.test(hint);
}

// Campo dono da mensagem: o mais perto subindo até 3 níveis, num bloco com um único campo.
function fieldForMessage(message) {
  let container = message.parentElement;
  for (let level = 0; container && level < 3; level += 1, container = container.parentElement) {
    const fields = Array.from(container.querySelectorAll(FORM_FIELDS)).filter((field) => !message.contains(field));
    if (fields.length === 1) return fields[0];
    if (fields.length > 1) return null;
  }
  return null;
}

function describedIds(field) {
  return new Set(`${field.getAttribute("aria-describedby") || ""} ${field.getAttribute("aria-errormessage") || ""}`
    .split(/\s+/).filter(Boolean));
}

function isLinked(field, message) {
  const ids = describedIds(field);
  if (!ids.size) return false;
  return [...ids].some((id) => {
    const target = document.getElementById(id);
    return target && (target === message || target.contains(message) || message.contains(target));
  });
}

function unlinkedErrors(engine) {
  const found = [];
  const seen = new Set();
  Array.from(document.body ? document.body.querySelectorAll("*") : []).forEach((message) => {
    if (!looksLikeError(message) || isOwnControl(message) || message.closest("label")) return;
    if (message.matches(FORM_FIELDS) || message.querySelector(FORM_FIELDS)) return;
    const text = textOf(message);
    if (!text || text.length > 200 || !engine.visible(message)) return;
    const field = fieldForMessage(message);
    if (!field || seen.has(field) || isLinked(field, message)) return;
    seen.add(field);
    found.push({ field, text });
  });
  return found;
}

function invalidWithoutMessage(engine, alreadyFlagged) {
  return Array.from(document.querySelectorAll("[aria-invalid='true']")).filter((field) =>
    !alreadyFlagged.has(field) && !isOwnControl(field) && engine.visible(field) &&
    !idRefsText(field, "aria-describedby") && !idRefsText(field, "aria-errormessage"));
}

function isKeyboardReachable(element) {
  return element.matches(NATIVE_FOCUSABLE) || element.hasAttribute("tabindex");
}

function hasFocusableRelative(element) {
  return Boolean(element.querySelector(TAB_CANDIDATES)) ||
    Boolean(element.parentElement && element.parentElement.closest(TAB_CANDIDATES));
}

function clickWithoutKeyboard(engine) {
  return Array.from(document.querySelectorAll(`[onclick], ${INTERACTIVE_ROLES}`)).filter((element) => {
    if (element === document.body || element === document.documentElement) return false;
    if (isOwnControl(element) || isKeyboardReachable(element) || isDisabled(element)) return false;
    if (element.matches("label") || !engine.visible(element)) return false;
    // onclick num invólucro com botão dentro: o teclado usa o botão.
    if (!element.matches(INTERACTIVE_ROLES) && hasFocusableRelative(element)) return false;
    return true;
  });
}

function pointerWithoutKeyboard(engine, alreadyFlagged) {
  const found = [];
  const elements = document.body ? document.body.querySelectorAll("*") : [];
  for (const element of elements) {
    if (found.length >= MAX_OWN_NODES) break;
    if (alreadyFlagged.has(element) || isOwnControl(element) || element.matches("label, label *, option")) continue;
    if (window.getComputedStyle(element).cursor !== "pointer") continue;
    const parent = element.parentElement;
    if (parent && window.getComputedStyle(parent).cursor === "pointer") continue;
    if (isKeyboardReachable(element) || hasFocusableRelative(element) || isDisabled(element)) continue;
    const text = textOf(element);
    if ((!text && !element.querySelector("img, svg")) || text.length > 80 || !engine.visible(element)) continue;
    found.push(element);
  }
  return found;
}

// Regras CSS que tiram o contorno no foco. Folhas de outra origem (CDN) não podem ser lidas
// e ficam de fora: por isso o resultado é "Para conferir", não um erro.
function styleRules(sheet) {
  try {
    return Array.from(sheet.cssRules || []);
  } catch (_error) {
    return [];
  }
}

function flattenRules(rules) {
  return rules.flatMap((rule) => (rule.cssRules && !rule.selectorText ? flattenRules(Array.from(rule.cssRules)) : [rule]));
}

function removesOutline(style) {
  const outline = (style.getPropertyValue("outline") || "").trim();
  const outlineStyle = (style.getPropertyValue("outline-style") || "").trim();
  const outlineWidth = (style.getPropertyValue("outline-width") || "").trim();
  return /^(none|0|0px)(\s|$)/.test(outline) || outlineStyle === "none" || /^0(px)?$/.test(outlineWidth);
}

function compensates(style) {
  const shadow = (style.getPropertyValue("box-shadow") || "").trim();
  const outline = (style.getPropertyValue("outline") || "").trim();
  return (shadow && shadow !== "none") || ["border", "border-color", "border-bottom", "background", "background-color", "text-decoration"]
    .some((name) => (style.getPropertyValue(name) || "").trim()) || (outline && !/^(none|0|0px)(\s|$)/.test(outline));
}

function focusBases(selectorText) {
  return selectorText.split(",").map((part) => part.trim())
    .filter((part) => /:focus(?!-within)/.test(part))
    .map((part) => part.replace(/:focus-visible|:focus(?!-within)/g, "").trim() || "*");
}

function matchesAny(element, selectors) {
  return selectors.some((selector) => {
    try {
      return element.matches(selector);
    } catch (_error) {
      return false;
    }
  });
}

function focusInvisible(engine) {
  const removing = [];
  const restoring = [];
  Array.from(document.styleSheets || []).forEach((sheet) => {
    flattenRules(styleRules(sheet)).forEach((rule) => {
      if (!rule.selectorText || !rule.style || !/:focus/.test(rule.selectorText)) return;
      const bases = focusBases(rule.selectorText);
      if (!bases.length) return;
      if (compensates(rule.style)) restoring.push(...bases);
      else if (removesOutline(rule.style)) removing.push(...bases);
    });
  });
  return tabCandidates(engine).filter((element) => {
    const inline = element.style && removesOutline(element.style) && !compensates(element.style);
    return (inline || matchesAny(element, removing)) && !matchesAny(element, restoring);
  }).slice(0, MAX_OWN_NODES);
}

function result(rule, nodes) {
  return {
    ruleId: rule.id,
    source: "FakeData",
    outcome: "violation",
    impact: rule.impact,
    tags: rule.tags,
    help: "",
    description: "",
    nodes
  };
}

export function ownChecks(selectorEngine) {
  const rule = (id) => OWN_RULES.find((item) => item.id === id);
  const errors = unlinkedErrors(selectorEngine);
  const clicks = clickWithoutKeyboard(selectorEngine);
  const found = [
    [rule("fakedata-placeholder-label"), placeholderOnly(selectorEngine).map((field) => toNode(selectorEngine, field, field.getAttribute("placeholder")))],
    [rule("fakedata-error-unlinked"), errors.map(({ field, text }) => toNode(selectorEngine, field, text.slice(0, 80)))],
    [rule("fakedata-invalid-without-message"), invalidWithoutMessage(selectorEngine, new Set(errors.map(({ field }) => field))).map((field) => toNode(selectorEngine, field))],
    [rule("fakedata-click-no-keyboard"), clicks.map((element) => toNode(selectorEngine, element))],
    [rule("fakedata-pointer-no-keyboard"), pointerWithoutKeyboard(selectorEngine, new Set(clicks)).map((element) => toNode(selectorEngine, element))],
    [rule("fakedata-focus-invisible"), focusInvisible(selectorEngine).map((element) => toNode(selectorEngine, element))]
  ];
  return found.filter(([, nodes]) => nodes.length).map(([item, nodes]) => result(item, nodes.slice(0, MAX_OWN_NODES)));
}

// ---------- ordem do Tab ----------

function tabCandidates(engine) {
  return Array.from(document.querySelectorAll(TAB_CANDIDATES)).filter((element) =>
    element.tabIndex >= 0 && !isOwnControl(element) && !element.disabled && !element.closest("[inert]") &&
    !(element.matches("input[type='hidden']")) && engine.visible(element));
}

// Num grupo de botões de opção, o Tab para só no marcado (ou no primeiro, se nenhum estiver).
function radioStops(elements) {
  const groups = new Map();
  elements.forEach((element) => {
    if (!element.matches("input[type='radio'][name]")) return;
    const key = `${element.form ? Array.prototype.indexOf.call(document.forms, element.form) : -1}|${element.name}`;
    const group = groups.get(key) || [];
    group.push(element);
    groups.set(key, group);
  });
  const skipped = new Set();
  groups.forEach((group) => {
    const stop = group.find((radio) => radio.checked) || group[0];
    group.forEach((radio) => { if (radio !== stop) skipped.add(radio); });
  });
  return elements.filter((element) => !skipped.has(element));
}

export function tabOrder(selectorEngine) {
  const candidates = radioStops(tabCandidates(selectorEngine));
  const positive = candidates.filter((element) => element.tabIndex > 0)
    .map((element, index) => ({ element, index }))
    .sort((a, b) => a.element.tabIndex - b.element.tabIndex || a.index - b.index)
    .map(({ element }) => element);
  const natural = candidates.filter((element) => element.tabIndex === 0);
  return [...positive, ...natural].slice(0, MAX_TAB_ITEMS).map((element) => ({
    path: elementPath(element),
    selector: selectorOf(selectorEngine, element),
    label: shortLabel(element),
    tag: element.tagName.toLowerCase()
  }));
}

// ---------- valores dos campos (fonte única) ----------

const SKIPPED_INPUTS = new Set(["submit", "button", "reset", "image", "checkbox", "radio"]);

// Todos os elementos do documento, entrando em shadow DOM aberto.
function allElements(root = document) {
  const found = [];
  const visit = (scope) => {
    scope.querySelectorAll("*").forEach((element) => {
      found.push(element);
      if (element.shadowRoot) visit(element.shadowRoot);
    });
  };
  visit(root);
  return found;
}

function fieldEntries(element) {
  const tag = element.localName;
  const entries = [];
  if (tag === "input" && !SKIPPED_INPUTS.has(String(element.type || "").toLowerCase())) {
    entries.push({ type: String(element.type || "text").toLowerCase(), value: element.value });
    Array.from(element.files || []).forEach((file) => entries.push({ type: "file", value: file.name }));
  } else if (tag === "textarea") {
    entries.push({ type: "textarea", value: element.value });
  } else if (tag === "select") {
    Array.from(element.selectedOptions || []).forEach((option) => {
      entries.push({ type: "option", value: option.value }, { type: "option", value: option.label || option.textContent });
    });
  } else if ((tag === "meter" || (tag === "progress" && element.hasAttribute("value"))) && typeof element.value === "number") {
    entries.push({ type: "number", value: String(element.value) });
  } else if (tag.includes("-") && (typeof element.value === "string" || typeof element.value === "number")) {
    // Componente próprio com propriedade value (form-associated custom element).
    entries.push({ type: "custom", value: String(element.value) });
  }
  ["aria-valuetext", "aria-valuenow"].forEach((name) => {
    if (element.hasAttribute(name)) entries.push({ type: name === "aria-valuenow" ? "number" : "text", value: element.getAttribute(name) });
  });
  return entries;
}

// Formas em que os valores atuais dos campos podem aparecer. Só em memória: vão na resposta
// interna para a extensão e são descartadas depois que o relatório é limpo.
export function collectFieldSecrets() {
  const entries = [];
  allElements().forEach((element) => {
    if (element.closest(OWN_CONTROL)) return;
    entries.push(...fieldEntries(element));
  });
  return secretVariants(entries);
}

// ---------- axe-core ----------

// Checagens que falharam, para a extensão montar o "como corrigir" em português com textos
// fixos (data/axe-texts-pt-br.js). Só id e variante: a mensagem montada pelo axe pode embutir
// valores de atributos da página (ex.: aria-valuetext="..."), então não sai daqui.
// "none" que falhou entra junto com "all": as duas pedem que todos os pontos sejam corrigidos.
function failedChecks(list) {
  return (list || []).map((check) => ({
    id: String(check.id || ""),
    key: check.data && typeof check.data === "object" && typeof check.data.messageKey === "string" ? check.data.messageKey : ""
  }));
}

function axeNode(selectorEngine, node) {
  const element = node.element instanceof Element ? node.element : null;
  return {
    selector: element ? selectorOf(selectorEngine, element) : null,
    html: element ? sanitizedSnippet(element) : sanitizeHtmlString(node.html),
    summary: "",
    checks: { any: failedChecks(node.any), all: [...failedChecks(node.all), ...failedChecks(node.none)] },
    label: element ? shortLabel(element) : ""
  };
}

function axeResults(selectorEngine, list, outcome) {
  return (list || []).map((rule) => ({
    ruleId: rule.id,
    source: "axe-core",
    outcome,
    impact: rule.impact || null,
    tags: rule.tags || [],
    // Os textos vêm dos catálogos da extensão (pt-BR), não da página.
    help: "",
    description: "",
    nodes: (rule.nodes || [])
      .filter((node) => !(node.element instanceof Element && isOwnControl(node.element)))
      .map((node) => axeNode(selectorEngine, node))
  })).filter((item) => item.nodes.length);
}

function ruleOutcomes(results, own) {
  const outcomes = [];
  [["violations", "violation"], ["incomplete", "incomplete"], ["passes", "pass"], ["inapplicable", "inapplicable"]]
    .forEach(([key, outcome]) => (results[key] || []).forEach((rule) => outcomes.push({ id: rule.id, tags: rule.tags || [], outcome })));
  OWN_RULES.forEach((rule) => outcomes.push({
    id: rule.id,
    tags: rule.tags,
    outcome: own.some((item) => item.ruleId === rule.id) ? "violation" : "pass"
  }));
  return outcomes;
}

export async function runPageAudit({ axe, selectorEngine, readerPaths = [] }) {
  if (!axe || typeof axe.run !== "function") throw new Error("O axe-core não foi carregado na página.");
  const started = performance.now();
  const secrets = collectFieldSecrets();
  currentMatcher = createSecretMatcher(secrets);
  // Sem mensagens para outros frames: o axe roda só no documento principal (iframes: false) e
  // não deve conversar com nenhum script de iframe da página.
  if (typeof axe.frameMessenger === "function") axe.frameMessenger({ open: () => () => {}, post: () => false });
  const results = await axe.run({ exclude: [[OWN_CONTROL]] }, {
    runOnly: { type: "tag", values: RUN_TAGS },
    resultTypes: ["violations", "incomplete"],
    iframes: false,
    elementRef: true,
    // O pré-carregamento padrão inclui o CSSOM, que baixa por XMLHttpRequest as folhas de estilo
    // de outra origem: seria rede nova saindo da extensão. "media" só espera os metadados de
    // áudio e vídeo com autoplay que a própria página já carrega.
    preload: { assets: ["media"] }
  });
  const own = ownChecks(selectorEngine);
  const tab = tabOrder(selectorEngine);
  const selectorsByPath = {};
  const namesByPath = {};
  const paths = [...new Set([...(Array.isArray(readerPaths) ? readerPaths : []), ...tab.map((item) => item.path)])];
  paths.forEach((path) => {
    const element = resolvePath(path);
    const selector = selectorOf(selectorEngine, element);
    if (selector) selectorsByPath[path] = selector;
    const name = rebuiltName(element);
    if (name != null) namesByPath[path] = name;
  });
  currentMatcher = createSecretMatcher([]);
  return {
    page: { title: document.title || "", url: window.location.href },
    axeVersion: axe.version || "",
    durationMs: Math.round(performance.now() - started),
    rules: ruleOutcomes(results, own),
    results: [
      ...axeResults(selectorEngine, results.violations, "violation"),
      ...axeResults(selectorEngine, results.incomplete, "incomplete"),
      ...own
    ],
    selectorsByPath,
    // Nomes refeitos sem o conteúdo dos campos (rótulo ou referência com campo dentro).
    namesByPath,
    // Contêineres do próprio FakeData: a extensão os tira da ordem de leitura.
    ownControlPaths: Array.from(document.querySelectorAll(OWN_CONTROL))
      .filter((element) => !(element.parentElement && element.parentElement.closest(OWN_CONTROL)))
      .map(elementPath)
      .filter((path) => path != null),
    tabOrder: tab,
    // Mensagem interna (content script → extensão): usada só para limpar o relatório e
    // descartada em seguida. Nunca entra no relatório, no storage nem em log.
    secrets
  };
}
