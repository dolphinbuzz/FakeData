export const ACTIONS = Object.freeze({
  PAGE_CONTENT_CHANGED: "PAGE_CONTENT_CHANGED",
  SCAN_FIELDS: "SCAN_FIELDS",
  FILL_FIELD: "FILL_FIELD",
  FILL_ALL: "FILL_ALL",
  HIGHLIGHT_FIELD: "HIGHLIGHT_FIELD",
  MARK_FIELD: "MARK_FIELD",
  UNMARK_FIELD: "UNMARK_FIELD",
  MARK_ALL_FIELDS: "MARK_ALL_FIELDS",
  UNMARK_ALL_FIELDS: "UNMARK_ALL_FIELDS",
  COUNT_SELECTOR_MATCHES: "COUNT_SELECTOR_MATCHES",
  MARK_SELECTOR_MATCHES: "MARK_SELECTOR_MATCHES",
  UNMARK_SELECTOR_MATCHES: "UNMARK_SELECTOR_MATCHES",
  CAPTURE_NEXT_CLICK: "CAPTURE_NEXT_CLICK",
  UPDATE_PAGE_FIELD_CONTROLS: "UPDATE_PAGE_FIELD_CONTROLS",
  SET_PAGE_FIELD_CONTROLS_VISIBILITY: "SET_PAGE_FIELD_CONTROLS_VISIBILITY",
  CLEAR_PAGE_FIELDS: "CLEAR_PAGE_FIELDS",
  UNDO_FILL: "UNDO_FILL",
  PAGE_FIELD_FILL_REQUEST: "PAGE_FIELD_FILL_REQUEST",
  // Content script → extensão: atalho do FakeData pressionado com o foco na página testada.
  PAGE_SHORTCUT_PRESSED: "PAGE_SHORTCUT_PRESSED",
  // Extensão → content script: relê a sessão do mapeamento automático e devolve o estado na página.
  AUTO_MAP_SYNC: "AUTO_MAP_SYNC",
  // Extensão → content script: roda a análise de acessibilidade (axe-core já injetado no mundo
  // isolado + checagens próprias) e devolve resultados, seletores dos caminhos pedidos e ordem do Tab.
  ACCESSIBILITY_ANALYZE: "ACCESSIBILITY_ANALYZE"
});

// Porta (chrome.tabs.connect) entre o painel e a página medida, só para acompanhar o INP
// enquanto o resultado está na tela. Desconectar encerra a coleta na página (ADR 022).
export const PERFORMANCE_INP_PORT = "fakedata-performance-inp";
