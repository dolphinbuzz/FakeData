// Atalhos de teclado do mapeamento: lógica pura (sem DOM nem chrome.*).
// Um atalho é guardado como texto canônico, por exemplo "Alt+Shift+H": modificadores na
// ordem Ctrl, Alt, Shift e a tecla no fim. Meta (Windows/Command) não é suportada.

export const SHORTCUT_ACTIONS = Object.freeze([
  Object.freeze({ id: "scan", label: "Escanear campos" }),
  Object.freeze({ id: "fill", label: "Preencher todos" }),
  Object.freeze({ id: "floating", label: "Mostrar/ocultar botões flutuantes" }),
  Object.freeze({ id: "save", label: "Salvar mapeamento" }),
  Object.freeze({ id: "mark", label: "Marcar todos" }),
  Object.freeze({ id: "clear", label: "Limpar preenchimentos" })
]);

export const DEFAULT_SHORTCUTS = Object.freeze({
  scan: "Alt+Shift+S",
  fill: "Alt+Shift+P",
  floating: "Alt+Shift+F",
  save: "Alt+Shift+L",
  mark: "Alt+Shift+H",
  clear: "Alt+Shift+C"
});

// Versão do formato gravado em chrome.storage.local. Dados sem versão são da 1.0.1 ou
// anterior, quando salvar qualquer atalho gravava o objeto inteiro com os padrões da época.
export const SHORTCUTS_STORAGE_VERSION = 2;

// Padrões antigos que mudaram: em dados sem versão, valor igual ao padrão antigo é tratado
// como "nunca personalizado" e passa ao padrão atual. Alt+Shift+M (Marcar todos) saiu
// porque a MetaMask usa a mesma combinação para abrir o próprio popup.
const LEGACY_DEFAULTS = Object.freeze({ mark: "Alt+Shift+M" });

// Objeto que vai para o storage: os atalhos e a versão do formato.
export function serializeShortcuts(shortcuts) {
  return { ...shortcuts, version: SHORTCUTS_STORAGE_VERSION };
}

const MODIFIER_NAMES = { ctrl: "ctrl", control: "ctrl", alt: "alt", shift: "shift" };
// Teclas que, sozinhas, não formam atalho: a captura continua esperando a tecla principal.
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "OS", "CapsLock", "NumLock", "ScrollLock", "Fn", "FnLock", "Hyper", "Super", "Symbol", "SymbolLock"]);
const KEY_ALIASES = { " ": "Space", "+": "Plus", spacebar: "Space", esc: "Escape" };

function actionLabel(actionId) {
  const action = SHORTCUT_ACTIONS.find(({ id }) => id === actionId);
  return action ? action.label : actionId;
}

// Nome da tecla no texto do atalho: letras em maiúscula, nomes especiais como vêm do navegador.
function normalizeKeyName(rawKey) {
  const key = String(rawKey);
  const alias = KEY_ALIASES[key] || KEY_ALIASES[key.toLowerCase()];
  if (alias) return alias;
  if (key.length === 1) return key.toUpperCase();
  return key.charAt(0).toUpperCase() + key.slice(1);
}

export function formatShortcut({ ctrl = false, alt = false, shift = false, key }) {
  return [ctrl && "Ctrl", alt && "Alt", shift && "Shift", key].filter(Boolean).join("+");
}

// Interpreta um texto como "shift+alt+m". Retorna null se não houver exatamente uma tecla.
export function parseShortcut(text) {
  if (typeof text !== "string") return null;
  const parts = text.split("+").map((part) => part.trim());
  if (parts.some((part) => !part)) return null;
  const combo = { ctrl: false, alt: false, shift: false, key: "" };
  for (const part of parts) {
    const modifier = MODIFIER_NAMES[part.toLowerCase()];
    if (modifier) {
      combo[modifier] = true;
    } else if (combo.key || MODIFIER_KEYS.has(normalizeKeyName(part))) {
      return null;
    } else {
      combo.key = normalizeKeyName(part);
    }
  }
  return combo.key ? combo : null;
}

export function normalizeShortcut(text) {
  const combo = parseShortcut(text);
  return combo ? formatShortcut(combo) : null;
}

// Tecla do evento: usa o código físico para letras e dígitos (Alt e Shift mudam o `key`
// conforme o sistema e o layout) e o `key` para as demais.
function eventKeyName(event) {
  const code = typeof event.code === "string" ? event.code : "";
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1];
  const digit = /^Digit(\d)$/.exec(code);
  if (digit) return digit[1];
  const key = typeof event.key === "string" ? event.key : "";
  if (!key || key === "Unidentified" || key === "Dead" || MODIFIER_KEYS.has(key)) return null;
  return normalizeKeyName(key);
}

// Combinação pressionada no formato canônico, ou null (tecla só de modificador, Meta, sem tecla).
export function shortcutFromEvent(event) {
  if (!event || event.metaKey) return null;
  const key = eventKeyName(event);
  if (!key) return null;
  return formatShortcut({ ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, key });
}

function hasModifier(combo) {
  return combo.ctrl || combo.alt || combo.shift;
}

// Confere se `candidate` pode virar o atalho de `actionId` dentro de `shortcuts`.
export function validateShortcut(shortcuts, actionId, candidate) {
  if (!SHORTCUT_ACTIONS.some(({ id }) => id === actionId)) {
    return { valid: false, reason: "action", message: "Ação de atalho desconhecida." };
  }
  const combo = parseShortcut(candidate);
  if (!combo) return { valid: false, reason: "invalid", message: "Combinação de teclas inválida." };
  if (!hasModifier(combo)) {
    return { valid: false, reason: "modifier", message: "Use ao menos um modificador (Alt, Ctrl ou Shift)." };
  }
  const shortcut = formatShortcut(combo);
  const conflict = SHORTCUT_ACTIONS.find(({ id }) => id !== actionId && shortcuts[id] === shortcut);
  if (conflict) {
    return {
      valid: false,
      reason: "conflict",
      conflictWith: conflict.id,
      message: `${shortcut} já é usado por "${actionLabel(conflict.id)}".`
    };
  }
  return { valid: true, shortcut };
}

// Em dados sem versão, troca os padrões antigos pelos atuais, desde que o atual não esteja
// em uso por outra ação (aí o antigo fica, para não perder as outras personalizações).
function migrateLegacyDefaults(merged) {
  Object.entries(LEGACY_DEFAULTS).forEach(([id, legacy]) => {
    if (merged[id] !== legacy) return;
    const current = DEFAULT_SHORTCUTS[id];
    const takenByOther = SHORTCUT_ACTIONS.some((action) => action.id !== id && merged[action.id] === current);
    if (!takenByOther) merged[id] = current;
  });
}

// Junta o que veio do storage com os padrões. Valores inválidos caem no padrão da ação;
// se o resultado tiver atalho repetido, volta tudo aos padrões.
export function mergeWithDefaults(stored) {
  const source = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  const merged = {};
  SHORTCUT_ACTIONS.forEach(({ id }) => {
    const combo = parseShortcut(source[id]);
    merged[id] = combo && hasModifier(combo) ? formatShortcut(combo) : DEFAULT_SHORTCUTS[id];
  });
  if (source.version !== SHORTCUTS_STORAGE_VERSION) migrateLegacyDefaults(merged);
  const values = Object.values(merged);
  if (new Set(values).size !== values.length) return { ...DEFAULT_SHORTCUTS };
  return merged;
}

// Ação cujo atalho corresponde exatamente ao evento, ou null.
export function matchShortcut(shortcuts, event) {
  const shortcut = shortcutFromEvent(event);
  if (!shortcut) return null;
  const action = SHORTCUT_ACTIONS.find(({ id }) => shortcuts[id] === shortcut);
  return action ? action.id : null;
}
