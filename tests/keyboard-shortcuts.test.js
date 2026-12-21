import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_ACTIONS,
  formatShortcut,
  matchShortcut,
  SHORTCUTS_STORAGE_VERSION,
  mergeWithDefaults,
  normalizeShortcut,
  parseShortcut,
  serializeShortcuts,
  shortcutFromEvent,
  validateShortcut
} from "../src/scripts/domain/keyboard-shortcuts.js";

// Evento mínimo com o formato de KeyboardEvent usado pelo módulo.
const keyEvent = (props) => ({ key: "", code: "", altKey: false, ctrlKey: false, shiftKey: false, metaKey: false, ...props });

describe("keyboard-shortcuts - padrões", () => {
  it("define as seis ações com os atalhos originais, na ordem do modal", () => {
    expect(SHORTCUT_ACTIONS.map(({ id, label }) => [id, label])).toEqual([
      ["scan", "Escanear campos"],
      ["fill", "Preencher todos"],
      ["floating", "Mostrar/ocultar botões flutuantes"],
      ["save", "Salvar mapeamento"],
      ["mark", "Marcar todos"],
      ["clear", "Limpar preenchimentos"]
    ]);
    expect(DEFAULT_SHORTCUTS).toEqual({
      scan: "Alt+Shift+S",
      fill: "Alt+Shift+P",
      floating: "Alt+Shift+F",
      save: "Alt+Shift+L",
      mark: "Alt+Shift+H",
      clear: "Alt+Shift+C"
    });
    expect(Object.isFrozen(DEFAULT_SHORTCUTS)).toBe(true);
  });
});

describe("keyboard-shortcuts - formatar e interpretar", () => {
  it("formata na ordem Ctrl, Alt, Shift e tecla", () => {
    expect(formatShortcut({ key: "M", shift: true, alt: true })).toBe("Alt+Shift+M");
    expect(formatShortcut({ key: "K", ctrl: true, shift: true })).toBe("Ctrl+Shift+K");
    expect(formatShortcut({ key: "F2" })).toBe("F2");
  });

  it("interpreta e normaliza textos digitados de qualquer jeito", () => {
    expect(parseShortcut("shift+alt+m")).toEqual({ ctrl: false, alt: true, shift: true, key: "M" });
    expect(normalizeShortcut(" ctrl + Shift + k ")).toBe("Ctrl+Shift+K");
    expect(normalizeShortcut("Control+Alt+Space")).toBe("Ctrl+Alt+Space");
    expect(normalizeShortcut("Alt+F4")).toBe("Alt+F4");
  });

  it("rejeita textos sem tecla, com tecla repetida ou que não são texto", () => {
    expect(parseShortcut("Alt+Shift")).toBeNull();
    expect(parseShortcut("Alt+M+K")).toBeNull();
    expect(parseShortcut("Alt++")).toBeNull();
    expect(parseShortcut("")).toBeNull();
    expect(normalizeShortcut(42)).toBeNull();
    expect(normalizeShortcut(null)).toBeNull();
    expect(normalizeShortcut("Meta+M")).toBeNull();
  });
});

describe("keyboard-shortcuts - combinação a partir do KeyboardEvent", () => {
  it("usa o código físico da tecla para letras e dígitos", () => {
    // Com Alt no macOS a tecla S vira "ß"; o code continua KeyS.
    expect(shortcutFromEvent(keyEvent({ key: "ß", code: "KeyS", altKey: true, shiftKey: true }))).toBe("Alt+Shift+S");
    // Com Shift o "1" vira "!"; o code continua Digit1.
    expect(shortcutFromEvent(keyEvent({ key: "!", code: "Digit1", ctrlKey: true, shiftKey: true }))).toBe("Ctrl+Shift+1");
  });

  it("usa a tecla quando o evento não traz o código", () => {
    expect(shortcutFromEvent(keyEvent({ key: "m", altKey: true, shiftKey: true }))).toBe("Alt+Shift+M");
    expect(shortcutFromEvent(keyEvent({ key: " ", ctrlKey: true }))).toBe("Ctrl+Space");
    expect(shortcutFromEvent(keyEvent({ key: "F7", altKey: true }))).toBe("Alt+F7");
    expect(shortcutFromEvent(keyEvent({ key: "ArrowUp", code: "ArrowUp", shiftKey: true }))).toBe("Shift+ArrowUp");
  });

  it("ignora tecla só de modificador e eventos sem tecla", () => {
    for (const key of ["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock"]) {
      expect(shortcutFromEvent(keyEvent({ key, altKey: true }))).toBeNull();
    }
    expect(shortcutFromEvent(keyEvent({ key: "Unidentified", altKey: true }))).toBeNull();
    expect(shortcutFromEvent(keyEvent({ key: "" }))).toBeNull();
  });

  it("não representa combinações com Meta (Windows/Command)", () => {
    expect(shortcutFromEvent(keyEvent({ key: "m", code: "KeyM", metaKey: true, altKey: true }))).toBeNull();
  });
});

describe("keyboard-shortcuts - validação", () => {
  it("aceita um atalho livre e com modificador", () => {
    expect(validateShortcut(DEFAULT_SHORTCUTS, "scan", "Ctrl+Shift+E")).toEqual({ valid: true, shortcut: "Ctrl+Shift+E" });
    // Manter o próprio atalho não é conflito.
    expect(validateShortcut(DEFAULT_SHORTCUTS, "scan", "Alt+Shift+S")).toEqual({ valid: true, shortcut: "Alt+Shift+S" });
  });

  it("exige ao menos Alt, Ctrl ou Shift", () => {
    const result = validateShortcut(DEFAULT_SHORTCUTS, "scan", "E");
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("modifier");
    expect(result.message).toBe("Use ao menos um modificador (Alt, Ctrl ou Shift).");
  });

  it("recusa o atalho de outra ação e diz qual ação já usa", () => {
    const result = validateShortcut(DEFAULT_SHORTCUTS, "scan", "Alt+Shift+H");
    expect(result).toEqual({
      valid: false,
      reason: "conflict",
      conflictWith: "mark",
      message: "Alt+Shift+H já é usado por \"Marcar todos\"."
    });
  });

  it("recusa ação desconhecida e combinação inválida", () => {
    expect(validateShortcut(DEFAULT_SHORTCUTS, "inexistente", "Alt+K").reason).toBe("action");
    expect(validateShortcut(DEFAULT_SHORTCUTS, "scan", "Alt+").reason).toBe("invalid");
  });
});

describe("keyboard-shortcuts - mesclar com os padrões", () => {
  it("usa os padrões quando não há nada salvo ou o valor não é objeto", () => {
    for (const stored of [undefined, null, "Alt+K", 7, ["Alt+K"]]) {
      expect(mergeWithDefaults(stored)).toEqual(DEFAULT_SHORTCUTS);
    }
  });

  it("aproveita os atalhos válidos salvos e normaliza o texto", () => {
    expect(mergeWithDefaults({ scan: "ctrl+shift+e", mark: "Alt+K" })).toEqual({
      ...DEFAULT_SHORTCUTS,
      scan: "Ctrl+Shift+E",
      mark: "Alt+K"
    });
  });

  it("descarta valores inválidos, sem modificador e chaves desconhecidas", () => {
    const merged = mergeWithDefaults({ scan: "E", fill: 3, save: "Alt+", outra: "Alt+Z" });
    expect(merged).toEqual(DEFAULT_SHORTCUTS);
    expect(merged).not.toHaveProperty("outra");
  });

  it("volta aos padrões quando o que foi salvo gera atalho repetido", () => {
    // "fill" ficou com o padrão Alt+Shift+P, que "scan" passou a usar.
    expect(mergeWithDefaults({ scan: "Alt+Shift+P" })).toEqual(DEFAULT_SHORTCUTS);
    expect(mergeWithDefaults({ scan: "Alt+K", mark: "Alt+K" })).toEqual(DEFAULT_SHORTCUTS);
  });

  it("devolve uma cópia que pode ser alterada sem mexer nos padrões", () => {
    const merged = mergeWithDefaults(null);
    merged.scan = "Alt+K";
    expect(DEFAULT_SHORTCUTS.scan).toBe("Alt+Shift+S");
  });
});

describe("keyboard-shortcuts - migração do padrão antigo de Marcar todos", () => {
  // Até a 1.0.1 o padrão era Alt+Shift+M, que a MetaMask usa para abrir o próprio popup.
  it("o padrão de Marcar todos não é mais Alt+Shift+M", () => {
    expect(DEFAULT_SHORTCUTS.mark).toBe("Alt+Shift+H");
  });

  it("dados antigos (sem versão) com Alt+Shift+M passam ao novo padrão e mantêm o resto", () => {
    // Salvar qualquer atalho gravava o objeto inteiro, com o Alt+Shift+M antigo junto.
    expect(mergeWithDefaults({ ...DEFAULT_SHORTCUTS, mark: "Alt+Shift+M", scan: "Ctrl+Shift+E" })).toEqual({
      ...DEFAULT_SHORTCUTS,
      scan: "Ctrl+Shift+E",
      mark: "Alt+Shift+H"
    });
    expect(mergeWithDefaults({ mark: "alt+shift+m" }).mark).toBe("Alt+Shift+H");
  });

  it("mantém Alt+Shift+M em dados antigos quando o novo padrão já é de outra ação", () => {
    expect(mergeWithDefaults({ mark: "Alt+Shift+M", scan: "Alt+Shift+H" })).toEqual({
      ...DEFAULT_SHORTCUTS,
      scan: "Alt+Shift+H",
      mark: "Alt+Shift+M"
    });
  });

  it("dados antigos com outro atalho personalizado em Marcar todos continuam iguais", () => {
    expect(mergeWithDefaults({ mark: "Ctrl+Shift+K" }).mark).toBe("Ctrl+Shift+K");
  });

  it("respeita Alt+Shift+M escolhido de propósito depois da troca (dados com versão)", () => {
    expect(mergeWithDefaults(serializeShortcuts({ ...DEFAULT_SHORTCUTS, mark: "Alt+Shift+M" })).mark).toBe("Alt+Shift+M");
  });

  it("serializa os atalhos com a versão do formato, sem alterar o objeto recebido", () => {
    const shortcuts = { ...DEFAULT_SHORTCUTS };
    expect(serializeShortcuts(shortcuts)).toEqual({ ...DEFAULT_SHORTCUTS, version: SHORTCUTS_STORAGE_VERSION });
    expect(SHORTCUTS_STORAGE_VERSION).toBe(2);
    expect(shortcuts).not.toHaveProperty("version");
  });
});

describe("keyboard-shortcuts - identificar a ação do evento", () => {
  it("encontra a ação pelo atalho configurado", () => {
    const shortcuts = { ...DEFAULT_SHORTCUTS, scan: "Ctrl+Shift+E" };
    expect(matchShortcut(shortcuts, keyEvent({ key: "E", code: "KeyE", ctrlKey: true, shiftKey: true }))).toBe("scan");
    expect(matchShortcut(shortcuts, keyEvent({ key: "H", altKey: true, shiftKey: true }))).toBe("mark");
  });

  it("não encontra ação para o atalho antigo nem para modificadores a mais", () => {
    const shortcuts = { ...DEFAULT_SHORTCUTS, scan: "Ctrl+Shift+E" };
    expect(matchShortcut(shortcuts, keyEvent({ key: "S", altKey: true, shiftKey: true }))).toBeNull();
    expect(matchShortcut(shortcuts, keyEvent({ key: "H", altKey: true, shiftKey: true, ctrlKey: true }))).toBeNull();
    expect(matchShortcut(shortcuts, keyEvent({ key: "H", altKey: true, shiftKey: true, metaKey: true }))).toBeNull();
    expect(matchShortcut(shortcuts, keyEvent({ key: "Shift", shiftKey: true }))).toBeNull();
  });
});
