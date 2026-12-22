// "O que o leitor diz": monta a ordem de leitura e a ordem do Tab a partir da árvore de
// acessibilidade do Chrome (Accessibility.getFullAXTree) e do DOM (DOM.getDocument), lidos
// pelo chrome.debugger. Lógica pura: recebe os objetos do protocolo e devolve linhas prontas.
//
// Para achar o elemento de cada nó na página, cada elemento ganha um "caminho": os índices
// dos filhos-elemento a partir do <html> ("1.0.3" = 2º filho do html, 1º filho dele, 4º
// filho dele). O content script resolve o caminho no DOM e devolve o seletor do projeto.

const LANDMARKS = Object.freeze({
  banner: "Banner",
  navigation: "Navegação",
  main: "Principal",
  contentinfo: "Rodapé",
  complementary: "Complementar",
  region: "Região",
  form: "Formulário",
  search: "Pesquisa",
  dialog: "Diálogo",
  alertdialog: "Diálogo de alerta"
});

// Papéis anunciados como um item só: o leitor diz nome e papel e não entra nos filhos.
const ROLE_LABELS = Object.freeze({
  button: "botão",
  link: "link",
  textbox: "caixa de edição",
  searchbox: "caixa de pesquisa",
  combobox: "caixa de combinação",
  checkbox: "caixa de seleção",
  radio: "botão de opção",
  switch: "interruptor",
  slider: "controle deslizante",
  spinbutton: "botão giratório",
  listbox: "lista de opções",
  menuitem: "item de menu",
  menuitemcheckbox: "item de menu de seleção",
  menuitemradio: "item de menu de opção",
  tab: "guia",
  treeitem: "item de árvore",
  heading: "título",
  image: "imagem",
  img: "imagem",
  alert: "alerta",
  progressbar: "barra de progresso",
  meter: "medidor"
});

// Sem nome, estes papéis viram “botão”, “link”, “imagem”: o leitor não diz para que servem.
const NAME_REQUIRED = new Set([
  "button", "link", "textbox", "searchbox", "combobox", "checkbox", "radio", "switch", "slider",
  "spinbutton", "listbox", "menuitem", "menuitemcheckbox", "menuitemradio", "tab", "treeitem", "image", "img"
]);

// Tags da página para quando o elemento focável não aparece na árvore.
const TAG_ROLES = Object.freeze({
  a: "link", button: "button", input: "textbox", select: "combobox", textarea: "textbox",
  summary: "button", img: "image", area: "link", iframe: "iframe"
});

const SEVERITY_RANK = ["critical", "serious", "moderate", "minor", "review"];
const DEFAULT_LIMIT = 1000;

export function buildPathIndex(domRoot) {
  const index = new Map();
  if (!domRoot) return index;
  const html = domRoot.nodeType === 9
    ? (domRoot.children || []).find((child) => child.nodeType === 1)
    : domRoot;
  if (!html) return index;
  const visit = (node, path) => {
    index.set(node.backendNodeId, path);
    (node.children || [])
      .filter((child) => child.nodeType === 1)
      .forEach((child, position) => visit(child, path === "" ? String(position) : `${path}.${position}`));
  };
  visit(html, "");
  return index;
}

function value(field) {
  return field && field.value != null ? field.value : "";
}

function property(node, name) {
  const found = (node.properties || []).find((item) => item.name === name);
  return found ? value(found.value) : undefined;
}

function isTrue(raw) {
  return raw === true || raw === "true";
}

// Estados na ordem em que os leitores costumam anunciar.
function statesOf(node) {
  const states = [];
  const level = property(node, "level");
  if (level) states.push(`nível ${level}`);
  const checked = property(node, "checked");
  if (checked === "mixed") states.push("parcialmente marcada");
  else if (checked !== undefined) states.push(isTrue(checked) ? "marcada" : "não marcada");
  const pressed = property(node, "pressed");
  if (pressed !== undefined) states.push(isTrue(pressed) ? "pressionado" : "não pressionado");
  const expanded = property(node, "expanded");
  if (expanded !== undefined) states.push(isTrue(expanded) ? "expandido" : "recolhido");
  if (isTrue(property(node, "selected"))) states.push("selecionado");
  if (isTrue(property(node, "required"))) states.push("obrigatório");
  const invalid = property(node, "invalid");
  if (invalid !== undefined && invalid !== false && invalid !== "false") states.push("inválido");
  if (isTrue(property(node, "readonly"))) states.push("somente leitura");
  if (isTrue(property(node, "disabled"))) states.push("indisponível");
  return states;
}

function cleanName(raw) {
  return String(raw || "").replace(/\s+/g, " ").trim();
}

// ---------- valores de campos fora do nome ----------
// O Chrome monta o nome acessível com o valor dos campos embutidos ou referenciados
// (<label>Outra <input></label>, aria-labelledby apontando para um campo, <button> com
// <textarea> dentro). Esse valor é o que a pessoa digitou ou escolheu: vira "***" em todo nome
// e texto antes de qualquer linha ser montada. Senha (bolinhas) vira "***" sem revelar o tamanho.
const FIELD_ROLE = /textbox|searchbox|combobox|spinbutton|slider|textfield|listbox/i;
const MASK = "***";

export function fieldValues(axNodes) {
  const values = new Set();
  (axNodes || []).forEach((node) => {
    if (!FIELD_ROLE.test(String(value(node.role)))) return;
    const text = cleanName(value(node.value));
    if (text) values.add(text);
  });
  return [...values].sort((a, b) => b.length - a.length);
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function maskFieldValues(name, values) {
  let masked = String(name || "").replace(/[\u2022\u25CF]+/g, MASK);
  (values || []).forEach((field) => {
    if (/^[\u2022\u25CF]+$/.test(field)) return;
    // Valor de um caractere só: só quando aparece sozinho, para não apagar letras de palavras.
    const pattern = field.length === 1
      ? new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(field)}(?![\\p{L}\\p{N}])`, "gu")
      : new RegExp(escapeRegExp(field), "g");
    masked = masked.replace(pattern, MASK);
  });
  return masked;
}

function elementRow(node, depth, pathIndex, masks = []) {
  const role = value(node.role);
  return {
    kind: "element",
    depth,
    name: maskFieldValues(cleanName(value(node.name)), masks),
    role,
    roleLabel: ROLE_LABELS[role] || role,
    states: statesOf(node),
    path: pathIndex.has(node.backendDOMNodeId) ? pathIndex.get(node.backendDOMNodeId) : null,
    selector: null,
    hidden: false,
    problem: null
  };
}

// excludePaths: caminhos dos controles do próprio FakeData na página (botões flutuantes, aviso
// de atalho), que não fazem parte do site testado e ficam fora da leitura, com os filhos.
export function buildReadingRows(axNodes, pathIndex, { limit = DEFAULT_LIMIT, excludePaths = [] } = {}) {
  const nodes = Array.isArray(axNodes) ? axNodes : [];
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const root = nodes.find((node) => value(node.role) === "RootWebArea") || nodes[0];
  const rows = [];
  if (!root) return rows;
  const masks = fieldValues(nodes);
  const excluded = (excludePaths || []).filter(Boolean);
  const isExcluded = (node) => {
    const path = pathIndex.get(node.backendDOMNodeId);
    return path != null && excluded.some((own) => path === own || path.startsWith(`${own}.`));
  };

  const visit = (node, depth) => {
    if (!node || rows.length >= limit || isExcluded(node)) return;
    const role = value(node.role);
    const descend = (nextDepth) => (node.childIds || []).forEach((id) => visit(byId.get(id), nextDepth));
    if (node.ignored) {
      descend(depth);
      return;
    }
    if (LANDMARKS[role]) {
      rows.push({
        ...elementRow(node, depth, pathIndex, masks),
        kind: "landmark",
        name: maskFieldValues(cleanName(value(node.name)), masks) || LANDMARKS[role],
        roleLabel: "região"
      });
      descend(depth + 1);
      return;
    }
    if (ROLE_LABELS[role]) {
      rows.push(elementRow(node, depth, pathIndex, masks));
      return;
    }
    if (role === "StaticText") {
      const name = maskFieldValues(cleanName(value(node.name)), masks);
      if (name) rows.push({ ...elementRow(node, depth, pathIndex, masks), kind: "text", name, roleLabel: "texto", path: null });
      return;
    }
    descend(depth);
  };
  (root.childIds || []).forEach((id) => visit(byId.get(id), 0));
  return rows;
}

// Ordem do Tab: a página diz quem recebe foco (e em que ordem); a árvore diz o que o leitor fala.
export function buildTabRows(tabItems, axNodes, pathIndex) {
  const pathToBackend = new Map([...pathIndex].map(([backendId, path]) => [path, backendId]));
  const masks = fieldValues(axNodes);
  const axByBackend = new Map();
  (axNodes || []).forEach((node) => {
    if (node.backendDOMNodeId == null) return;
    const current = axByBackend.get(node.backendDOMNodeId);
    if (!current || (current.ignored && !node.ignored)) axByBackend.set(node.backendDOMNodeId, node);
  });
  return (tabItems || []).map((item) => {
    const node = axByBackend.get(pathToBackend.get(item.path));
    if (node && node.ignored) {
      return {
        kind: "element", depth: 0, name: "(sem fala)", role: "", roleLabel: "escondido do leitor", states: [],
        path: item.path, selector: item.selector || null, hidden: true,
        problem: { title: "Recebe foco, mas o leitor não diz nada", severity: "serious" }
      };
    }
    if (node) return { ...elementRow(node, 0, pathIndex, masks), path: item.path, selector: item.selector || null };
    const role = TAG_ROLES[item.tag] || item.tag || "";
    return {
      kind: "element", depth: 0, name: maskFieldValues(cleanName(item.label), masks), role, roleLabel: ROLE_LABELS[role] || role,
      states: [], path: item.path, selector: item.selector || null, hidden: false, problem: null
    };
  });
}

export function pathsOf(rows) {
  return [...new Set((rows || []).filter((row) => row.kind === "element" && row.path != null).map((row) => row.path))];
}

export function attachSelectors(rows, selectorsByPath) {
  const selectors = selectorsByPath || {};
  return rows.map((row) => (row.path != null && selectors[row.path] && !row.selector
    ? { ...row, selector: selectors[row.path] }
    : row));
}

export function attachProblems(rows, issues) {
  const bySelector = new Map();
  (issues || []).forEach((issue) => issue.nodes.forEach((node) => {
    if (!node.selector) return;
    const current = bySelector.get(node.selector);
    if (!current || SEVERITY_RANK.indexOf(issue.severity) < SEVERITY_RANK.indexOf(current.severity)) {
      bySelector.set(node.selector, { title: issue.title, severity: issue.severity });
    }
  }));
  return rows.map((row) => {
    if (row.problem) return row;
    const fromIssue = row.selector ? bySelector.get(row.selector) : null;
    if (fromIssue) return { ...row, problem: fromIssue };
    if (row.kind === "element" && !row.name && NAME_REQUIRED.has(row.role)) {
      return { ...row, problem: { title: "Sem nome", severity: "serious" } };
    }
    return row;
  });
}

export function spokenText(row) {
  return [row.name, row.roleLabel, ...(row.states || [])].filter(Boolean).join(", ");
}
