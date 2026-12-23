// Auditoria de acessibilidade do lado da página. Carregado sob demanda pelo content script
// (import dinâmico, por isso está em web_accessible_resources) quando a aba Acessibilidade
// pede uma análise. O axe-core já foi injetado no mesmo mundo isolado pela extensão
// (chrome.scripting.executeScript) e chega aqui como parâmetro: a página não o enxerga.
//
// Além do axe-core, faz as checagens que ele não cobre (origem "FakeData"), calcula o seletor
// de cada elemento com o selector-engine (regras de seletor do projeto, sem classes CSS) e a
// ordem do Tab. Tudo volta como dado serializável; nada sai do navegador.
//
// Valores dos campos: a página é a fonte única. Os valores atuais dos campos do documento
// (inclusive ocultos e em shadow DOM aberto; não botões, checkbox e radio, cujo value é do site)
// são lidos no começo e de novo no fim da análise, e as duas listas se juntam. As formas em que
// eles podem aparecer vão só na resposta interna para a extensão, que limpa o relatório inteiro
// com elas (domain/a11y-field-values.js) e as descarta. Aqui elas servem para limpar trechos e
// rótulos ANTES do corte de tamanho e para recalcular o seletor que espelharia um valor.
//
// Estado: nada fica em variável de módulo. Cada análise tem o seu contexto (auditContext), que
// leva o casador de valores e as pendências de acabamento, e some no fim da chamada.
//
// DOM clobbering: num <form>, um campo com name="closest" (ou id, getAttribute…) esconde o membro
// do próprio form, e no document um <img name="querySelectorAll"> faz o mesmo. Todo acesso ao
// DOM aqui passa pelos protótipos (objeto dom, abaixo), nunca pelo membro do elemento.
import { buildFieldSecrets, createSecretMatcher, FIELD_SECRET_LIMITS } from "./domain/a11y-field-values.js";

// Elementos do próprio FakeData na página (botões flutuantes, aviso de atalho).
const OWN_CONTROL = "[data-fakedata-control]";
const RUN_TAGS = ["wcag2a", "wcag2aa", "wcag2aaa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const MAX_OWN_NODES = 50;
const MAX_TAB_ITEMS = 500;
const MAX_HTML = 400;
const MAX_LABEL = 80;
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

// ---------- DOM pelos protótipos (contra DOM clobbering) ----------

const members = new Map();
function member(owner, name) {
  const key = `${owner}.${name}`;
  if (!members.has(key)) {
    let proto = window[owner] && window[owner].prototype;
    while (proto && !Object.prototype.hasOwnProperty.call(proto, name)) proto = Object.getPrototypeOf(proto);
    members.set(key, proto ? Object.getOwnPropertyDescriptor(proto, name) : null);
  }
  return members.get(key);
}
const read = (owner, name) => (target) => {
  const descriptor = member(owner, name);
  return descriptor && descriptor.get ? descriptor.get.call(target) : undefined;
};
const invoke = (owner, name) => (target, ...args) => member(owner, name).value.apply(target, args);
const ownerOf = (node) => (node.nodeType === 9 ? "Document" : node.nodeType === 11 ? "DocumentFragment" : "Element");

const dom = {
  closest: invoke("Element", "closest"),
  matches: invoke("Element", "matches"),
  getAttribute: invoke("Element", "getAttribute"),
  hasAttribute: invoke("Element", "hasAttribute"),
  setAttribute: invoke("Element", "setAttribute"),
  removeAttribute: invoke("Element", "removeAttribute"),
  attributes: (element) => Array.from(read("Element", "attributes")(element) || []),
  localName: read("Element", "localName"),
  outerHTML: read("Element", "outerHTML"),
  shadowRoot: read("Element", "shadowRoot"),
  children: (node) => Array.from(read(ownerOf(node), "children")(node) || []),
  parentElement: read("Node", "parentElement"),
  textContent: read("Node", "textContent"),
  setTextContent: (node, text) => member("Node", "textContent").set.call(node, text),
  contains: invoke("Node", "contains"),
  rootNode: invoke("Node", "getRootNode"),
  all: (root, selector) => Array.from(invoke(ownerOf(root), "querySelectorAll")(root, selector)),
  first: (root, selector) => invoke(ownerOf(root), "querySelector")(root, selector),
  descendantCount: (element) => invoke("Element", "getElementsByTagName")(element, "*").length,
  remove: invoke("Element", "remove"),
  // Membros de HTMLElement (tabIndex, style) só valem em elementos HTML; SVG usa o próprio.
  tabIndex: (element) => (element instanceof window.HTMLElement ? read("HTMLElement", "tabIndex")(element) : element.tabIndex),
  style: (element) => (element instanceof window.HTMLElement ? read("HTMLElement", "style")(element) : element.style),
  documentElement: () => read("Document", "documentElement")(document),
  body: () => read("Document", "body")(document),
  title: () => read("Document", "title")(document),
  styleSheets: () => Array.from(read("Document", "styleSheets")(document) || []),
  forms: () => Array.from(read("Document", "forms")(document) || []),
  byId: (id) => invoke("Document", "getElementById")(document, id),
  // Cópias para limpar trechos e textos: num documento à parte, sem janela. Ali imagem, vídeo e
  // áudio não baixam nada, troca de src não faz requisição e construtor de componente da página
  // não roda (cloneNode no documento vivo faria as três coisas).
  inertCopy: (node, deep) => {
    const implementation = read("Document", "implementation")(document);
    const inert = invoke("DOMImplementation", "createHTMLDocument")(implementation, "");
    return invoke("Document", "importNode")(inert, node, deep);
  },
  inertElement: (tag) => {
    const implementation = read("Document", "implementation")(document);
    const inert = invoke("DOMImplementation", "createHTMLDocument")(implementation, "");
    return invoke("Document", "createElement")(inert, tag);
  }
};

// ---------- caminho do elemento (para juntar com a árvore do chrome.debugger) ----------

export function elementPath(element) {
  if (!element || dom.rootNode(element) !== document) return null;
  const parts = [];
  let node = element;
  const html = dom.documentElement();
  while (node && node !== html) {
    const parent = dom.parentElement(node);
    if (!parent) return null;
    parts.unshift(dom.children(parent).indexOf(node));
    node = parent;
  }
  return parts.join(".");
}

export function resolvePath(path) {
  if (typeof path !== "string") return null;
  let node = dom.documentElement();
  if (path === "") return node;
  for (const part of path.split(".")) {
    if (!/^\d+$/.test(part)) return null;
    node = node && dom.children(node)[Number(part)];
    if (!node) return null;
  }
  return node;
}

// ---------- utilidades ----------

function textOf(element) {
  return String(dom.textContent(element) || "").replace(/\s+/g, " ").trim();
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
  if (root !== self && dom.matches(root, VALUE_FIELDS)) return true;
  return dom.all(root, VALUE_FIELDS).some((field) => field !== self);
}

// Texto do elemento sem nenhum campo dentro (nem o valor, nem as opções da lista).
function textWithoutFields(root) {
  if (dom.matches(root, VALUE_FIELDS)) return "";
  const clone = dom.inertCopy(root, true);
  dom.all(clone, `${VALUE_FIELDS}, script, style, template`).forEach((field) => dom.remove(field));
  return textOf(clone);
}

// Texto visível do elemento sem o que foi digitado. Elemento grande (html, body) não ganha
// rótulo: o texto dele seria a página inteira.
function visibleTextWithoutValues(element) {
  if (dom.matches(element, "input, textarea, select") || dom.descendantCount(element) > LARGE_ELEMENT) return "";
  return textWithoutFields(element);
}

function idRefs(element, attribute) {
  return (dom.getAttribute(element, attribute) || "").split(/\s+/).filter(Boolean)
    .map((id) => dom.byId(id))
    .filter(Boolean);
}

// Nome acessível refeito quando ele viria de um rótulo, referência ou conteúdo com campo dentro:
// o texto sem o campo, em vez de procurar o valor no nome do Chrome. null = o nome não depende
// de campo e fica o da árvore.
export function rebuiltName(element) {
  if (!element || dom.rootNode(element) !== document) return null;
  const refs = idRefs(element, "aria-labelledby");
  if (refs.length) return refs.some((ref) => hasValueField(ref, element)) ? refs.map(textWithoutFields).join(" ").replace(/\s+/g, " ").trim() : null;
  if ((dom.getAttribute(element, "aria-label") || "").trim()) return null;
  const labels = dom.localName(element) === "form" ? [] : Array.from(element.labels || []);
  if (labels.length) return labels.some((label) => hasValueField(label, element)) ? labels.map(textWithoutFields).join(" ").replace(/\s+/g, " ").trim() : null;
  if (dom.matches(element, VALUE_FIELDS) || dom.descendantCount(element) > LARGE_ELEMENT * 20) return null;
  return hasValueField(element, element) ? textWithoutFields(element) : null;
}

// Rótulo inteiro: o corte de 80 caracteres acontece só no acabamento, depois da limpeza dos
// valores (cortar antes deixaria pedaço de valor, como "529.982.247…").
function fullLabel(element) {
  const attr = (name) => dom.getAttribute(element, name);
  const text = attr("aria-label") || visibleTextWithoutValues(element) || attr("alt") ||
    attr("placeholder") || attr("name") || attr("title") || "";
  return text.trim();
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
  const tag = dom.localName(node);
  return FIELD_TAGS.has(tag) || tag.includes("-") || FIELD_ROLES.has((dom.getAttribute(node, "role") || "").trim());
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
  dom.attributes(node).forEach((attribute) => {
    const name = attribute.name.toLowerCase();
    if (STATE_ATTRIBUTES.has(name) || name.startsWith("on")) dom.removeAttribute(node, attribute.name);
    else if (name === "srcdoc") dom.setAttribute(node, attribute.name, "");
    else if (URL_ATTRIBUTES.has(name)) dom.setAttribute(node, attribute.name, stripUrl(attribute.value));
    else if (name === "srcset" || name === "imagesrcset") dom.setAttribute(node, attribute.name, stripSrcset(attribute.value));
    else if (VALUE_ATTRIBUTE.test(name)) dom.setAttribute(node, attribute.name, MASKED_VALUE);
    else if (fieldLike && !FIELD_ATTRIBUTES.has(name) && !name.startsWith("aria-")) dom.removeAttribute(node, attribute.name);
  });
  const tag = dom.localName(node);
  if (tag === "textarea") dom.setTextContent(node, "");
  if (tag === "template" && node.content) scrubTree(node.content);
}

function scrubTree(root) {
  const nodes = root.nodeType === 1 ? [root, ...dom.all(root, "*")] : dom.all(root, "*");
  nodes.forEach((node) => scrubElement(node));
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

// Trecho limpo e inteiro (sem o corte de tamanho).
export function sanitizedHtml(element) {
  if (!element || element.nodeType !== 1) return "";
  // Elemento grande (html, body, região inteira): só a etiqueta de abertura, sem clonar a página.
  const large = dom.descendantCount(element) > LARGE_ELEMENT;
  const clone = dom.inertCopy(element, !large);
  scrubTree(clone);
  const html = dom.outerHTML(clone) || "";
  return large ? html.replace(/<\/[^>]+>$/, "…") : html;
}

// Trecho com os valores conhecidos trocados por *** e só então cortado em 400 caracteres.
export function sanitizedSnippet(element, matcher = createSecretMatcher([])) {
  return truncate(matcher.mask(sanitizedHtml(element)), MAX_HTML);
}

// Trecho que chega só como texto (sem referência ao elemento): interpretado num <template>,
// que não executa script nem carrega imagem, e limpo do mesmo jeito.
function fullHtmlFromString(html) {
  const template = dom.inertElement("template");
  template.innerHTML = String(html || "");
  scrubTree(template.content);
  return template.innerHTML;
}

export function sanitizeHtmlString(html, matcher = createSecretMatcher([])) {
  return truncate(matcher.mask(fullHtmlFromString(html)), MAX_HTML);
}

function isOwnControl(element) {
  return Boolean(dom.closest(element, OWN_CONTROL));
}

// ---------- contexto da análise ----------

// Um por análise: casador de valores, motor de seletores e o que falta acabar (limpar e cortar
// trechos e rótulos, conferir seletores) quando a lista final de valores estiver pronta.
function auditContext(selectorEngine, matcher = createSecretMatcher([])) {
  return {
    isAuditContext: true,
    engine: selectorEngine,
    matcher,
    pending: [],
    visible(element) {
      try {
        return Boolean(selectorEngine.visible(element));
      } catch (_error) {
        return false;
      }
    }
  };
}

function contextOf(engineOrContext, matcher) {
  return engineOrContext && engineOrContext.isAuditContext ? engineOrContext : auditContext(engineOrContext, matcher);
}

// Atributos do elemento (inclusive id) cujo valor contém o valor de algum campo.
function valueAttributes(element, matcher) {
  const names = new Set();
  dom.attributes(element).forEach((attribute) => {
    if (matcher.contains(attribute.value, { attribute: attribute.name })) names.add(attribute.name.toLowerCase());
  });
  return names;
}

// O seletor usa algum desses atributos? Os candidatos do selector-engine são montados com os
// atributos do próprio elemento: "#id" no começo ou "[nome=" / "[nome*=".
function usesAttributes(selector, names) {
  for (const name of names) {
    if (name === "id" ? selector.startsWith("#") : selector.includes(`[${name}=`) || selector.includes(`[${name}*=`)) return true;
  }
  return false;
}

function cssIdent(text) {
  return window.CSS && typeof window.CSS.escape === "function" ? window.CSS.escape(text) : text;
}

// Caminho só com tags a partir do body (nth-of-type em cada nível): único e sem nenhum texto da
// página. É o seletor de reserva quando todos os candidatos levariam um valor.
export function tagPath(element) {
  const parts = [];
  const body = dom.body();
  const html = dom.documentElement();
  let node = element;
  while (node && node.nodeType === 1 && node !== body && node !== html) {
    const parent = dom.parentElement(node);
    const tag = dom.localName(node);
    const same = parent ? dom.children(parent).filter((child) => dom.localName(child) === tag) : [node];
    parts.unshift(same.length > 1 ? `${cssIdent(tag)}:nth-of-type(${same.indexOf(node) + 1})` : cssIdent(tag));
    node = parent;
  }
  if (node === body) parts.unshift("body");
  else if (node === html) parts.unshift("html");
  return parts.join(" > ");
}

function selectorOf(ctx, element) {
  if (!element || dom.rootNode(element) !== document) return null;
  // Sem o atributo value no seletor: alguns frameworks espelham nele o que foi digitado
  // (inclusive em senha). E nenhum candidato com atributo igual ao valor de algum campo: o
  // seletor vai para relatórios e exportações e não é mascarado (o Localizar precisa dele).
  const unsafe = valueAttributes(element, ctx.matcher);
  let selector = null;
  try {
    selector = ctx.engine.selectorFor(element, { allowTypedValue: false, rejectSelector: (candidate) => usesAttributes(candidate, unsafe) }).selector || null;
  } catch (_error) {
    selector = null;
  }
  if (!selector || usesAttributes(selector, unsafe) || !findsOnly(selector, element)) selector = tagPath(element);
  // Conferido de novo no acabamento, com a lista final de valores (lida também no fim).
  return selector;
}

// Regra do projeto: todo seletor acha exatamente o elemento (o fallback do selector-engine pode
// devolver um caminho que acha mais de um).
function findsOnly(selector, element) {
  try {
    const found = dom.all(document, selector);
    return found.length === 1 && found[0] === element;
  } catch (_error) {
    return false;
  }
}

// Registra um objeto que vai para o relatório e tem campos a acabar no fim da análise.
function track(ctx, item, element) {
  ctx.pending.push({ item, element });
  return item;
}

function finish(ctx, matcher) {
  ctx.pending.forEach(({ item, element }) => {
    if (typeof item.html === "string") item.html = truncate(matcher.mask(item.html), MAX_HTML);
    if (typeof item.label === "string") item.label = matcher.mask(item.label).trim().slice(0, MAX_LABEL);
    if (typeof item.selector === "string" && element && (usesAttributes(item.selector, valueAttributes(element, matcher)) || !findsOnly(item.selector, element))) {
      item.selector = tagPath(element);
    }
  });
  ctx.pending = [];
}

function idRefsText(element, attribute) {
  return idRefs(element, attribute).map(textOf).join(" ").trim();
}

function isDisabled(element) {
  return element.disabled === true || dom.getAttribute(element, "aria-disabled") === "true" || Boolean(dom.closest(element, "[inert]"));
}

function toNode(ctx, element, label = fullLabel(element)) {
  return track(ctx, { selector: selectorOf(ctx, element), html: sanitizedHtml(element), summary: "", label: String(label || "") }, element);
}

// ---------- checagens próprias ----------

function placeholderOnly(engine) {
  return dom.all(document, TEXT_FIELDS).filter((field) => {
    if (isOwnControl(field) || !engine.visible(field)) return false;
    if (!(dom.getAttribute(field, "placeholder") || "").trim()) return false;
    if ((dom.getAttribute(field, "aria-label") || "").trim() || idRefsText(field, "aria-labelledby")) return false;
    if ((dom.getAttribute(field, "title") || "").trim()) return false;
    return !Array.from(field.labels || []).some((label) => textOf(label));
  });
}

function looksLikeError(element) {
  if (dom.getAttribute(element, "role") === "alert") return true;
  const hint = `${dom.getAttribute(element, "id") || ""} ${dom.getAttribute(element, "class") || ""}`;
  return ERROR_WORDS.test(hint);
}

// Campo dono da mensagem: o mais perto subindo até 3 níveis, num bloco com um único campo.
function fieldForMessage(message) {
  let container = dom.parentElement(message);
  for (let level = 0; container && level < 3; level += 1, container = dom.parentElement(container)) {
    const fields = dom.all(container, FORM_FIELDS).filter((field) => !dom.contains(message, field));
    if (fields.length === 1) return fields[0];
    if (fields.length > 1) return null;
  }
  return null;
}

function describedIds(field) {
  return new Set(`${dom.getAttribute(field, "aria-describedby") || ""} ${dom.getAttribute(field, "aria-errormessage") || ""}`
    .split(/\s+/).filter(Boolean));
}

function isLinked(field, message) {
  const ids = describedIds(field);
  if (!ids.size) return false;
  return [...ids].some((id) => {
    const target = dom.byId(id);
    return target && (target === message || dom.contains(target, message) || dom.contains(message, target));
  });
}

function unlinkedErrors(engine) {
  const found = [];
  const seen = new Set();
  const body = dom.body();
  (body ? dom.all(body, "*") : []).forEach((message) => {
    if (!looksLikeError(message) || isOwnControl(message) || dom.closest(message, "label")) return;
    if (dom.matches(message, FORM_FIELDS) || dom.first(message, FORM_FIELDS)) return;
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
  return dom.all(document, "[aria-invalid='true']").filter((field) =>
    !alreadyFlagged.has(field) && !isOwnControl(field) && engine.visible(field) &&
    !idRefsText(field, "aria-describedby") && !idRefsText(field, "aria-errormessage"));
}

function isKeyboardReachable(element) {
  return dom.matches(element, NATIVE_FOCUSABLE) || dom.hasAttribute(element, "tabindex");
}

function hasFocusableRelative(element) {
  const parent = dom.parentElement(element);
  return Boolean(dom.first(element, TAB_CANDIDATES)) || Boolean(parent && dom.closest(parent, TAB_CANDIDATES));
}

function clickWithoutKeyboard(engine) {
  return dom.all(document, `[onclick], ${INTERACTIVE_ROLES}`).filter((element) => {
    if (element === dom.body() || element === dom.documentElement()) return false;
    if (isOwnControl(element) || isKeyboardReachable(element) || isDisabled(element)) return false;
    if (dom.matches(element, "label") || !engine.visible(element)) return false;
    // onclick num invólucro com botão dentro: o teclado usa o botão.
    if (!dom.matches(element, INTERACTIVE_ROLES) && hasFocusableRelative(element)) return false;
    return true;
  });
}

function pointerWithoutKeyboard(engine, alreadyFlagged) {
  const found = [];
  const body = dom.body();
  const elements = body ? dom.all(body, "*") : [];
  for (const element of elements) {
    if (found.length >= MAX_OWN_NODES) break;
    if (alreadyFlagged.has(element) || isOwnControl(element) || dom.matches(element, "label, label *, option")) continue;
    if (window.getComputedStyle(element).cursor !== "pointer") continue;
    const parent = dom.parentElement(element);
    if (parent && window.getComputedStyle(parent).cursor === "pointer") continue;
    if (isKeyboardReachable(element) || hasFocusableRelative(element) || isDisabled(element)) continue;
    const text = textOf(element);
    if ((!text && !dom.first(element, "img, svg")) || text.length > 80 || !engine.visible(element)) continue;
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
      return dom.matches(element, selector);
    } catch (_error) {
      return false;
    }
  });
}

function focusInvisible(engine) {
  const removing = [];
  const restoring = [];
  dom.styleSheets().forEach((sheet) => {
    flattenRules(styleRules(sheet)).forEach((rule) => {
      if (!rule.selectorText || !rule.style || !/:focus/.test(rule.selectorText)) return;
      const bases = focusBases(rule.selectorText);
      if (!bases.length) return;
      if (compensates(rule.style)) restoring.push(...bases);
      else if (removesOutline(rule.style)) removing.push(...bases);
    });
  });
  return tabCandidates(engine).filter((element) => {
    const style = dom.style(element);
    const inline = style && removesOutline(style) && !compensates(style);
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

// selectorEngine: o módulo selector-engine (uso avulso, acaba os nós na hora) ou o contexto de
// uma análise (runPageAudit acaba tudo no fim, com a lista final de valores).
export function ownChecks(selectorEngine, matcher) {
  const ctx = contextOf(selectorEngine, matcher);
  const rule = (id) => OWN_RULES.find((item) => item.id === id);
  const errors = unlinkedErrors(ctx);
  const clicks = clickWithoutKeyboard(ctx);
  const found = [
    [rule("fakedata-placeholder-label"), placeholderOnly(ctx).map((field) => toNode(ctx, field, dom.getAttribute(field, "placeholder")))],
    [rule("fakedata-error-unlinked"), errors.map(({ field, text }) => toNode(ctx, field, text))],
    [rule("fakedata-invalid-without-message"), invalidWithoutMessage(ctx, new Set(errors.map(({ field }) => field))).map((field) => toNode(ctx, field))],
    [rule("fakedata-click-no-keyboard"), clicks.map((element) => toNode(ctx, element))],
    [rule("fakedata-pointer-no-keyboard"), pointerWithoutKeyboard(ctx, new Set(clicks)).map((element) => toNode(ctx, element))],
    [rule("fakedata-focus-invisible"), focusInvisible(ctx).map((element) => toNode(ctx, element))]
  ];
  const results = found.filter(([, nodes]) => nodes.length).map(([item, nodes]) => result(item, nodes.slice(0, MAX_OWN_NODES)));
  if (ctx !== selectorEngine) finish(ctx, ctx.matcher);
  return results;
}

// ---------- ordem do Tab ----------

function tabCandidates(engine) {
  return dom.all(document, TAB_CANDIDATES).filter((element) =>
    dom.tabIndex(element) >= 0 && !isOwnControl(element) && element.disabled !== true && !dom.closest(element, "[inert]") &&
    !(dom.matches(element, "input[type='hidden']")) && engine.visible(element));
}

// Num grupo de botões de opção, o Tab para só no marcado (ou no primeiro, se nenhum estiver).
function radioStops(elements) {
  const groups = new Map();
  elements.forEach((element) => {
    if (!dom.matches(element, "input[type='radio'][name]")) return;
    const key = `${element.form ? dom.forms().indexOf(element.form) : -1}|${dom.getAttribute(element, "name")}`;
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

export function tabOrder(selectorEngine, matcher) {
  const ctx = contextOf(selectorEngine, matcher);
  const candidates = radioStops(tabCandidates(ctx));
  const positive = candidates.filter((element) => dom.tabIndex(element) > 0)
    .map((element, index) => ({ element, index }))
    .sort((a, b) => dom.tabIndex(a.element) - dom.tabIndex(b.element) || a.index - b.index)
    .map(({ element }) => element);
  const natural = candidates.filter((element) => dom.tabIndex(element) === 0);
  const items = [...positive, ...natural].slice(0, MAX_TAB_ITEMS).map((element) => track(ctx, {
    path: elementPath(element),
    selector: selectorOf(ctx, element),
    label: fullLabel(element),
    tag: dom.localName(element)
  }, element));
  if (ctx !== selectorEngine) finish(ctx, ctx.matcher);
  return items;
}

// ---------- valores dos campos (fonte única) ----------

const SKIPPED_INPUTS = new Set(["submit", "button", "reset", "image", "checkbox", "radio"]);

// Todos os elementos do documento, entrando em shadow DOM aberto.
function allElements(root = document) {
  const found = [];
  const visit = (scope) => {
    dom.all(scope, "*").forEach((element) => {
      found.push(element);
      const shadow = dom.shadowRoot(element);
      if (shadow) visit(shadow);
    });
  };
  visit(root);
  return found;
}

function fieldEntries(element) {
  const tag = dom.localName(element);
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
  } else if ((tag === "meter" || (tag === "progress" && dom.hasAttribute(element, "value"))) && typeof element.value === "number") {
    entries.push({ type: "number", value: String(element.value) });
  } else if (tag !== "form" && tag.includes("-") && (typeof element.value === "string" || typeof element.value === "number")) {
    // Componente próprio com propriedade value (form-associated custom element).
    entries.push({ type: "custom", value: String(element.value) });
  }
  ["aria-valuetext", "aria-valuenow"].forEach((name) => {
    if (dom.hasAttribute(element, name)) entries.push({ type: name === "aria-valuenow" ? "number" : "text", value: dom.getAttribute(element, name) });
  });
  return entries;
}

function collectFieldEntries() {
  const entries = [];
  allElements().forEach((element) => {
    if (isOwnControl(element)) return;
    entries.push(...fieldEntries(element));
  });
  return entries;
}

// Formas em que os valores atuais dos campos podem aparecer. Só em memória: vão na resposta
// interna para a extensão e são descartadas depois que o relatório é limpo.
export function collectFieldSecrets(limits = FIELD_SECRET_LIMITS) {
  return buildFieldSecrets(collectFieldEntries(), limits).secrets;
}

function uniqueEntries(entries) {
  const seen = new Set();
  return entries.filter((entry) => {
    const key = `${entry.type}|${entry.value}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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

function axeNode(ctx, node) {
  const element = node.element instanceof window.Element ? node.element : null;
  return track(ctx, {
    selector: element ? selectorOf(ctx, element) : null,
    html: element ? sanitizedHtml(element) : fullHtmlFromString(node.html),
    summary: "",
    checks: { any: failedChecks(node.any), all: [...failedChecks(node.all), ...failedChecks(node.none)] },
    label: element ? fullLabel(element) : ""
  }, element);
}

function axeResults(ctx, list, outcome) {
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
      .filter((node) => !(node.element instanceof window.Element && isOwnControl(node.element)))
      .map((node) => axeNode(ctx, node))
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

// Formulários em que um campo esconde um membro do DOM (name="getAttribute", id="closest"…):
// o axe-core lê esses membros direto e quebraria; ficam fora do axe (as checagens próprias,
// que usam os protótipos, continuam).
const DOM_MEMBER_OWNERS = ["Element", "HTMLElement", "Node", "EventTarget", "HTMLFormElement"];
function clobberedForms() {
  return dom.forms().filter((form) => dom.all(form, "[name], [id]").some((field) => {
    const names = [dom.getAttribute(field, "name"), dom.getAttribute(field, "id")].filter(Boolean);
    return names.some((name) => DOM_MEMBER_OWNERS.some((owner) => window[owner] && name in window[owner].prototype));
  }));
}

// O axe-core lê membros do DOM direto: numa página com formulário que esconde esses membros
// (DOM clobbering) ele pode quebrar mesmo com o formulário excluído. Aí a análise continua só
// com as checagens do FakeData, e o relatório diz isso (axeFailed).
async function runAxe(axe) {
  try {
    return await axe.run({ exclude: [[OWN_CONTROL], ...clobberedForms()] }, {
      runOnly: { type: "tag", values: RUN_TAGS },
      resultTypes: ["violations", "incomplete"],
      iframes: false,
      elementRef: true,
      // O pré-carregamento padrão inclui o CSSOM, que baixa por XMLHttpRequest as folhas de estilo
      // de outra origem: seria rede nova saindo da extensão. "media" só espera os metadados de
      // áudio e vídeo com autoplay que a própria página já carrega.
      preload: { assets: ["media"] }
    });
  } catch (_error) {
    return { violations: [], incomplete: [], passes: [], inapplicable: [], failed: true };
  }
}

export async function runPageAudit({ axe, selectorEngine, readerPaths = [], limits = FIELD_SECRET_LIMITS }) {
  if (!axe || typeof axe.run !== "function") throw new Error("O axe-core não foi carregado na página.");
  const started = performance.now();
  const startEntries = collectFieldEntries();
  const start = buildFieldSecrets(startEntries, limits);
  const ctx = auditContext(selectorEngine, createSecretMatcher(start.secrets, undefined, { strict: start.strict }));
  // Sem mensagens para outros frames: o axe roda só no documento principal (iframes: false) e
  // não deve conversar com nenhum script de iframe da página.
  if (typeof axe.frameMessenger === "function") axe.frameMessenger({ open: () => () => {}, post: () => false });
  const results = await runAxe(axe);
  const own = ownChecks(ctx);
  const tab = tabOrder(ctx);
  const found = [
    ...axeResults(ctx, results.violations, "violation"),
    ...axeResults(ctx, results.incomplete, "incomplete"),
    ...own
  ];
  const selectorsByPath = {};
  const namesByPath = {};
  const paths = [...new Set([...(Array.isArray(readerPaths) ? readerPaths : []), ...tab.map((item) => item.path)])];
  paths.forEach((path) => {
    const element = resolvePath(path);
    const entry = track(ctx, { selector: selectorOf(ctx, element) }, element);
    if (entry.selector) selectorsByPath[path] = entry;
    const name = rebuiltName(element);
    if (name != null) namesByPath[path] = name;
  });
  // Janela de tempo: o que foi digitado durante a análise também entra. As duas leituras se
  // juntam numa lista só, e com ela os trechos e rótulos são limpos e cortados, e os seletores
  // conferidos de novo (o que ainda levar um valor vira o caminho por tags).
  const final = buildFieldSecrets(uniqueEntries([...startEntries, ...collectFieldEntries()]), limits);
  const finalMatcher = createSecretMatcher(final.secrets, undefined, { strict: final.strict });
  finish(ctx, finalMatcher);
  Object.keys(selectorsByPath).forEach((path) => { selectorsByPath[path] = selectorsByPath[path].selector; });
  const html = dom.documentElement();
  return {
    page: { title: String(dom.title() || ""), url: window.location.href },
    axeVersion: axe.version || "",
    durationMs: Math.round(performance.now() - started),
    rules: ruleOutcomes(results, own),
    results: found,
    selectorsByPath,
    // Nomes refeitos sem o conteúdo dos campos (rótulo ou referência com campo dentro).
    namesByPath,
    // Contêineres do próprio FakeData: a extensão os tira da ordem de leitura.
    ownControlPaths: dom.all(document, OWN_CONTROL)
      .filter((element) => {
        const parent = dom.parentElement(element);
        return !(parent && parent !== html && dom.closest(parent, OWN_CONTROL));
      })
      .map(elementPath)
      .filter((path) => path != null),
    tabOrder: tab,
    // Mensagem interna (content script → extensão): usada só para limpar o relatório e
    // descartada em seguida. Nunca entra no relatório, no storage nem em log.
    secrets: final.secrets,
    // false = passou do teto de campos ou de tamanho: a limpeza ficou incompleta e a interface avisa.
    cleaningComplete: final.complete && !finalMatcher.exhausted && !ctx.matcher.exhausted,
    axeFailed: Boolean(results.failed)
  };
}
