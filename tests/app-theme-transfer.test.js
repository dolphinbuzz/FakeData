import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click, type } from "./helpers/interaction.js";
import { qa } from "./helpers/qa-selector.js";
import { customFromTheme } from "../src/scripts/domain/custom-theme.js";
import { getTheme } from "../src/scripts/domain/themes.js";

let chromeMock;
let appUtils;
let downloads;

const praia = Object.freeze({
  name: "Praia de Iracema",
  base: "light",
  background: "#fff8e7",
  text: "#2b2118",
  accent: "#0b5d8c",
  mark: "#ffd23f"
});

function installMatchMedia() {
  window.matchMedia = (query) => ({
    media: query,
    matches: query === "(prefers-color-scheme: dark)",
    addEventListener() {},
    removeEventListener() {}
  });
}

// Captura os downloads (Blob + nome) sem sair do jsdom.
function captureDownloads() {
  const list = [];
  const blobs = new Map();
  URL.createObjectURL = vi.fn((blob) => {
    const url = `blob:tema-${blobs.size}`;
    blobs.set(url, blob);
    return url;
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(window.HTMLAnchorElement.prototype, "click").mockImplementation(function registrar() {
    list.push({ name: this.download, blob: blobs.get(this.getAttribute("href")) });
  });
  return list;
}

async function start(storage = {}) {
  createPopupDOM();
  installMatchMedia();
  chromeMock = createChromeMock({ scanFields: scannedFields, windowType: "tab" });
  chromeMock.__testUtils.setStorageData(storage);
  appUtils = await loadApp(chromeMock);
  downloads = captureDownloads();
}

// Simula o "Salvar como" do navegador: a pessoa só decide quando o teste chama save() ou cancel().
function installSavePicker({ writeError = null } = {}) {
  const picker = { calls: [], written: null };
  window.showSaveFilePicker = vi.fn((options) => new Promise((resolve, reject) => {
    picker.calls.push(options);
    picker.save = (name = options.suggestedName) => resolve({
      name,
      createWritable: async () => ({
        write: async (content) => {
          if (writeError) throw writeError;
          picker.written = content;
        },
        close: async () => {},
        abort: async () => {}
      })
    });
    picker.cancel = () => reject(new DOMException("The user aborted a request.", "AbortError"));
    picker.fail = (error) => reject(error);
  }));
  return picker;
}

function exportFromMenu() {
  click("#appearance-button");
  click("#export-theme-button");
}

const root = () => document.documentElement;
const stored = () => appUtils.getStorageData().appearance;
const modal = () => document.querySelector("#custom-theme-modal");
const statusBox = () => document.querySelector("#appearance-status");
const statusText = () => document.querySelector("#appearance-status-text").textContent;

function chooseFile(content, name = "tema.json") {
  const input = document.querySelector("#import-theme-input");
  Object.defineProperty(input, "files", { configurable: true, value: [new File([content], name, { type: "application/json" })] });
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

const themeFile = (colors, extra = {}) => JSON.stringify({ format: "fakedata-theme", version: 1, name: "Recebido", base: "dark", colors, ...extra });

afterEach(() => {
  appUtils.cleanup();
  delete URL.createObjectURL;
  delete URL.revokeObjectURL;
  delete window.showSaveFilePicker;
});

describe("tema - botões no menu Aparência", () => {
  it("tem Exportar tema e Importar tema num grupo próprio, separado dos mapeamentos", async () => {
    await start();
    const exportButton = qa("appearance-button-export-theme");
    const importButton = qa("appearance-button-import-theme");
    expect(exportButton.textContent.trim()).toBe("Exportar tema");
    expect(importButton.textContent.trim()).toBe("Importar tema");
    expect(exportButton.getAttribute("role")).toBe("menuitem");
    expect(importButton.getAttribute("role")).toBe("menuitem");
    expect(exportButton.closest("#appearance-menu")).not.toBeNull();
    expect(exportButton.closest('[role="group"]').getAttribute("aria-label")).toBe("Compartilhar tema");
    expect(qa("appearance-input-import-theme").getAttribute("accept")).toContain(".json");
    // A exportação de mapeamentos continua no menu do mapeamento, sem levar o tema.
    expect(document.querySelector("#mapping-options-menu").contains(exportButton)).toBe(false);
  });
});

describe("tema - exportar", () => {
  it("não mostra aviso ao clicar: só depois que o arquivo foi salvo", async () => {
    await start({ appearance: { theme: "custom", custom: praia } });
    const picker = installSavePicker();
    exportFromMenu();
    await nextTick();
    expect(picker.calls[0].suggestedName).toBe("fakedata-tema-praia-de-iracema.json");
    expect(statusBox().hidden).toBe(true);
    expect(document.querySelector("#appearance-live").textContent).toBe("");

    picker.save("meu-tema.json");
    await vi.waitFor(() => expect(statusBox().hidden).toBe(false));
    expect(statusText()).toBe("Tema “Praia de Iracema” salvo em meu-tema.json.");
    expect(JSON.parse(picker.written)).toMatchObject({ format: "fakedata-theme", name: "Praia de Iracema" });
    // Não baixa uma segunda cópia pelo caminho antigo.
    expect(downloads).toHaveLength(0);
  });

  it("cancelar o Salvar como não mostra nenhum aviso, nem o de uma exportação anterior", async () => {
    await start({ appearance: { theme: "custom", custom: praia } });
    const picker = installSavePicker();
    exportFromMenu();
    picker.save();
    await vi.waitFor(() => expect(statusBox().hidden).toBe(false));

    exportFromMenu();
    expect(statusBox().hidden).toBe(true);
    picker.cancel();
    await nextTick();
    expect(statusBox().hidden).toBe(true);
    expect(statusText()).toBe("");
    expect(downloads).toHaveLength(0);
  });

  it("falha ao gravar o arquivo aparece como erro", async () => {
    await start({ appearance: { theme: "custom", custom: praia } });
    const picker = installSavePicker({ writeError: new DOMException("sem espaço", "QuotaExceededError") });
    exportFromMenu();
    picker.save();
    await vi.waitFor(() => expect(statusBox().hidden).toBe(false));
    expect(statusBox().classList.contains("is-error")).toBe(true);
    expect(statusText()).toBe("Tema não exportado: não foi possível gravar o arquivo.");
  });

  it("um segundo clique com o Salvar como aberto não abre outro", async () => {
    await start({ appearance: { theme: "custom", custom: praia } });
    const picker = installSavePicker();
    exportFromMenu();
    exportFromMenu();
    expect(picker.calls).toHaveLength(1);
    picker.cancel();
    await nextTick();
    exportFromMenu();
    expect(picker.calls).toHaveLength(2);
  });

  it("se o navegador recusar o Salvar como, baixa do jeito comum e não afirma nada", async () => {
    await start({ appearance: { theme: "custom", custom: praia } });
    const picker = installSavePicker();
    exportFromMenu();
    picker.fail(new DOMException("bloqueado", "SecurityError"));
    await vi.waitFor(() => expect(downloads).toHaveLength(1));
    expect(statusBox().hidden).toBe(true);
  });

  it("sem o Salvar como do navegador, baixa um .json com o personalizado ativo e não afirma nada", async () => {
    await start({ appearance: { theme: "custom", custom: praia } });
    click("#appearance-button");
    click("#export-theme-button");
    expect(document.querySelector("#appearance-menu").hidden).toBe(true);
    expect(downloads).toHaveLength(1);
    expect(downloads[0].name).toBe("fakedata-tema-praia-de-iracema.json");
    expect(downloads[0].blob.type).toContain("application/json");
    const content = JSON.parse(await downloads[0].blob.text());
    expect(content).toEqual({
      format: "fakedata-theme",
      version: 1,
      name: "Praia de Iracema",
      base: "light",
      colors: { background: "#fff8e7", text: "#2b2118", accent: "#0b5d8c", mark: "#ffd23f" }
    });
    // Este download não tem retorno na página: quem informa é o próprio navegador.
    expect(statusBox().hidden).toBe(true);
  });

  it("com um tema pronto ativo, exporta as cores dele como personalizado e diz isso", async () => {
    await start({ appearance: { theme: "carbon" } });
    const picker = installSavePicker();
    exportFromMenu();
    picker.save();
    await vi.waitFor(() => expect(statusBox().hidden).toBe(false));
    const content = JSON.parse(picker.written);
    const { base, ...colors } = customFromTheme("carbon");
    expect(content).toMatchObject({ name: getTheme("carbon").name, base, colors });
    expect(statusText()).toBe(`Cores de ${getTheme("carbon").name} salvas como tema personalizado em ${picker.calls[0].suggestedName}.`);
  });

  it("não usa a rede: só cria o arquivo local", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await start({ appearance: { theme: "custom", custom: praia } });
    click("#appearance-button");
    click("#export-theme-button");
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("tema - importar com prévia antes de aplicar", () => {
  it("ida e volta: o arquivo exportado, importado em outro navegador, reproduz o tema exato", async () => {
    await start({ appearance: { theme: "custom", custom: praia } });
    click("#appearance-button");
    click("#export-theme-button");
    const exported = await downloads[0].blob.text();
    appUtils.cleanup();

    await start({ appearance: { theme: "dark" } });
    chooseFile(exported);
    await vi.waitFor(() => expect(modal().hidden).toBe(false));
    // Prévia: nada mudou ainda.
    expect(root().dataset.theme).toBe("dark");
    expect(stored().theme).toBe("dark");
    expect(document.querySelector("#custom-theme-title").textContent).toBe("Importar tema");
    expect(document.querySelector("#custom-theme-name").value).toBe("Praia de Iracema");
    expect(document.querySelector("#custom-hex-background").value).toBe("#fff8e7");
    expect(document.querySelector("#custom-theme-preview").style.getPropertyValue("--background")).toBe("#fff8e7");
    expect(document.querySelector("#custom-theme-save").textContent).toBe("Aplicar tema");

    click("#custom-theme-save");
    expect(modal().hidden).toBe(true);
    expect(stored()).toMatchObject({ theme: "custom", custom: praia });
    expect(stored().custom).toEqual(praia);
    expect(root().dataset.theme).toBe("custom");
    expect(statusText()).toBe("Tema “Praia de Iracema” aplicado.");
  });

  it("fechar a prévia não muda o tema atual e o editor volta ao normal depois", async () => {
    await start({ appearance: { theme: "carbon" } });
    chooseFile(themeFile({ background: "#fff8e7", text: "#2b2118", accent: "#0b5d8c", mark: "#ffd23f" }));
    await vi.waitFor(() => expect(modal().hidden).toBe(false));
    click("#close-custom-theme-button");
    expect(stored().theme).toBe("carbon");
    expect(stored().custom ?? null).toBeNull();

    click("#appearance-button");
    click("#edit-custom-theme-button");
    expect(document.querySelector("#custom-theme-title").textContent).toBe("Tema personalizado");
    expect(document.querySelector("#custom-theme-save").textContent).toBe("Salvar tema");
  });

  it("o nome vindo do arquivo é mostrado como texto, nunca como HTML", async () => {
    await start();
    chooseFile(themeFile({ background: "#fff8e7", text: "#2b2118", accent: "#0b5d8c", mark: "#ffd23f" }, { name: "<img src=x onerror=alert(1)>" }));
    await vi.waitFor(() => expect(modal().hidden).toBe(false));
    expect(document.querySelector("#custom-theme-modal img")).toBeNull();
    expect(document.querySelector("#custom-theme-hint").textContent).toContain("<img src=x onerror=alert(1)>");
    expect(document.querySelector("#custom-theme-name").value).toBe("<img src=x onerror=alert(1)>");
  });

  it("contraste entre 3:1 e 4,5:1 mostra o aviso e ainda deixa aplicar", async () => {
    await start();
    chooseFile(themeFile({ background: "#1b1f24", text: "#707780", accent: "#7aa2ff", mark: "#ffd23f" }));
    await vi.waitFor(() => expect(modal().hidden).toBe(false));
    expect(document.querySelector("#custom-theme-alert").hidden).toBe(false);
    expect(document.querySelector("#custom-theme-alert-text").textContent).toContain("4,5:1");
    expect(document.querySelector("#custom-theme-save").disabled).toBe(false);
  });

  it("contraste abaixo de 3:1 bloqueia Aplicar tema e não muda nada", async () => {
    await start({ appearance: { theme: "carbon" } });
    chooseFile(themeFile({ background: "#ffffff", text: "#dddddd", accent: "#0b5d8c", mark: "#ffd23f" }));
    await vi.waitFor(() => expect(modal().hidden).toBe(false));
    const apply = document.querySelector("#custom-theme-save");
    expect(apply.disabled).toBe(true);
    expect(document.querySelector("#custom-theme-alert-text").textContent).toContain("Abaixo de 3:1");
    apply.click();
    expect(stored().theme).toBe("carbon");
  });

  it("dá para importar o mesmo arquivo duas vezes seguidas", async () => {
    await start();
    const input = document.querySelector("#import-theme-input");
    chooseFile(themeFile({ background: "#fff8e7", text: "#2b2118", accent: "#0b5d8c", mark: "#ffd23f" }));
    await vi.waitFor(() => expect(modal().hidden).toBe(false));
    expect(input.value).toBe("");
  });
});

describe("tema - importar arquivo recusado", () => {
  async function expectRejected(content, message, name) {
    await start({ appearance: { theme: "custom", custom: praia } });
    const before = structuredClone(stored());
    chooseFile(content, name);
    await vi.waitFor(() => expect(statusBox().hidden).toBe(false));
    expect(statusBox().classList.contains("is-error")).toBe(true);
    expect(statusText()).toBe(`Tema não importado: ${message}`);
    expect(modal().hidden).toBe(true);
    expect(stored()).toEqual(before);
    expect(root().style.getPropertyValue("--background")).toBe(praia.background);
  }

  it("JSON malformado", async () => {
    await expectRejected("{ quebrado", "O arquivo não é um JSON válido.");
  });

  it("arquivo de mapeamentos no lugar do tema", async () => {
    await expectRejected(JSON.stringify({ version: 1, profiles: [] }), "Este arquivo não é um tema do FakeData.");
  });

  it("outra versão do formato", async () => {
    await expectRejected(themeFile({ background: "#fff8e7", text: "#2b2118", accent: "#0b5d8c", mark: "#ffd23f" }, { version: 3 }),
      "O tema é da versão 3 do formato e esta extensão lê só a versão 1. Atualize o FakeData.");
  });

  it("cor inválida", async () => {
    await expectRejected(themeFile({ background: "#fff8e7", text: "#2b2118", accent: "azul", mark: "#ffd23f" }),
      "A cor Ação (azul) não é um hexadecimal válido, como #1a2b3c.");
  });

  it("arquivo grande demais é recusado sem ser lido", async () => {
    const readSpy = vi.spyOn(FileReader.prototype, "readAsText");
    await expectRejected("x".repeat(5000), "O arquivo passa de 4 KB: um tema tem bem menos que isso.");
    expect(readSpy).not.toHaveBeenCalled();
  });

  it("ao clicar em Importar tema, o aviso de uma ação anterior some", async () => {
    await start({ appearance: { theme: "custom", custom: praia } });
    const picker = installSavePicker();
    exportFromMenu();
    picker.save();
    await vi.waitFor(() => expect(statusBox().hidden).toBe(false));
    click("#appearance-button");
    click("#import-theme-button");
    expect(statusBox().hidden).toBe(true);
    expect(statusText()).toBe("");
  });

  it("o aviso de erro pode ser fechado", async () => {
    await expectRejected("{ quebrado", "O arquivo não é um JSON válido.");
    click("#appearance-status-close");
    expect(statusBox().hidden).toBe(true);
  });

  it("falha ao ler o arquivo também é avisada", async () => {
    class FailingReader {
      readAsText() {
        setTimeout(() => this.onerror && this.onerror(), 0);
      }
    }
    await start();
    vi.stubGlobal("FileReader", FailingReader);
    chooseFile("{}");
    await vi.waitFor(() => expect(statusBox().hidden).toBe(false));
    expect(statusText()).toBe("Tema não importado: não foi possível ler o arquivo.");
    vi.unstubAllGlobals();
  });
});

describe("tema - nome no editor do personalizado", () => {
  it("o nome digitado é salvo com o tema e vai no arquivo exportado", async () => {
    await start();
    click("#appearance-button");
    click("#edit-custom-theme-button");
    expect(qa("custom-theme-modal-input-name").id).toBe("custom-theme-name");
    type("#custom-theme-name", "Plantão noturno");
    click("#custom-theme-save");
    expect(stored().custom.name).toBe("Plantão noturno");
    await nextTick();
    click("#appearance-button");
    click("#export-theme-button");
    expect(downloads[0].name).toBe("fakedata-tema-plantao-noturno.json");
  });
});
