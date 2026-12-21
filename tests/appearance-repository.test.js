import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadAppearance,
  saveAppearance,
  subscribeAppearance,
  writeAppearanceCache
} from "../src/scripts/services/appearance-repository.js";
import { DEFAULT_APPEARANCE } from "../src/scripts/domain/appearance.js";

// chrome.storage.local com callbacks; `fail` liga runtime.lastError na leitura ou na gravação.
function installChrome({ stored = null, fail = {} } = {}) {
  const data = stored ? { appearance: stored } : {};
  const listeners = [];
  globalThis.chrome = {
    runtime: { lastError: null },
    storage: {
      local: {
        get: vi.fn((defaults, callback) => {
          chrome.runtime.lastError = fail.get ? { message: "falhou" } : null;
          callback(fail.get ? undefined : { ...defaults, ...data });
          chrome.runtime.lastError = null;
        }),
        set: vi.fn((items, callback) => {
          chrome.runtime.lastError = fail.set ? { message: "cota" } : null;
          if (!fail.set) Object.assign(data, items);
          callback();
          chrome.runtime.lastError = null;
        })
      },
      onChanged: { addListener: (listener) => listeners.push(listener), removeListener: (listener) => listeners.splice(listeners.indexOf(listener), 1) }
    }
  };
  return { data, listeners };
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  delete globalThis.chrome;
});

describe("appearance-repository - leitura", () => {
  it("se a leitura falha, usa a escolha antiga local sem gravar nada", () => {
    const { data } = installChrome({ fail: { get: true } });
    localStorage.setItem("fakedata-theme", "light");
    const callback = vi.fn();
    loadAppearance(callback);
    expect(callback).toHaveBeenCalledWith({ ...DEFAULT_APPEARANCE, theme: "light" });
    expect(data.appearance).toBeUndefined();
    expect(localStorage.getItem("fakedata-theme")).toBe("light");
  });

  it("se a migração não consegue gravar, mantém a chave antiga para a próxima vez", () => {
    installChrome({ fail: { set: true } });
    localStorage.setItem("fakedata-theme", "dark");
    const callback = vi.fn();
    loadAppearance(callback);
    expect(callback).toHaveBeenCalledWith({ ...DEFAULT_APPEARANCE, theme: "dark" });
    expect(localStorage.getItem("fakedata-theme")).toBe("dark");
  });

  it("sem chrome.storage (página aberta fora da extensão), usa a escolha local", () => {
    localStorage.setItem("fakedata-theme", "dark");
    const callback = vi.fn();
    loadAppearance(callback);
    expect(callback).toHaveBeenCalledWith({ ...DEFAULT_APPEARANCE, theme: "dark" });
  });
});

describe("appearance-repository - gravação", () => {
  it("normaliza antes de gravar", () => {
    const { data } = installChrome();
    const callback = vi.fn();
    saveAppearance({ theme: "carbon", textSize: "gigante" }, callback);
    expect(data.appearance).toEqual({ ...DEFAULT_APPEARANCE, theme: "carbon" });
    expect(callback).toHaveBeenCalledWith(null, data.appearance);
  });

  it("devolve o erro quando o storage recusa", () => {
    installChrome({ fail: { set: true } });
    const callback = vi.fn();
    saveAppearance({ theme: "carbon" }, callback);
    expect(callback.mock.calls[0][0]).toEqual({ message: "cota" });
  });

  it("sem chrome.storage, só devolve o valor normalizado", () => {
    const callback = vi.fn();
    saveAppearance({ theme: "signals" }, callback);
    expect(callback).toHaveBeenCalledWith(null, { ...DEFAULT_APPEARANCE, theme: "signals" });
  });

  it("a cópia local leva o que o theme-boot.js precisa", () => {
    writeAppearanceCache({ theme: "hc-dark", textSize: "large" });
    expect(JSON.parse(localStorage.getItem("fakedata-appearance"))).toMatchObject({ theme: "hc-dark", textSize: "large", customTokens: null });
  });
});

describe("appearance-repository - mudanças de outra visão", () => {
  it("avisa só mudanças de appearance na área local e para de avisar ao cancelar", () => {
    const { listeners } = installChrome();
    const listener = vi.fn();
    const unsubscribe = subscribeAppearance(listener);
    listeners.forEach((fn) => fn({ appearance: { newValue: { theme: "greenbar" } } }, "local"));
    listeners.forEach((fn) => fn({ appearance: { newValue: { theme: "dark" } } }, "sync"));
    listeners.forEach((fn) => fn({ outra: { newValue: 1 } }, "local"));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ ...DEFAULT_APPEARANCE, theme: "greenbar" });
    unsubscribe();
    expect(listeners).toHaveLength(0);
  });

  it("sem onChanged, devolve um cancelamento inofensivo", () => {
    expect(() => subscribeAppearance(vi.fn())()).not.toThrow();
  });
});
