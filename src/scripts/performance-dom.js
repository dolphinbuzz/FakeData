// Leitura do DOM pelos protótipos, para a aba Performance. Um campo com name="children" ou uma
// imagem com name="images" troca a propriedade do formulário ou do documento (DOM clobbering);
// lendo pelo protótipo, a página não derruba nem engana a medição.
const members = new Map();

function descriptor(owner, name) {
  const key = `${owner}.${name}`;
  if (!members.has(key)) {
    let proto = window[owner].prototype;
    while (proto && !Object.prototype.hasOwnProperty.call(proto, name)) proto = Object.getPrototypeOf(proto);
    members.set(key, Object.getOwnPropertyDescriptor(proto, name));
  }
  return members.get(key);
}

const read = (owner, name) => (target) => descriptor(owner, name).get.call(target);
const call = (owner, name) => (target, ...args) => descriptor(owner, name).value.apply(target, args);

const nodeType = read("Node", "nodeType");
const ownerOf = (node) => ({ 9: "Document", 11: "DocumentFragment" }[nodeType(node)] || "Element");

export const dom = {
  nodeType,
  isElement: (node) => Boolean(node) && nodeType(node) === 1,
  isConnected: read("Node", "isConnected"),
  rootNode: call("Node", "getRootNode"),
  parentElement: read("Node", "parentElement"),
  textContent: read("Node", "textContent"),
  localName: read("Element", "localName"),
  shadowRoot: read("Element", "shadowRoot"),
  children: (element) => [...read("Element", "children")(element)],
  attribute: call("Element", "getAttribute"),
  box: call("Element", "getBoundingClientRect"),
  all: (root, selector) => [...call(ownerOf(root), "querySelectorAll")(root, selector)],
  body: () => read("Document", "body")(document),
  visibility: () => read("Document", "visibilityState")(document)
};
