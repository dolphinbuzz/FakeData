import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromeMock } from "./fixtures/chrome-mock.js";
import { createPopupDOM, scannedFields } from "./fixtures/dom-factory.js";
import { loadApp, nextTick } from "./helpers/app-loader.js";
import { click } from "./helpers/interaction.js";
import { answerConfirm, confirmModal, confirmTexts, isConfirmOpen } from "./helpers/confirm-dialog.js";
import { createConfirmDialog } from "../src/scripts/ui/confirm-dialog.js";

const SITE = "https://sistema.example.test";

const profile = {
  id: "perfil-cadastro",
  name: "Cadastro de cliente",
  pageUrl: `${SITE}/cadastro`,
  fields: [
    { ...scannedFields[0], dataType: "email" },
    { ...scannedFields[1], dataType: "cpf" }
  ]
};
const secondProfile = {
  id: "perfil-automatico",
  name: "Automático /cadastro · estado 1",
  pageUrl: `${SITE}/cadastro`,
  fields: [{ key: "#nome::0", selector: "#nome", label: "Nome", dataType: "auto" }]
};

let appUtils;
let confirmSpy;

async function setup({ profiles = [profile, secondProfile] } = {}) {
  const chromeMock = createChromeMock({ scanFields: scannedFields, profiles, windowType: "tab" });
  createPopupDOM();
  appUtils = await loadApp(chromeMock);
  // Nenhum caminho de exclusão pode cair no diálogo nativo do navegador.
  confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
}

const $ = (selector) => document.querySelector(selector);
const profileArticle = (id) => $(`.selector-editor-profile[data-profile-id="${id}"]`);
const trashButton = (id) => profileArticle(id).querySelector(".selector-editor-trash");
const storedPages = () => appUtils.getStorageData()["fakedata-field-mappings"][SITE].pages;
const storedProfile = (id) => storedPages().find((item) => item.id === id);

function press(target, init) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

async function openSelectorEdition() {
  click("#selector-edition-mapping-tab");
  await nextTick();
}

afterEach(() => {
  // Os testes da API e o estático não carregam o app.
  if (!appUtils) return;
  expect(confirmSpy).not.toHaveBeenCalled();
  appUtils.cleanup();
  appUtils = null;
});

describe("modal de confirmação - estrutura", () => {
  it("é um único alertdialog modal no popup, fechado e com rótulo, descrição e qa-selector", async () => {
    await setup();
    expect(document.querySelectorAll("#confirm-modal")).toHaveLength(1);
    const modal = confirmModal();
    expect(modal.hidden).toBe(true);
    expect(modal.getAttribute("qa-selector")).toBe("confirm-modal-overlay");
    const dialog = modal.querySelector("[role='alertdialog']");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBe("confirm-modal-title");
    expect(dialog.getAttribute("aria-describedby")).toBe("confirm-modal-message");
    expect(dialog.getAttribute("qa-selector")).toBe("confirm-modal-dialog");
    expect($("#confirm-modal-title").getAttribute("qa-selector")).toBe("confirm-modal-text-title");
    expect($("#confirm-modal-message").getAttribute("qa-selector")).toBe("confirm-modal-text-message");
    expect($("#confirm-modal-cancel").getAttribute("qa-selector")).toBe("confirm-modal-button-cancel");
    expect($("#confirm-modal-confirm").getAttribute("qa-selector")).toBe("confirm-modal-button-confirm");
    expect(modal.querySelector("[data-confirm-modal-close]").getAttribute("qa-selector")).toBe("confirm-modal-backdrop");
    // Os dois botões são type="button": nada de submit acidental.
    expect($("#confirm-modal-cancel").type).toBe("button");
    expect($("#confirm-modal-confirm").type).toBe("button");
  });
});

describe("modal de confirmação - lixeira do Editar seletores", () => {
  it("abre o modal com título, mensagem, botões e foco inicial em Cancelar, sem excluir nada", async () => {
    await setup();
    await openSelectorEdition();
    trashButton("perfil-automatico").click();
    await nextTick();

    expect(isConfirmOpen()).toBe(true);
    expect(confirmTexts()).toEqual({
      title: "Excluir mapeamento?",
      message: 'Excluir o mapeamento "Automático /cadastro · estado 1"? Esta ação não pode ser desfeita.'
    });
    expect($("#confirm-modal-cancel").textContent).toBe("Cancelar");
    expect($("#confirm-modal-confirm").textContent).toBe("Excluir");
    expect($("#confirm-modal-confirm").classList.contains("is-danger")).toBe(true);
    expect(document.activeElement).toBe($("#confirm-modal-cancel"));
    // Enquanto o modal está aberto, nada saiu do storage.
    expect(storedProfile("perfil-automatico")).toEqual(secondProfile);
  });

  it("mostra o nome com HTML como texto, sem criar elementos", async () => {
    const name = '"><img src=x onerror=alert(1)><b>negrito</b>';
    await setup({ profiles: [{ ...profile, name }] });
    await openSelectorEdition();
    trashButton("perfil-cadastro").click();
    await nextTick();

    expect(confirmModal().querySelector("img, b")).toBeNull();
    expect(confirmTexts().message).toBe(`Excluir o mapeamento "${name}"? Esta ação não pode ser desfeita.`);
  });

  it("Cancelar fecha sem excluir e devolve o foco à lixeira", async () => {
    await setup();
    await openSelectorEdition();
    trashButton("perfil-automatico").focus();
    trashButton("perfil-automatico").click();
    await answerConfirm(false);

    expect(isConfirmOpen()).toBe(false);
    expect(storedProfile("perfil-automatico")).toEqual(secondProfile);
    expect(profileArticle("perfil-automatico")).not.toBeNull();
    expect(document.activeElement).toBe(trashButton("perfil-automatico"));
  });

  it("Esc cancela sem excluir e devolve o foco à lixeira", async () => {
    await setup();
    await openSelectorEdition();
    trashButton("perfil-automatico").focus();
    trashButton("perfil-automatico").click();
    const event = press(document.activeElement, { key: "Escape" });
    await nextTick();

    expect(event.defaultPrevented).toBe(true);
    expect(isConfirmOpen()).toBe(false);
    expect(storedProfile("perfil-automatico")).toEqual(secondProfile);
    expect(document.activeElement).toBe(trashButton("perfil-automatico"));
  });

  it("clique no fundo cancela sem excluir", async () => {
    await setup();
    await openSelectorEdition();
    trashButton("perfil-automatico").click();
    click("#confirm-modal [data-confirm-modal-close]");
    await nextTick();

    expect(isConfirmOpen()).toBe(false);
    expect(storedProfile("perfil-automatico")).toEqual(secondProfile);
  });

  it("Excluir apaga o mapeamento e leva o foco ao próximo item (a lixeira sumiu)", async () => {
    await setup();
    await openSelectorEdition();
    trashButton("perfil-cadastro").focus();
    trashButton("perfil-cadastro").click();
    await answerConfirm(true);

    expect(isConfirmOpen()).toBe(false);
    expect(storedProfile("perfil-cadastro")).toBeUndefined();
    expect(storedProfile("perfil-automatico")).toEqual(secondProfile);
    expect($("#selector-editor-status").textContent).toBe('Mapeamento "Cadastro de cliente" excluído.');
    expect(document.activeElement).toBe(profileArticle("perfil-automatico").querySelector(".selector-editor-toggle"));
  });

  it("prende o foco entre Cancelar e Excluir com Tab e Shift+Tab", async () => {
    await setup();
    await openSelectorEdition();
    trashButton("perfil-cadastro").click();
    const cancel = $("#confirm-modal-cancel");
    const confirm = $("#confirm-modal-confirm");

    // Cancelar -> Excluir segue o fluxo normal; Excluir -> Cancelar dá a volta.
    expect(press(cancel, { key: "Tab" }).defaultPrevented).toBe(false);
    confirm.focus();
    expect(press(confirm, { key: "Tab" }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cancel);
    expect(press(cancel, { key: "Tab", shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(confirm);
    await answerConfirm(false);
  });

  it("não empilha: com um modal aberto, outro pedido de exclusão é ignorado", async () => {
    await setup();
    await openSelectorEdition();
    trashButton("perfil-cadastro").click();
    trashButton("perfil-automatico").click();
    await nextTick();

    expect(confirmTexts().message).toBe('Excluir o mapeamento "Cadastro de cliente"? Esta ação não pode ser desfeita.');
    await answerConfirm(true);
    expect(isConfirmOpen()).toBe(false);
    expect(storedProfile("perfil-cadastro")).toBeUndefined();
    // O segundo pedido foi recusado, e não ficou pendurado para depois.
    expect(storedProfile("perfil-automatico")).toEqual(secondProfile);
    expect(profileArticle("perfil-automatico")).not.toBeNull();
  });

  it("o botão Excluir mapeamento do rodapé usa o mesmo modal", async () => {
    await setup();
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
    click(".selector-editor-discard");
    await nextTick();
    expect(confirmTexts().title).toBe("Excluir mapeamento?");
    await answerConfirm(true);
    expect(storedProfile("perfil-cadastro")).toBeUndefined();
  });

  it("atalhos globais não disparam com o modal aberto", async () => {
    await setup();
    await openSelectorEdition();
    trashButton("perfil-cadastro").click();
    appUtils.clearSentMessages();
    press(document.activeElement, { key: "S", altKey: true, shiftKey: true });
    await nextTick();
    expect(appUtils.getSentMessages()).toEqual([]);
    expect(isConfirmOpen()).toBe(true);
    await answerConfirm(false);
  });
});

describe("modal de confirmação - Excluir seletor", () => {
  const removeButton = (index) => $(`.selector-editor-field[data-index="${index}"] .selector-editor-remove-field`);

  async function openProfile() {
    await openSelectorEdition();
    click('.selector-editor-profile[data-profile-id="perfil-cadastro"] .selector-editor-toggle');
  }

  it("pede confirmação com título e mensagem do seletor; Cancelar devolve o foco ao botão", async () => {
    await setup();
    await openProfile();
    removeButton(1).focus();
    removeButton(1).click();
    await nextTick();

    expect(confirmTexts()).toEqual({
      title: "Excluir seletor?",
      message: 'Excluir o seletor "#cpf" do campo "CPF"? Esta ação não pode ser desfeita.'
    });
    expect(document.activeElement).toBe($("#confirm-modal-cancel"));
    await answerConfirm(false);
    expect(storedProfile("perfil-cadastro")).toEqual(profile);
    expect(document.activeElement).toBe(removeButton(1));
  });

  it("Excluir apaga só aquele seletor e leva o foco ao Excluir da linha que ocupou o lugar", async () => {
    await setup();
    await openProfile();
    removeButton(0).click();
    await answerConfirm(true);

    expect(storedProfile("perfil-cadastro").fields).toEqual([profile.fields[1]]);
    expect(document.activeElement).toBe(removeButton(0));
  });

  it("sem linha seguinte, o foco vai ao Excluir da linha anterior; sem linhas, ao Adicionar seletor", async () => {
    await setup();
    await openProfile();
    removeButton(1).click();
    await answerConfirm(true);
    expect(document.activeElement).toBe(removeButton(0));

    removeButton(0).click();
    await answerConfirm(true);
    expect(storedProfile("perfil-cadastro").fields).toEqual([]);
    expect(document.activeElement).toBe(profileArticle("perfil-cadastro").querySelector(".selector-editor-add"));
  });

  it("mostra seletor e rótulo com HTML como texto", async () => {
    const label = "<img src=x onerror=alert(1)>";
    await setup({ profiles: [{ ...profile, fields: [{ ...profile.fields[0], label, selector: "#a<b>" }] }] });
    await openProfile();
    removeButton(0).click();
    await nextTick();
    expect(confirmModal().querySelector("img, b")).toBeNull();
    expect(confirmTexts().message).toBe(`Excluir o seletor "#a<b>" do campo "${label}"? Esta ação não pode ser desfeita.`);
    await answerConfirm(false);
  });
});

describe("modal de confirmação - menu do mapeamento (subaba Campos)", () => {
  async function selectProfile() {
    const select = $("#saved-mappings-select");
    select.value = "perfil-cadastro";
    select.dispatchEvent(new Event("change"));
    await nextTick();
  }

  function openMenuAndDelete() {
    click("#mapping-options-button");
    $("#delete-mapping-button").focus();
    click("#delete-mapping-button");
  }

  it("abre o modal citando o mapeamento; Esc cancela e devolve o foco ao botão do menu", async () => {
    await setup();
    await selectProfile();
    openMenuAndDelete();
    await nextTick();

    expect($("#mapping-options-menu").hidden).toBe(true);
    expect(confirmTexts()).toEqual({
      title: "Excluir mapeamento?",
      message: 'Excluir o mapeamento "Cadastro de cliente"? Esta ação não pode ser desfeita.'
    });
    expect(document.activeElement).toBe($("#confirm-modal-cancel"));

    press(document.activeElement, { key: "Escape" });
    await nextTick();
    expect(isConfirmOpen()).toBe(false);
    expect(storedProfile("perfil-cadastro")).toEqual(profile);
    // O item do menu ficou escondido: o foco volta ao botão ⋯ que abre o menu.
    expect(document.activeElement).toBe($("#mapping-options-button"));
  });

  it("Excluir apaga o mapeamento selecionado e atualiza select e status", async () => {
    await setup();
    await selectProfile();
    openMenuAndDelete();
    await answerConfirm(true);

    expect(storedProfile("perfil-cadastro")).toBeUndefined();
    expect(storedProfile("perfil-automatico")).toEqual(secondProfile);
    expect($('#saved-mappings-select option[value="perfil-cadastro"]')).toBeNull();
    expect($("#page-fields-status").textContent).toBe("Mapeamento excluído.");
    expect(document.activeElement).toBe($("#mapping-options-button"));
  });

  it("sem mapeamento selecionado, não abre o modal", async () => {
    await setup();
    openMenuAndDelete();
    await nextTick();
    expect(isConfirmOpen()).toBe(false);
  });
});

describe("confirmDialog - API", () => {
  function mountModal() {
    createPopupDOM();
    return createConfirmDialog(document.querySelector("#confirm-modal"));
  }

  it("devolve true ao confirmar e false ao cancelar", async () => {
    const confirmDialog = mountModal();
    const accepted = confirmDialog({ title: "T", message: "M" });
    document.querySelector("#confirm-modal-confirm").click();
    await expect(accepted).resolves.toBe(true);
    const refused = confirmDialog({ title: "T", message: "M" });
    document.querySelector("#confirm-modal-cancel").click();
    await expect(refused).resolves.toBe(false);
  });

  it("aceita rótulos próprios e o botão neutro (danger: false)", async () => {
    const confirmDialog = mountModal();
    const answer = confirmDialog({ title: "Sair?", message: "Sair agora?", confirmLabel: "Sair", cancelLabel: "Ficar", danger: false });
    expect(document.querySelector("#confirm-modal-confirm").textContent).toBe("Sair");
    expect(document.querySelector("#confirm-modal-cancel").textContent).toBe("Ficar");
    expect(document.querySelector("#confirm-modal-confirm").classList.contains("is-danger")).toBe(false);
    document.querySelector("#confirm-modal-cancel").click();
    await expect(answer).resolves.toBe(false);
  });

  it("um segundo pedido com o modal aberto devolve false na hora", async () => {
    const confirmDialog = mountModal();
    const first = confirmDialog({ title: "A", message: "A" });
    await expect(confirmDialog({ title: "B", message: "B" })).resolves.toBe(false);
    expect(document.querySelector("#confirm-modal-title").textContent).toBe("A");
    document.querySelector("#confirm-modal-confirm").click();
    await expect(first).resolves.toBe(true);
  });

  it("sem o modal no DOM, recusa sem abrir nada", async () => {
    await expect(createConfirmDialog(null)({ title: "A", message: "A" })).resolves.toBe(false);
  });
});

describe("sem confirmação nativa no código-fonte", () => {
  function listFiles(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? listFiles(join(dir, entry.name)) : [join(dir, entry.name)]);
  }

  it("nenhum script de src/scripts chama window.confirm, alert ou prompt", () => {
    const offenders = listFiles(resolve("src/scripts"))
      .filter((file) => file.endsWith(".js"))
      // Ignora só os comentários, que podem citar as palavras.
      .filter((file) => /\b(?:confirm|alert|prompt)\s*\(/.test(readFileSync(file, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "")));
    expect(offenders).toEqual([]);
  });
});
