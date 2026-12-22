(() => {
  "use strict";

  // Guarda de re-injeção: o script pode ser reinjetado pelo popup/painel ou após reload completo
  // da página; navegação SPA same-document NÃO reinjeta. A flag é uma função de vivacidade da
  // instalação anterior: se ela responder "viva", esta execução apenas sai; se lançar (contexto
  // invalidado por update/reload da extensão) ou responder falsy (runtime sem id), reinstala.
  const previousInstall = window.__fakedataContentInstalled;
  if (previousInstall) {
    if (typeof previousInstall !== "function") return; // guarda antiga (booleana), presumida viva
    try {
      if (previousInstall()) return;
    } catch (_error) {
      // Contexto invalidado: segue para a reinstalação autoritativa.
    }
    try {
      previousInstall.dispose?.();
    } catch (_error) {
      // A limpeza não pode impedir a recuperação após um contexto invalidado.
    }
  }
  let disposed = false;
  let disposeNavigationObserver = () => {};

  const modulesReady = Promise.all([
    import(chrome.runtime.getURL("src/scripts/selector-engine.js")),
    import(chrome.runtime.getURL("src/scripts/messages.js"))
  ]);
  let selectorEngine = null;
  let actions = null;
  const markedFields = new Map();
  const pageControls = new Map();
  let pageControlFields = [];
  let lastFillSnapshot = null;
  // Cada "Preencher todos" recebe um número; "Limpar" troca o número e o
  // preenchimento em andamento para no próximo campo em vez de repreencher a página.
  let fillAllRun = 0;
  // Cores do tema escolhido no menu Aparência da extensão ("appearance" em chrome.storage.local,
  // resolvido por domain/appearance.js). Até ler o storage valem as do tema Claro.
  const FALLBACK_TOKENS = Object.freeze({
    accent: "#2450e0", "on-accent": "#ffffff", mark: "#f2d531", "on-mark": "#1b1a10",
    surface: "#ffffff", text: "#1a1d22", "control-border": "#8a93a1"
  });
  let pageTokens = FALLBACK_TOKENS;
  let pageHighContrast = false;
  const controlStyle = document.createElement("style");
  controlStyle.id = "fakedata-page-control-style";
  // Botão flutuante na cor de ação do tema; a borda clara/escura o separa de qualquer fundo.
  const controlCss = () => `
    .fakedata-page-fill {
      position: absolute;
      z-index: 2147483647;
      width: 28px;
      height: 28px;
      padding: 0;
      border: ${pageHighContrast ? 2 : 1}px solid ${pageTokens["on-accent"]};
      border-radius: 6px;
      background: ${pageTokens.accent};
      color: ${pageTokens["on-accent"]};
      box-shadow: 0 0 0 1px ${pageTokens.accent}, 0 2px 8px rgba(15, 23, 42, .25);
      cursor: pointer;
      font: 16px/26px sans-serif;
    }
    .fakedata-page-fill:hover { filter: brightness(.9); }
    .fakedata-page-fill:focus-visible { outline: 3px solid ${pageTokens.mark}; outline-offset: 2px; }
    .fakedata-page-fill:disabled { opacity: .6; cursor: wait; }
    .fakedata-page-fill svg {
      width: 17px;
      height: 17px;
      fill: none;
      stroke: currentColor;
      stroke-linecap: round;
      stroke-linejoin: round;
      stroke-width: 1.7;
    }
  `;
  controlStyle.textContent = controlCss();
  document.documentElement.appendChild(controlStyle);
  modulesReady.then(([engine, messages]) => {
    selectorEngine = engine;
    actions = messages.ACTIONS;
  });

  // Aceita seletor CSS ou XPath (começa com "/" ou "(", como os adicionados à mão no
  // Editar seletores). Lança erro se a sintaxe for inválida, como o querySelector.
  function queryElement(selector) {
    const trimmed = selector.trim();
    if (/^[/(]/.test(trimmed)) {
      const result = document.evaluate(trimmed, document, null, window.XPathResult.FIRST_ORDERED_NODE_TYPE, null);
      return result.singleNodeValue;
    }
    return document.querySelector(selector);
  }

  // Selector discovery and inference live in selector-engine.js.
  function find(selector) {
    if (typeof selector !== "string" || !selector.trim()) return null;
    try {
      const element = queryElement(selector);
      return element instanceof Element ? element : null;
    } catch {
      return null;
    }
  }

  function select2NativeField(element) {
    if (!element) return null;
    if (element.matches("select.select2-hidden-accessible")) return element;

    const combobox = element.matches("[role='combobox']")
      ? element
      : element.querySelector("[role='combobox']");
    if (!combobox) return null;

    const labelledBy = combobox.getAttribute("aria-labelledby") || "";
    const renderedId = labelledBy.split(/\s+/).find((id) => id.startsWith("select2-") && id.endsWith("-container"));
    if (renderedId) {
      const id = renderedId.slice("select2-".length, -"-container".length);
      const field = document.getElementById(id);
      if (field && field.matches("select")) return field;
    }

    const container = element.closest(".select2-container") || combobox.closest(".select2-container");
    if (container) {
      const previous = container.previousElementSibling;
      if (previous && previous.matches("select")) return previous;
    }
    return null;
  }

  function visualTarget(element) {
    if (!element) return null;
    if (element.matches("select.select2-hidden-accessible")) {
      const container = document.getElementById(`select2-${element.id}-container`);
      const selection = container && container.closest(".select2-selection");
      if (selection && selectorEngine.visible(selection)) return selection;
      const select2Container = element.nextElementSibling;
      if (select2Container && select2Container.matches(".select2-container") && selectorEngine.visible(select2Container)) {
        return select2Container;
      }
    }
    if (selectorEngine.isCustomSelect(element)) {
      const customTarget = element.querySelector("input, [role='combobox'], .ui-autocomplete-multiselect") || element;
      if (selectorEngine.visible(customTarget)) return customTarget;
    }
    if (selectorEngine.visible(element)) return element;
    const container = element.closest(".form-group, fieldset, [role='group']");
    return container && selectorEngine.visible(container) ? container : null;
  }

  // `:disabled` também cobre a opção dentro de <optgroup disabled>, em que option.disabled é false.
  function waitForSelectOptions(element, timeout = 700) {
    const startedAt = Date.now();
    return new Promise((resolve) => {
      const check = () => {
        const options = Array.from(element.options).filter((option) =>
          !option.matches(":disabled") && option.value.trim() !== "" && option.textContent.trim() !== ""
        );
        if (options.length || Date.now() - startedAt >= timeout) {
          resolve(options);
          return;
        }
        setTimeout(check, 100);
      };
      check();
    });
  }

  // Opção usada quando nenhuma corresponde ao valor gerado. A escolha vem do popup
  // (`optionPick`, número em [0, 1) tirado do random() do domínio, semeado com seed),
  // porque este script clássico não importa random-source.js e Math.random furaria o
  // seed. Sem o campo (ou com valor inválido), usa a primeira opção: sempre a mesma.
  function pickOption(options, optionPick) {
    const pick = Number(optionPick);
    const index = Number.isFinite(pick) && pick >= 0 && pick < 1 ? Math.floor(pick * options.length) : 0;
    return options[index];
  }

  function fillSelect(element, value, optionPick) {
    // Valor vazio: volta ao placeholder, que o preenchimento normal ignora.
    if (selectorEngine.normalize(value) === "") {
      element.value = "";
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return Promise.resolve(true);
    }
    return waitForSelectOptions(element).then((options) => {
      if (!options.length) return false;

      const matchIndex = selectorEngine.findMatchingOption(
        options.map((option) => ({ value: option.value, text: option.textContent })), value);
      const option = options[matchIndex] || pickOption(options, optionPick);
      element.value = option.value;
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    });
  }

  function closeCustomMenus() {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    document.querySelectorAll("multi-select > div, .ui-autocomplete-multiselect + div").forEach((menu) => {
      if (menu.querySelector("li[list-select]")) menu.style.display = "none";
    });
  }

  function closeCustomMenu(element) {
    const menu = element.querySelector("div > ul.ui-autocomplete, ul.ui-autocomplete");
    if (menu) {
      const wrapper = menu.parentElement;
      if (wrapper) wrapper.style.display = "none";
    }
    closeCustomMenus();
  }

  // Opção que a página não deixa escolher: aria-disabled (nela ou num ancestral), disabled
  // nativo ou classe terminada em "disabled" ("ui-state-disabled", "Mui-disabled",
  // "select2-results__option--disabled").
  function isOptionDisabled(option) {
    return Boolean(option.closest("[aria-disabled='true']")) || option.matches(":disabled") ||
      Array.from(option.classList).some((name) => /(^|[-_])disabled$/i.test(name) && !/^(not|non)-/i.test(name));
  }

  const cleanText = (value) => String(value || "").replace(/\s+/g, " ").trim();

  // Texto da última opção clicada em cada select customizado, para o Desfazer.
  const customPicks = new WeakMap();

  function customTrigger(element) {
    return element.querySelector("input, [role='combobox'], .ui-autocomplete-multiselect") || element;
  }

  // Opções visíveis e habilitadas com a lista aberta (dentro do componente ou solta na página).
  function openCustomOptions(element) {
    const localOptions = Array.from(element.querySelectorAll(selectorEngine.SELECT2_OPTION_SELECTOR));
    return (localOptions.length ? localOptions : Array.from(document.querySelectorAll(selectorEngine.SELECT2_OPTION_SELECTOR)))
      .filter((option) => selectorEngine.visible(option) && !isOptionDisabled(option));
  }

  function fillCustomSelect(element, value, optionPick) {
    customTrigger(element).click();
    const options = openCustomOptions(element);
    if (!options.length) {
      closeCustomMenu(element);
      return false;
    }
    const matchIndex = selectorEngine.findMatchingOption(options.map((item) => ({ text: item.textContent })), value);
    const option = options[matchIndex] || pickOption(options, optionPick);
    customPicks.set(element, cleanText(option.textContent));
    option.click();
    closeCustomMenu(element);
    return true;
  }

  // ----- Desfazer em select: volta ao que era ou devolve false. Nunca sorteia nem usa a primeira opção. -----

  // Opções escolhidas no select nativo; lista vazia = nada escolhido (selectedIndex -1).
  function readNativeSelection(element) {
    return Array.from(element.selectedOptions).map(({ index, value, textContent }) => ({ index, value, text: textContent }));
  }

  // Aceita opção vazia ou desabilitada, porque era a da página. Espera as opções voltarem
  // (listas em cascata) pelo mesmo tempo do preenchimento.
  async function restoreNativeSelection(element, selection) {
    const locate = ({ index, value, text }) => {
      const options = Array.from(element.options);
      const same = (option) => Boolean(option) && option.value === value && option.textContent === text;
      return same(options[index]) ? options[index] : options.find(same) || options.find((option) => option.value === value);
    };
    if (element.disabled || !await waitUntil(() => selection.every(locate), 700)) return false;
    const targets = selection.map(locate);
    if (element.multiple) Array.from(element.options).forEach((option) => { option.selected = targets.includes(option); });
    else element.selectedIndex = targets.length ? targets[0].index : -1;
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  const isOptionSelected = (option) =>
    option.getAttribute("aria-selected") === "true" || option.getAttribute("aria-checked") === "true";

  // Opções do componente mesmo com a lista fechada: dentro dele ou na lista de aria-controls/aria-owns.
  function linkedCustomOptions(element) {
    const containers = [element];
    [element, customTrigger(element)].forEach((node) => ["aria-controls", "aria-owns"].forEach((attribute) => {
      (node.getAttribute(attribute) || "").split(/\s+/).filter(Boolean).forEach((id) => {
        const list = document.getElementById(id);
        if (list) containers.push(list);
      });
    }));
    return [...new Set(containers.flatMap((container) => Array.from(container.querySelectorAll(selectorEngine.SELECT2_OPTION_SELECTOR))))];
  }

  const customInputs = (element) => (element.matches("input, textarea") ? [element] : Array.from(element.querySelectorAll("input, textarea")));

  // O que o select customizado deixa ver da escolha: texto mostrado (sem a lista), value dos
  // inputs internos e opções com aria-selected. A opção só em foco (aria-activedescendant) não conta.
  function readCustomState(element) {
    const copy = element.cloneNode(true);
    copy.querySelectorAll(`[role='listbox'], ul.ui-autocomplete, ${selectorEngine.SELECT2_OPTION_SELECTOR}`).forEach((node) => node.remove());
    const options = linkedCustomOptions(element);
    const activeId = customTrigger(element).getAttribute("aria-activedescendant");
    const list = options.length ? options[0].closest("[role='listbox']") : null;
    return {
      shown: cleanText(copy.textContent),
      values: customInputs(element).map((input) => (["checkbox", "radio"].includes(input.type) ? String(input.checked) : input.value)),
      selected: options.filter((option) => isOptionSelected(option) && !(activeId && option.id === activeId)).map((option) => cleanText(option.textContent)),
      multiple: Boolean(list) && list.getAttribute("aria-multiselectable") === "true"
    };
  }

  const sameList = (first, second) => first.length === second.length && first.every((item, index) => item === second[index]);
  const sameDisplay = (first, second) => first.shown === second.shown && sameList(first.values, second.values);
  const sameCustomState = (first, second) => sameDisplay(first, second) && sameList(first.selected, second.selected);

  // Clica na opção com exatamente este texto; sem ela, fecha a lista e não clica em nada.
  async function clickCustomOption(element, texts) {
    const linked = linkedCustomOptions(element);
    const locate = (options) => {
      const text = texts.find((item) => options.some((option) => cleanText(option.textContent) === item));
      return options.find((option) => cleanText(option.textContent) === text);
    };
    if (linked.length && !locate(linked.filter((option) => !isOptionDisabled(option)))) return false;
    customTrigger(element).click();
    await waitUntil(() => openCustomOptions(element).length);
    const option = locate(openCustomOptions(element));
    if (option) option.click();
    closeCustomMenu(element);
    return Boolean(option);
  }

  async function restoreCustomSelect(element, { custom: before, after, picked }) {
    const current = readCustomState(element);
    if (sameCustomState(current, before)) {
      // Já está como antes. Se nem o preenchimento mudou o que se vê, só dá para afirmar
      // isso quando ele escolheu a mesma opção de antes.
      return !picked || !after || !sameCustomState(after, before) ||
        [before.shown, ...before.values, ...before.selected].includes(picked);
    }
    // O input interno estava vazio e é a única diferença: basta limpar.
    const trigger = customTrigger(element);
    const triggerIndex = customInputs(element).indexOf(trigger);
    if (triggerIndex !== -1 && before.values[triggerIndex] === "" &&
      sameCustomState({ ...current, values: current.values.map((value, index) => (index === triggerIndex ? "" : value)) }, before)) {
      setNativeValue(trigger, "");
      closeCustomMenus();
      return waitUntil(() => sameCustomState(readCustomState(element), before));
    }
    if (before.multiple) {
      const changed = current.selected.filter((text) => !before.selected.includes(text))
        .concat(before.selected.filter((text) => !current.selected.includes(text)));
      for (const text of changed) {
        if (!await clickCustomOption(element, [text])) return false;
      }
      return waitUntil(() => sameCustomState(readCustomState(element), before));
    }
    const texts = [before.shown, ...before.values, ...before.selected].filter(Boolean);
    if (!texts.length || !await clickCustomOption(element, texts)) return false;
    return waitUntil(() => {
      const state = readCustomState(element);
      return sameDisplay(state, before) && (!before.selected.length || sameList(state.selected, before.selected));
    });
  }

  function setNativeValue(element, value) {
    assignNativeValue(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function assignNativeValue(element, value) {
    const prototype = element.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype :
      element.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
    if (descriptor && descriptor.set) descriptor.set.call(element, String(value));
    else element.value = String(value);
  }

  function dispatchTypedInput(element, data, inputType) {
    const InputEventConstructor = element.ownerDocument.defaultView.InputEvent;
    if (typeof InputEventConstructor === "function") {
      element.dispatchEvent(new InputEventConstructor("input", {
        bubbles: true,
        data,
        inputType
      }));
      return;
    }
    element.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function typeTextValue(element, value) {
    const text = String(value);
    if (element.value) {
      assignNativeValue(element, "");
      dispatchTypedInput(element, null, "deleteContentBackward");
    }
    for (const character of text) {
      assignNativeValue(element, `${element.value || ""}${character}`);
      dispatchTypedInput(element, character, "insertText");
    }
    if (!text.length && !element.value) dispatchTypedInput(element, "", "insertText");
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function supportsIncrementalTyping(element) {
    return element.tagName === "TEXTAREA" ||
      (element.tagName === "INPUT" && ["text", "email", "password", "search", "tel", "url"].includes(element.type));
  }

  function wait(milliseconds) {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
  }

  // true assim que check() valer; false se não valer dentro do prazo.
  async function waitUntil(check, timeout = 300) {
    const startedAt = Date.now();
    while (!check()) {
      if (Date.now() - startedAt >= timeout) return false;
      await wait(20);
    }
    return true;
  }

  function snapshotField(selector) {
    try {
      const mappedElement = find(selector);
      const element = select2NativeField(mappedElement) || mappedElement;
      if (!element) return null;
      if (element.type === "checkbox" || element.type === "radio") {
        return { selector, checked: Boolean(element.checked) };
      }
      if (selectorEngine.isCustomSelect(element)) return { selector, custom: readCustomState(element) };
      if (element.tagName === "SELECT") return { selector, selection: readNativeSelection(element) };
      return { selector, value: element.value == null ? "" : String(element.value) };
    } catch {
      return null;
    }
  }

  function fieldElement(selector) {
    const mappedElement = find(selector);
    return select2NativeField(mappedElement) || mappedElement;
  }

  // Volta um campo ao estado do snapshot; false quando não dá para garantir que voltou.
  async function restoreField(item) {
    const element = fieldElement(item.selector);
    if (!element) return false;
    if (item.selection) return restoreNativeSelection(element, item.selection);
    if (item.custom) return restoreCustomSelect(element, item);
    return fill(item.selector, Object.prototype.hasOwnProperty.call(item, "checked") ? item.checked : item.value);
  }

  // Botões entram no mapeamento automático só como seletor: preencher nunca clica neles.
  function isButtonLike(element) {
    if (element.tagName === "BUTTON") return true;
    if (element.tagName === "INPUT") return ["submit", "button", "reset", "image"].includes(String(element.type).toLowerCase());
    return element.getAttribute("role") === "button";
  }

  async function fill(selector, value, optionPick) {
    const mappedElement = find(selector);
    const element = select2NativeField(mappedElement) || mappedElement;
    if (!element || element.disabled || isButtonLike(element)) return false;
    if (element.type === "checkbox" || element.type === "radio") {
      const shouldBeChecked = Boolean(value);
      if (element.checked !== shouldBeChecked) element.click();
      return true;
    }
    if (selectorEngine.isCustomSelect(element)) {
      return fillCustomSelect(element, value, optionPick);
    }
    if (element.tagName === "SELECT") {
      return await fillSelect(element, value, optionPick);
    }
    if (element.type === "date" && /^\d{2}\/\d{2}\/\d{4}$/.test(String(value))) {
      const parts = String(value).split("/");
      value = `${parts[2]}-${parts[1]}-${parts[0]}`;
    } else if (element.type === "month" && /^\d{2}\/\d{2}\/\d{4}$/.test(String(value))) {
      const parts = String(value).split("/");
      value = `${parts[2]}-${parts[1]}`;
    } else if (element.type === "number" && /^\D*[\d.,]+/.test(String(value))) {
      value = String(value).replace(/[^\d,.-]/g, "");
      value = /,\d{1,2}$/.test(value)
        ? value.replace(/\./g, "").replace(",", ".")
        : value.replace(/[^\d-]/g, "");
    }
    if (supportsIncrementalTyping(element)) typeTextValue(element, value);
    else setNativeValue(element, value);
    return true;
  }

  function clearTarget(selector) {
    if (typeof selector !== "string" || !selector.trim()) {
      throw new Error("Seletor inválido: valor vazio");
    }
    let element;
    try {
      element = queryElement(selector);
    } catch {
      throw new Error(`Seletor inválido: ${selector}`);
    }
    if (!(element instanceof Element)) throw new Error(`Elemento não encontrado: ${selector}`);
    return element;
  }

  function isContentEditableElement(element) {
    const editable = element.getAttribute("contenteditable");
    if (editable !== null) return editable.toLowerCase() !== "false";
    return element.isContentEditable === true;
  }

  function clearSelect(element) {
    const hasEmptyOption = Array.from(element.options).some((option) => option.value === "");
    if (hasEmptyOption) element.value = "";
    else element.selectedIndex = -1;
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function clearCustomSelect(element) {
    closeCustomMenus();
    const trigger = element.querySelector("input, [role='combobox'], .ui-autocomplete-multiselect") || element;
    if (trigger.matches("input, textarea")) {
      // setNativeValue já dispara input + change.
      setNativeValue(trigger, "");
    } else {
      trigger.textContent = "";
      trigger.dispatchEvent(new Event("input", { bubbles: true }));
      trigger.dispatchEvent(new Event("change", { bubbles: true }));
    }
    closeCustomMenus();
  }

  function clear(selector) {
    const mappedElement = clearTarget(selector);
    const element = select2NativeField(mappedElement) || mappedElement;
    if (element.type === "checkbox") {
      // `click()` mantém o mesmo caminho usado no preenchimento e notifica
      // frameworks controlados (React mapeia onChange de checkbox para click).
      if (element.checked) element.click();
      return true;
    }
    if (element.type === "radio") {
      element.checked = false;
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    if (selectorEngine.isCustomSelect(element)) {
      clearCustomSelect(element);
      return true;
    }
    if (element.tagName === "SELECT") {
      clearSelect(element);
      return true;
    }
    if (!["INPUT", "TEXTAREA"].includes(element.tagName) && isContentEditableElement(element)) {
      element.textContent = "";
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    setNativeValue(element, "");
    return true;
  }

  // Destaques temporários do Localizar, por elemento: guarda o estilo de antes do
  // primeiro clique, para que cliques seguidos só reiniciem o tempo.
  const activeHighlights = new Map();
  const HIGHLIGHT_DURATION_MS = 1400;
  // Marca-texto da Ficha: contorno amarelo por fora e anel escuro por dentro, visível em
  // fundo claro ou escuro. Nos temas de alto contraste o contorno passa de 3 para 4 px.
  const STYLE_PROPERTIES = ["outline", "outline-offset", "box-shadow"];

  function readOutline(target) {
    return Object.fromEntries(STYLE_PROPERTIES.map((property) => [property, {
      value: target.style.getPropertyValue(property),
      priority: target.style.getPropertyPriority(property)
    }]));
  }

  function writeOutline(target, saved) {
    STYLE_PROPERTIES.forEach((property) => target.style.setProperty(property, saved[property].value, saved[property].priority));
  }

  // `!important` vence páginas que zeram o contorno (ex.: `.form-control { outline: none !important }`).
  function applyMarkOutline(target) {
    target.style.setProperty("outline", `${pageHighContrast ? 4 : 3}px solid ${pageTokens.mark}`, "important");
    target.style.setProperty("outline-offset", "2px", "important");
    target.style.setProperty("box-shadow", `0 0 0 2px ${pageTokens["on-mark"]}`, "important");
  }

  function isMarkedTarget(target) {
    return Array.from(markedFields.values()).some((marked) => marked.target === target);
  }

  function highlight(selector) {
    const element = find(selector);
    if (!element) return false;
    const target = selectorEngine.isCustomSelect(element)
      ? (element.querySelector("input, [role='combobox'], .ui-autocomplete-multiselect") || element)
      : element;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    let state = activeHighlights.get(target);
    if (state) clearTimeout(state.timer);
    else {
      state = { saved: readOutline(target) };
      activeHighlights.set(target, state);
    }
    applyMarkOutline(target);
    state.timer = setTimeout(() => {
      activeHighlights.delete(target);
      // Se o campo foi marcado durante o destaque, a marcação continua.
      if (isMarkedTarget(target)) applyMarkOutline(target);
      else writeOutline(target, state.saved);
    }, HIGHLIGHT_DURATION_MS);
    return true;
  }

  function mark(selector) {
    const element = find(selector);
    if (!element) return false;
    return markElement(element, selector);
  }

  function markElement(element, key) {
    if (markedFields.has(key)) return true;
    const target = visualTarget(element);
    if (!target) return false;
    const existing = Array.from(markedFields.values()).find((marked) => marked.target === target);
    if (existing) {
      markedFields.set(key, existing);
      return true;
    }
    // Durante um destaque do Localizar, o estilo "de antes" é o guardado por ele, não o do destaque.
    const original = activeHighlights.get(target)?.saved || readOutline(target);
    applyMarkOutline(target);
    markedFields.set(key, { target, saved: original });
    return true;
  }

  function selectorMatches(selector, keyPrefix) {
    let elements;
    try {
      elements = Array.from(document.querySelectorAll(selector));
    } catch {
      return null;
    }
    return elements.map((element, index) => ({ element, key: `${keyPrefix}${index}` }));
  }

  function markSelectorMatches(selector) {
    const matches = selectorMatches(selector, `__playground__${selector}::`);
    if (!matches) return { invalid: true, count: 0 };
    const marked = matches.filter(({ element, key }) => markElement(element, key)).length;
    return { count: marked };
  }

  function unmarkSelectorMatches(selector) {
    const prefix = `__playground__${selector}::`;
    const keys = Array.from(markedFields.keys()).filter((key) => key.startsWith(prefix));
    keys.forEach((key) => unmark(key));
    return { count: keys.length };
  }

  function unmark(selector) {
    const marked = markedFields.get(selector);
    if (marked) {
      markedFields.delete(selector);
      const stillMarked = Array.from(markedFields.values()).some((item) => item.target === marked.target);
      if (!stillMarked) writeOutline(marked.target, marked.saved);
      return true;
    }
    const element = find(selector);
    const target = visualTarget(element);
    if (target) {
      target.style.removeProperty("outline");
      target.style.removeProperty("outline-offset");
      // O anel da marcação é sempre "important"; sombra da própria página fica.
      if (target.style.getPropertyPriority("box-shadow") === "important") target.style.removeProperty("box-shadow");
    }
    return true;
  }

  function clearMarks() {
    const uniqueMarks = new Set(markedFields.values());
    uniqueMarks.forEach((marked) => writeOutline(marked.target, marked.saved));
    markedFields.clear();
  }

  function removePageControls() {
    pageControls.forEach((button) => button.remove());
    pageControls.clear();
  }

  const messageListener = (message, sender, sendResponse) => {
    if (disposed) return false;
    modulesReady
      .then(() => handleMessage(message, sender, sendResponse))
      .catch(() => sendResponse({ error: "Não foi possível carregar o motor de mapeamento." }));
    return true;
  };

  const installationProbe = () => !disposed && Boolean(chrome.runtime && chrome.runtime.id);
  // Resolve quando os módulos dinâmicos carregaram e os handlers estão prontos.
  installationProbe.ready = modulesReady.then(() => undefined, () => undefined);
  installationProbe.dispose = () => {
    if (disposed) return;
    disposed = true;
    disposePageShortcuts();
    disposePageAppearance();
    disposeAutoMap();
    disposeNavigationObserver();
    clearMarks();
    removePageControls();
    controlStyle.remove();
    try {
      chrome.runtime?.onMessage?.removeListener?.(messageListener);
    } catch (_error) {
      // O runtime anterior pode já ter sido invalidado.
    }
  };
  window.__fakedataContentInstalled = installationProbe;

  // Atalhos do FakeData com o foco na página testada. O keydown é escutado na fase de
  // captura da janela; quando a combinação é de um atalho configurado (fakedata-shortcuts,
  // com os padrões quando ausente), a página não recebe a tecla e a extensão aberta (painel
  // lateral ou aba) executa a ação. Combinações que não são do FakeData seguem para a página.
  // Todos os atalhos exigem modificador, então valem mesmo com o foco num campo.
  const SHORTCUTS_STORAGE_KEY = "fakedata-shortcuts";
  const SHORTCUT_NOTICE_ID = "fakedata-shortcut-notice";
  const SHORTCUT_NOTICE_MS = 3500;
  const NO_VIEW_NOTICE = "Abra o FakeData no painel lateral para usar os atalhos.";
  const UNAVAILABLE_NOTICE = "Essa ação não está disponível agora no FakeData.";
  let shortcutsModule = null;
  let pageShortcuts = null;
  let shortcutNoticeTimer = null;

  function isContextInvalidated(error) {
    return /Extension context invalidated/i.test(String(error && error.message || error));
  }

  function applyStoredShortcuts(stored) {
    if (shortcutsModule) pageShortcuts = shortcutsModule.mergeWithDefaults(stored);
  }

  function loadPageShortcuts() {
    const storage = chrome.storage && chrome.storage.local;
    if (!storage || typeof storage.get !== "function") {
      applyStoredShortcuts(null);
      return;
    }
    try {
      storage.get({ [SHORTCUTS_STORAGE_KEY]: null }, (result) => {
        const error = chrome.runtime.lastError;
        applyStoredShortcuts(error || !result ? null : result[SHORTCUTS_STORAGE_KEY]);
      });
    } catch (_error) {
      // Contexto invalidado: sem storage, valem os padrões até a reinstalação.
      applyStoredShortcuts(null);
    }
  }

  function onShortcutsChanged(changes, areaName) {
    if (disposed || areaName !== "local" || !changes || !changes[SHORTCUTS_STORAGE_KEY]) return;
    applyStoredShortcuts(changes[SHORTCUTS_STORAGE_KEY].newValue);
  }

  function removeShortcutNotice() {
    clearTimeout(shortcutNoticeTimer);
    shortcutNoticeTimer = null;
    const notice = document.getElementById(SHORTCUT_NOTICE_ID);
    if (notice) notice.remove();
  }

  // Aviso curto no canto da página. Estilos por CSSOM com !important no host (não dependem
  // de <style> nem são afetados pelo CSS da página) e texto num shadow root via textContent.
  function showShortcutNotice(text) {
    let notice = document.getElementById(SHORTCUT_NOTICE_ID);
    if (!notice) {
      notice = document.createElement("div");
      notice.id = SHORTCUT_NOTICE_ID;
      notice.dataset.fakedataControl = "true";
      notice.setAttribute("role", "status");
      notice.setAttribute("aria-live", "polite");
      const styles = {
        all: "initial",
        position: "fixed",
        right: "16px",
        bottom: "16px",
        "z-index": "2147483647",
        "max-width": "320px",
        padding: "10px 14px",
        "border-radius": "8px",
        background: pageTokens.surface,
        color: pageTokens.text,
        border: `1px solid ${pageTokens["control-border"]}`,
        "box-shadow": "0 4px 14px rgba(15, 23, 42, .35)",
        font: "14px/1.4 sans-serif",
        "pointer-events": "none"
      };
      Object.entries(styles).forEach(([property, value]) => notice.style.setProperty(property, value, "important"));
      if (typeof notice.attachShadow === "function") notice.attachShadow({ mode: "open" });
      document.documentElement.appendChild(notice);
    }
    (notice.shadowRoot || notice).textContent = text;
    clearTimeout(shortcutNoticeTimer);
    shortcutNoticeTimer = setTimeout(removeShortcutNotice, SHORTCUT_NOTICE_MS);
  }

  function requestShortcutAction(actionId) {
    try {
      chrome.runtime.sendMessage({ action: actions.PAGE_SHORTCUT_PRESSED, shortcutAction: actionId }, (response) => {
        // Ler lastError evita o aviso "Unchecked runtime.lastError" no console da página.
        const error = chrome.runtime.lastError;
        if (disposed) return;
        if (error || !response || !response.received) showShortcutNotice(NO_VIEW_NOTICE);
        else if (!response.executed) showShortcutNotice(UNAVAILABLE_NOTICE);
      });
    } catch (error) {
      // Extensão recarregada ou atualizada: para de interceptar sem quebrar a página.
      if (isContextInvalidated(error)) installationProbe.dispose();
    }
  }

  function onPageKeydown(event) {
    if (disposed || !pageShortcuts || !actions || !shortcutsModule) return;
    const actionId = shortcutsModule.matchShortcut(pageShortcuts, event);
    if (!actionId) return;
    let alive = false;
    try {
      alive = installationProbe();
    } catch (_error) {
      alive = false;
    }
    if (!alive) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    requestShortcutAction(actionId);
  }

  function disposePageShortcuts() {
    window.removeEventListener("keydown", onPageKeydown, true);
    removeShortcutNotice();
    try {
      chrome.storage?.onChanged?.removeListener?.(onShortcutsChanged);
    } catch (_error) {
      // O runtime anterior pode já ter sido invalidado.
    }
  }

  // Carregado à parte de modulesReady: se falhar, o mapeamento continua funcionando.
  installationProbe.shortcutsReady = import(chrome.runtime.getURL("src/scripts/domain/keyboard-shortcuts.js"))
    .then((module) => {
      if (disposed) return;
      shortcutsModule = module;
      loadPageShortcuts();
      if (chrome.storage?.onChanged && typeof chrome.storage.onChanged.addListener === "function") {
        chrome.storage.onChanged.addListener(onShortcutsChanged);
      }
      window.addEventListener("keydown", onPageKeydown, true);
    })
    .catch(() => undefined);

  // Aparência: lê "appearance" do storage, resolve o tema (inclusive Seguir o sistema, pelas
  // preferências desta janela) e acompanha as mudanças por storage.onChanged e matchMedia.
  // Sem action nova em messages.js. Carregado à parte: se falhar, ficam as cores do Claro.
  const APPEARANCE_STORAGE_KEY = "appearance";
  let appearanceModule = null;
  let storedAppearance = null;
  const systemMediaLists = [];

  function applyPageAppearance() {
    if (!appearanceModule || disposed) return;
    const resolved = appearanceModule.resolvePageTokens(storedAppearance, appearanceModule.readSystemPreferences(window));
    pageTokens = resolved.tokens;
    pageHighContrast = resolved.highContrast;
    controlStyle.textContent = controlCss();
    // Campos já marcados e destaques em andamento passam para as cores novas.
    new Set(Array.from(markedFields.values()).map((marked) => marked.target)).forEach(applyMarkOutline);
    activeHighlights.forEach((_state, target) => applyMarkOutline(target));
  }

  function loadPageAppearance(done) {
    const storage = chrome.storage && chrome.storage.local;
    if (!storage || typeof storage.get !== "function") {
      applyPageAppearance();
      done();
      return;
    }
    try {
      storage.get({ [APPEARANCE_STORAGE_KEY]: null }, (result) => {
        const error = chrome.runtime.lastError;
        storedAppearance = error || !result ? null : result[APPEARANCE_STORAGE_KEY];
        applyPageAppearance();
        done();
      });
    } catch (_error) {
      // Contexto invalidado: ficam as cores atuais.
      done();
    }
  }

  function onAppearanceChanged(changes, areaName) {
    if (disposed || areaName !== "local" || !changes || !changes[APPEARANCE_STORAGE_KEY]) return;
    storedAppearance = changes[APPEARANCE_STORAGE_KEY].newValue;
    applyPageAppearance();
  }

  function disposePageAppearance() {
    systemMediaLists.forEach((list) => list.removeEventListener("change", applyPageAppearance));
    systemMediaLists.length = 0;
    try {
      chrome.storage?.onChanged?.removeListener?.(onAppearanceChanged);
    } catch (_error) {
      // O runtime anterior pode já ter sido invalidado.
    }
  }

  // Mapeamento automático durante a navegação (ADR 016). A sessão fica em
  // chrome.storage.local (fakedata-auto-map) e vale para a origem onde foi iniciada.
  // Com ela ativa e sem pausa, mudanças no DOM (com espera) disparam uma captura dos
  // campos e botões visíveis; as regras de estado/limite vêm de domain/auto-map.js.
  // Nada do que é digitado é lido ou salvo: só seletores e metadados.
  const AUTO_MAP_SESSION_KEY = "fakedata-auto-map";
  const MAPPINGS_STORAGE_KEY = "fakedata-field-mappings";
  const AUTO_MAP_INDICATOR_ID = "fakedata-auto-map-indicator";
  const AUTO_MAP_WATCHED_ATTRIBUTES = ["style", "class", "hidden", "open", "aria-hidden", "aria-expanded", "disabled"];
  let autoMapModule = null;
  let autoMapSession = null;
  let autoMapObserver = null;
  let autoMapTimer = null;
  let autoMapLastSignature = "";
  let autoMapSaving = false;
  let autoMapPending = false;
  let autoMapLastOutcome = null;

  function autoMapActiveHere() {
    return Boolean(autoMapModule) && autoMapModule.isAutoMapSessionActiveFor(autoMapSession, window.location.href);
  }

  function autoMapStorage() {
    const storage = chrome.storage && chrome.storage.local;
    return storage && typeof storage.get === "function" ? storage : null;
  }

  function handleAutoMapError(error) {
    // Extensão recarregada ou atualizada: para tudo sem quebrar a página.
    if (isContextInvalidated(error)) installationProbe.dispose();
  }

  function readAutoMapSession(callback) {
    const storage = autoMapStorage();
    if (!storage) {
      callback(null);
      return;
    }
    try {
      storage.get({ [AUTO_MAP_SESSION_KEY]: null }, (result) => {
        const error = chrome.runtime.lastError;
        callback(error || !result ? null : result[AUTO_MAP_SESSION_KEY]);
      });
    } catch (error) {
      handleAutoMapError(error);
      callback(null);
    }
  }

  function writeAutoMapSession(changes) {
    const storage = autoMapStorage();
    if (!storage || !autoMapSession) return;
    const next = { ...autoMapSession, ...changes };
    try {
      storage.set({ [AUTO_MAP_SESSION_KEY]: next }, () => {
        if (chrome.runtime.lastError) renderAutoMapIndicator("Não foi possível atualizar o mapeamento automático.");
      });
    } catch (error) {
      handleAutoMapError(error);
    }
  }

  function applyAutoMapSession(session) {
    autoMapSession = session || null;
    if (disposed) return;
    if (!autoMapActiveHere()) {
      stopAutoMapObserver();
      removeAutoMapIndicator();
      autoMapLastSignature = "";
      return;
    }
    renderAutoMapIndicator();
    if (autoMapSession.paused) {
      stopAutoMapObserver();
      return;
    }
    startAutoMapObserver();
    scheduleAutoMapCapture();
  }

  function isOwnControlNode(node) {
    return node instanceof Element && Boolean(node.closest("[data-fakedata-control]"));
  }

  function isRelevantAutoMapMutation(record) {
    if (isOwnControlNode(record.target)) return false;
    if (record.type !== "childList") return true;
    const nodes = Array.from(record.addedNodes).concat(Array.from(record.removedNodes))
      .filter((node) => node instanceof Element);
    return nodes.some((node) => !node.matches("[data-fakedata-control]"));
  }

  function startAutoMapObserver() {
    if (autoMapObserver || !document.body) return;
    autoMapObserver = new MutationObserver((records) => {
      if (records.some(isRelevantAutoMapMutation)) scheduleAutoMapCapture();
    });
    autoMapObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: AUTO_MAP_WATCHED_ATTRIBUTES
    });
    window.addEventListener("popstate", scheduleAutoMapCapture);
    window.addEventListener("hashchange", scheduleAutoMapCapture);
  }

  function stopAutoMapObserver() {
    clearTimeout(autoMapTimer);
    autoMapTimer = null;
    if (!autoMapObserver) return;
    autoMapObserver.disconnect();
    autoMapObserver = null;
    window.removeEventListener("popstate", scheduleAutoMapCapture);
    window.removeEventListener("hashchange", scheduleAutoMapCapture);
  }

  function scheduleAutoMapCapture() {
    if (disposed || !autoMapActiveHere() || autoMapSession.paused) return;
    clearTimeout(autoMapTimer);
    autoMapTimer = setTimeout(captureAutoMapState, autoMapModule.AUTO_MAP_LIMITS.debounceMs);
  }

  function captureAutoMapState() {
    autoMapTimer = null;
    if (disposed || !autoMapActiveHere() || autoMapSession.paused) return;
    if (autoMapSaving) {
      autoMapPending = true;
      return;
    }
    const url = window.location.href;
    const elements = selectorEngine.scanAutoMapElements();
    const route = autoMapModule.normalizeRoute(url);
    const signature = `${route ? route.key : url}::${elements.map((item) => item.selector).sort().join("|")}`;
    if (signature === autoMapLastSignature) return;
    const storage = autoMapStorage();
    if (!storage) return;
    const siteKey = autoMapModule.siteKeyFor(url);
    autoMapSaving = true;
    const finish = (outcome, saved) => {
      autoMapSaving = false;
      autoMapLastOutcome = outcome;
      // Só lembra a tela salva: depois de uma falha, a próxima mudança tenta de novo.
      if (saved) autoMapLastSignature = signature;
      renderAutoMapIndicator();
      if (autoMapPending) {
        autoMapPending = false;
        scheduleAutoMapCapture();
      }
    };
    try {
      storage.get({ [MAPPINGS_STORAGE_KEY]: {} }, (result) => {
        if (disposed) return;
        if (chrome.runtime.lastError) {
          finish({ status: "error", warning: "Não foi possível ler os mapeamentos salvos." }, false);
          return;
        }
        const stored = (result && result[MAPPINGS_STORAGE_KEY]) || {};
        if (Array.isArray(stored[siteKey])) {
          // Formato antigo (lista): a migração roda quando a extensão é aberta; não sobrescreve.
          finish({ status: "legacy", warning: "Abra o FakeData uma vez neste site para atualizar os mapeamentos antigos." }, false);
          return;
        }
        const application = stored[siteKey] && Array.isArray(stored[siteKey].pages) ? stored[siteKey] : { pages: [] };
        const { pages, outcome } = autoMapModule.applyAutoMapSnapshot(application.pages, elements, { url });
        if (pages === application.pages) {
          finish(outcome, true);
          return;
        }
        stored[siteKey] = { ...application, pages };
        storage.set({ [MAPPINGS_STORAGE_KEY]: stored }, () => {
          if (disposed) return;
          if (chrome.runtime.lastError) {
            finish({ ...outcome, status: "error", warning: "Não foi possível salvar o mapeamento automático (armazenamento cheio?)." }, false);
            return;
          }
          finish(outcome, true);
        });
      });
    } catch (error) {
      autoMapSaving = false;
      handleAutoMapError(error);
    }
  }

  function autoMapStatusText() {
    if (autoMapSession && autoMapSession.paused) return "FakeData: mapeamento pausado";
    const outcome = autoMapLastOutcome;
    if (outcome && outcome.state && outcome.elementCount) {
      const elements = `${outcome.elementCount} ${outcome.elementCount === 1 ? "elemento" : "elementos"}`;
      return `FakeData mapeando · estado ${outcome.state} · ${elements}`;
    }
    if (outcome && outcome.warning) return `FakeData: ${outcome.warning}`;
    return "FakeData mapeando esta tela…";
  }

  function styleIndicatorPart(element, styles) {
    Object.entries(styles).forEach(([property, value]) => element.style.setProperty(property, value, "important"));
  }

  function createIndicatorButton(action, text) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.autoMapAction = action;
    button.textContent = text;
    styleIndicatorPart(button, {
      all: "initial",
      cursor: "pointer",
      padding: "3px 8px",
      "border-radius": "999px",
      border: "1px solid rgba(255, 255, 255, .45)",
      background: "transparent",
      color: "#ffffff",
      font: "600 12px/1.3 sans-serif"
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (action === "pause") writeAutoMapSession({ paused: !(autoMapSession && autoMapSession.paused) });
      else writeAutoMapSession({ active: false, paused: false, finishedAt: Date.now() });
    });
    return button;
  }

  // Indicador discreto no canto inferior esquerdo (o aviso de atalhos fica à direita).
  // Mesmo cuidado do aviso de atalhos: estilos por CSSOM com !important e conteúdo num
  // shadow root, para o CSS da página não interferir; texto sempre por textContent.
  function renderAutoMapIndicator(extraWarning = "") {
    if (disposed || !autoMapActiveHere()) {
      removeAutoMapIndicator();
      return;
    }
    let host = document.getElementById(AUTO_MAP_INDICATOR_ID);
    if (!host) {
      host = document.createElement("div");
      host.id = AUTO_MAP_INDICATOR_ID;
      host.dataset.fakedataControl = "true";
      host.setAttribute("role", "status");
      host.setAttribute("aria-live", "polite");
      styleIndicatorPart(host, {
        all: "initial",
        position: "fixed",
        left: "16px",
        bottom: "16px",
        "z-index": "2147483647",
        display: "flex",
        "align-items": "center",
        gap: "8px",
        "max-width": "calc(100vw - 32px)",
        padding: "6px 8px 6px 12px",
        "border-radius": "999px",
        background: "#1e293b",
        color: "#ffffff",
        "box-shadow": "0 4px 14px rgba(15, 23, 42, .35)",
        font: "12px/1.3 sans-serif"
      });
      const root = typeof host.attachShadow === "function" ? host.attachShadow({ mode: "open" }) : host;
      const dot = document.createElement("span");
      dot.dataset.autoMapDot = "true";
      styleIndicatorPart(dot, { width: "8px", height: "8px", "border-radius": "50%", background: "#3fb37f", flex: "none" });
      const text = document.createElement("span");
      text.dataset.autoMapText = "true";
      styleIndicatorPart(text, { "white-space": "nowrap", overflow: "hidden", "text-overflow": "ellipsis" });
      root.append(dot, text, createIndicatorButton("pause", "Pausar"), createIndicatorButton("finish", "Finalizar"));
      document.documentElement.appendChild(host);
    }
    const root = host.shadowRoot || host;
    const paused = Boolean(autoMapSession.paused);
    root.querySelector("[data-auto-map-text]").textContent = autoMapStatusText();
    root.querySelector("[data-auto-map-dot]").style.setProperty("background", paused ? "#9aa3ae" : "#3fb37f", "important");
    root.querySelector('[data-auto-map-action="pause"]').textContent = paused ? "Retomar" : "Pausar";
    const warning = extraWarning || (autoMapLastOutcome && autoMapLastOutcome.warning) || "";
    const route = autoMapModule.normalizeRoute(window.location.href);
    host.title = [`Mapeamento automático do FakeData${route ? ` em ${route.path}` : ""}`, warning].filter(Boolean).join("\n");
  }

  function removeAutoMapIndicator() {
    const host = document.getElementById(AUTO_MAP_INDICATOR_ID);
    if (host) host.remove();
  }

  function autoMapStatus() {
    const route = autoMapModule ? autoMapModule.normalizeRoute(window.location.href) : null;
    return {
      active: autoMapActiveHere(),
      paused: Boolean(autoMapSession && autoMapSession.paused),
      path: route ? route.path : "",
      outcome: autoMapLastOutcome
    };
  }

  function onAutoMapStorageChanged(changes, areaName) {
    if (disposed || areaName !== "local" || !changes || !changes[AUTO_MAP_SESSION_KEY]) return;
    applyAutoMapSession(changes[AUTO_MAP_SESSION_KEY].newValue);
  }

  function disposeAutoMap() {
    stopAutoMapObserver();
    removeAutoMapIndicator();
    try {
      chrome.storage?.onChanged?.removeListener?.(onAutoMapStorageChanged);
    } catch (_error) {
      // O runtime anterior pode já ter sido invalidado.
    }
  }

  installationProbe.appearanceReady = import(chrome.runtime.getURL("src/scripts/domain/appearance.js"))
    .then((module) => new Promise((done) => {
      if (disposed) {
        done();
        return;
      }
      appearanceModule = module;
      loadPageAppearance(done);
      if (chrome.storage?.onChanged && typeof chrome.storage.onChanged.addListener === "function") {
        chrome.storage.onChanged.addListener(onAppearanceChanged);
      }
      if (typeof window.matchMedia === "function") {
        module.SYSTEM_QUERIES.forEach((query) => {
          const list = window.matchMedia(query);
          if (list && typeof list.addEventListener === "function") {
            list.addEventListener("change", applyPageAppearance);
            systemMediaLists.push(list);
          }
        });
      }
    }))
    .catch(() => undefined);

  // Carregado à parte: se falhar, o resto do content script continua funcionando.
  installationProbe.autoMapReady = Promise.all([
    modulesReady,
    import(chrome.runtime.getURL("src/scripts/domain/auto-map.js"))
  ])
    .then(([, module]) => {
      if (disposed) return undefined;
      autoMapModule = module;
      if (chrome.storage?.onChanged && typeof chrome.storage.onChanged.addListener === "function") {
        chrome.storage.onChanged.addListener(onAutoMapStorageChanged);
      }
      return new Promise((resolveSession) => readAutoMapSession((session) => {
        applyAutoMapSession(session);
        resolveSession();
      }));
    })
    .catch(() => undefined);

  function updatePageControls(fields) {
    removePageControls();
    pageControlFields = Array.isArray(fields) ? fields : [];
    pageControlFields.filter((field) => field && field.key && field.selector).forEach((field) => {
      const element = find(field.selector);
      if (!element) return;
      const target = visualTarget(element) || element;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "fakedata-page-fill";
      button.dataset.fakedataControl = "true";
      button.title = `Preencher ${field.label || "campo"}`;
      button.setAttribute("aria-label", button.title);
      button.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 4h8v3H8zM6 7h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z"></path>
          <path d="M8 13h8M13 10l3 3-3 3"></path>
        </svg>`;
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        button.disabled = true;
        chrome.runtime.sendMessage({
          action: actions.PAGE_FIELD_FILL_REQUEST,
          key: field.key,
          selector: field.selector
        }, (response) => {
          button.disabled = false;
          if (chrome.runtime.lastError || !response || !response.filled) {
            button.title = "Não foi possível preencher este campo";
          } else {
            button.title = `Preencher ${field.label || "campo"}`;
          }
        });
      });
      document.documentElement.appendChild(button);
      const rect = target.getBoundingClientRect();
      button.style.left = `${Math.max(4, rect.right + window.scrollX + 6)}px`;
      button.style.top = `${Math.max(4, rect.top + window.scrollY + (rect.height - 28) / 2)}px`;
      pageControls.set(field.key, button);
    });
  }

  function setPageControlsVisibility(visible) {
    if (visible) {
      updatePageControls(pageControlFields);
    } else {
      removePageControls();
    }
  }

  // Auditoria de acessibilidade: carregada só quando a aba Acessibilidade pede uma análise.
  let accessibilityAudit = null;
  function loadAccessibilityAudit() {
    accessibilityAudit = accessibilityAudit || import(chrome.runtime.getURL("src/scripts/accessibility-page-audit.js"));
    return accessibilityAudit;
  }

  function handleMessage(message, sender, sendResponse) {
    if (!message || !message.action) return;
    if (message.action === actions.SCAN_FIELDS) {
      clearMarks();
      modulesReady.then(() => sendResponse({ fields: selectorEngine.scan() }));
      return true;
    }
    if (message.action === actions.FILL_FIELD) {
      fill(message.selector, message.value, message.optionPick).then((filled) => sendResponse({ filled }));
    }
    if (message.action === actions.UPDATE_PAGE_FIELD_CONTROLS) {
      if (message.visible === false) {
        setPageControlsVisibility(false);
      } else {
        updatePageControls(message.fields);
      }
      sendResponse({ updated: true, count: pageControls.size });
    }
    if (message.action === actions.SET_PAGE_FIELD_CONTROLS_VISIBILITY) {
      if (message.visible !== false) setPageControlsVisibility(true);
      else setPageControlsVisibility(false);
      sendResponse({ updated: true, count: pageControls.size });
    }
    if (message.action === actions.FILL_ALL) {
      const fields = message.fields || [];
      const delay = Math.min(2000, Math.max(0, Number(message.delay) || 0));
      const failed = [];
      const snapshot = [];
      const run = ++fillAllRun;
      const cancelledRun = () => run !== fillAllRun;
      lastFillSnapshot = null;
      fields.reduce((chain, item, index) => chain.then(async (results) => {
        if (cancelledRun()) return results;
        // O snapshot precisa refletir o estado anterior ao preenchimento para
        // permitir desfazer exatamente o que a extensão alterou.
        const anterior = snapshotField(item.selector);
        if (anterior) snapshot.push(anterior);
        if (index > 0 && delay > 0) await wait(delay);
        if (cancelledRun()) return results;
        try {
          const filled = await fill(item.selector, item.value, item.optionPick);
          if (cancelledRun()) {
            // "Limpar" chegou enquanto este campo era preenchido (ex.: select
            // esperando opções): apaga o que entrou depois da limpeza.
            if (filled) clear(item.selector);
            return results;
          }
          results.push(filled);
          if (filled && anterior && anterior.custom) anterior.picked = customPicks.get(fieldElement(item.selector));
          if (!filled) {
            failed.push({ selector: item.selector, error: "Campo não encontrado, desabilitado ou não preenchível." });
          }
        } catch (error) {
          failed.push({ selector: item.selector, error: String(error && error.message || error) });
          results.push(false);
        }
        return results;
      }), Promise.resolve([])).then((results) => {
        closeCustomMenus();
        if (cancelledRun()) {
          sendResponse({ filled: 0, total: fields.length, failed: [], cancelled: true });
          return;
        }
        // Estado depois do preenchimento: mostra se o componente deixa ver o que foi escolhido.
        snapshot.filter((item) => item.custom).forEach((item) => {
          const element = fieldElement(item.selector);
          item.after = element ? readCustomState(element) : null;
        });
        if (snapshot.length) lastFillSnapshot = snapshot;
        sendResponse({ filled: results.filter(Boolean).length, total: results.length, failed });
      });
    }
    if (message.action === actions.UNDO_FILL) {
      if (!lastFillSnapshot || !lastFillSnapshot.length) {
        sendResponse({ restored: 0, total: 0, failed: [], error: "Nenhum preenchimento para desfazer." });
        return;
      }
      const snapshot = lastFillSnapshot;
      lastFillSnapshot = null;
      const failed = [];
      snapshot.reduce((chain, item) => chain.then(async (results) => {
        try {
          const restored = await restoreField(item);
          results.push(restored);
          if (!restored) {
            failed.push({
              selector: item.selector,
              error: fieldElement(item.selector) ? "O valor anterior não pôde ser restaurado." : "Campo não encontrado ao desfazer."
            });
          }
        } catch (error) {
          failed.push({ selector: item.selector, error: String(error && error.message || error) });
          results.push(false);
        }
        return results;
      }), Promise.resolve([])).then((results) => {
        closeCustomMenus();
        sendResponse({ restored: results.filter(Boolean).length, total: snapshot.length, failed });
      });
    }
    if (message.action === actions.CLEAR_PAGE_FIELDS) {
      const selectors = Array.isArray(message.selectors) ? message.selectors : [];
      const failed = [];
      let cleared = 0;
      // Interrompe um "Preencher todos" em andamento: sem isso os campos
      // seguintes eram preenchidos depois da limpeza.
      fillAllRun += 1;
      selectors.forEach((selector) => {
        try {
          clear(selector);
          // Só desfaz marcações que a própria extensão criou: `unmark` em um
          // seletor não marcado removeria outlines aplicados pela página.
          if (markedFields.has(selector)) unmark(selector);
          cleared += 1;
        } catch (error) {
          failed.push({ selector, error: String(error && error.message || error) });
        }
      });
      sendResponse({ cleared, total: selectors.length, failed });
    }
    if (message.action === actions.HIGHLIGHT_FIELD) sendResponse({ highlighted: highlight(message.selector) });
    if (message.action === actions.MARK_FIELD) sendResponse({ marked: mark(message.selector) });
    if (message.action === actions.UNMARK_FIELD) sendResponse({ unmarked: unmark(message.selector) });
    if (message.action === actions.MARK_ALL_FIELDS) {
      const selectors = Array.isArray(message.selectors) ? message.selectors : [];
      const failed = selectors.filter((selector) => !mark(selector));
      sendResponse({
        marked: selectors.length - failed.length,
        total: selectors.length,
        selectors: selectors.filter((selector) => !failed.includes(selector)),
        failed
      });
    }
    if (message.action === actions.UNMARK_ALL_FIELDS) {
      const selectors = Array.isArray(message.selectors) ? message.selectors : [];
      const total = Math.max(selectors.length, markedFields.size);
      clearMarks();
      sendResponse({ unmarked: total, total });
    }
    if (message.action === actions.COUNT_SELECTOR_MATCHES) {
      try {
        sendResponse({ count: document.querySelectorAll(message.selector || "").length });
      } catch {
        sendResponse({ invalid: true, count: 0 });
      }
    }
    if (message.action === actions.MARK_SELECTOR_MATCHES) sendResponse(markSelectorMatches(message.selector || ""));
    if (message.action === actions.UNMARK_SELECTOR_MATCHES) sendResponse(unmarkSelectorMatches(message.selector || ""));
    if (message.action === actions.AUTO_MAP_SYNC) {
      installationProbe.autoMapReady.then(() => readAutoMapSession((session) => {
        if (autoMapModule) applyAutoMapSession(session);
        sendResponse(autoMapStatus());
      }));
      return true;
    }
    if (message.action === actions.ACCESSIBILITY_ANALYZE) {
      // O axe-core foi injetado neste mesmo mundo isolado pela extensão logo antes da mensagem.
      // Espera o selector-engine (modulesReady) de forma explícita, como os outros handlers.
      modulesReady
        .then(() => loadAccessibilityAudit())
        .then((audit) => audit.runPageAudit({ axe: window.axe, selectorEngine, readerPaths: message.readerPaths }))
        .then((result) => sendResponse({ result }))
        .catch((error) => sendResponse({ error: String(error && error.message || error) }));
      return true;
    }
    if (message.action === actions.CAPTURE_NEXT_CLICK) {
      modulesReady.then(() => selectorEngine.captureNextClick(sendResponse));
      return true;
    }
    return true;
  }

  chrome.runtime.onMessage.addListener(messageListener);

  modulesReady.then(() => {
    if (!disposed) disposeNavigationObserver = selectorEngine.installNavigationObserver();
  });
})();
