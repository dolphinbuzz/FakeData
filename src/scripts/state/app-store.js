// Estado mutável compartilhado do popup.
//
// A Fase 2 da refatoração extraiu este estado do `app.js` para que o painel de
// campos e o restante da UI possam lê-lo sem depender de variáveis no escopo do
// módulo. O objeto é intencionalmente simples: a UI continua sendo a dona das
// transições, mas o estado deixa de ficar disperso em 16 `let` no topo do arquivo.

function createInitialState() {
  return {
    selectedType: "person",
    currentResult: null,
    activeTab: null,
    activePageUrl: "",
    activeBaseUrl: "",
    selectedTabId: null,
    savedProfiles: [],
    selectedProfileId: "",
    mappingModalResolver: null,
    mappingModalConfirmHandler: null,
    pageFields: [],
    markedSelectors: new Set(),
    // Campos preenchidos por aba e página ("tabId|url" -> Map seletor -> valor). Sobrevive às
    // releituras automáticas dos campos; some quando a página recarrega ou a aba fecha.
    filledFields: new Map(),
    vehicleCatalog: [],
    floatingControlsVisible: true,
    // "Mesmo valor em campos do mesmo tipo" no Preencher todos; vem do perfil selecionado.
    sameValueByType: true,
    selectorPlaygroundMarked: false,
    selectorPlaygroundMarkedSelector: ""
  };
}

export const state = createInitialState();

export function resetState() {
  Object.assign(state, createInitialState());
  return state;
}
