# Spec: Comunicação e Mensageria

## Visão Geral
Protocolo de mensagens entre Popup/Side Panel (extension pages) e Content Scripts (páginas web). Baseado em `chrome.runtime.sendMessage` + `chrome.tabs.sendMessage` com fila de injeção, retry e guarda de re-injeção/dispose (A2).

## ACTIONS (Contrato Imutável — 20 actions)

```javascript
const ACTIONS = Object.freeze({
  // Content → Popup (Notificações)
  PAGE_CONTENT_CHANGED: "PAGE_CONTENT_CHANGED",      // { url, changeType: "route"|"dom" }

  // Popup → Content (Comandos)
  SCAN_FIELDS: "SCAN_FIELDS",                        // {} → { fields: Field[] }
  FILL_FIELD: "FILL_FIELD",                          // { selector, value, optionPick? } → { filled: boolean }
  FILL_ALL: "FILL_ALL",                              // { fields: [{selector, value, optionPick?}] } → { filled, total, failed[] }
  // optionPick: número em [0, 1) tirado do random() do domínio no popup (sem seed: a seed vale só em Gerar dados);
  // escolhe a opção de select sem correspondência com o valor. Ausente → primeira opção válida.
  HIGHLIGHT_FIELD: "HIGHLIGHT_FIELD",                // { selector } → { highlighted }
  MARK_FIELD: "MARK_FIELD",                          // { selector } → { marked }
  UNMARK_FIELD: "UNMARK_FIELD",                      // { selector } → { unmarked }
  MARK_ALL_FIELDS: "MARK_ALL_FIELDS",                // { selectors[] } → { marked, total, failed[] }
  UNMARK_ALL_FIELDS: "UNMARK_ALL_FIELDS",            // { selectors[] } → { unmarked, total }
  COUNT_SELECTOR_MATCHES: "COUNT_SELECTOR_MATCHES",  // { selector } → { count, invalid? }
  MARK_SELECTOR_MATCHES: "MARK_SELECTOR_MATCHES",    // { selector } → { count }
  UNMARK_SELECTOR_MATCHES: "UNMARK_SELECTOR_MATCHES",// { selector } → { count }
  CAPTURE_NEXT_CLICK: "CAPTURE_NEXT_CLICK",          // {} → { captured, field? }
  UPDATE_PAGE_FIELD_CONTROLS: "UPDATE_PAGE_FIELD_CONTROLS",  // { fields[], visible } → { updated, count }
  SET_PAGE_FIELD_CONTROLS_VISIBILITY: "SET_PAGE_FIELD_CONTROLS_VISIBILITY", // { visible } → { updated, count }
  CLEAR_PAGE_FIELDS: "CLEAR_PAGE_FIELDS",            // { selectors[] } → { cleared, total, failed[] }

  // Content → Popup (Request async from floating button)
  PAGE_FIELD_FILL_REQUEST: "PAGE_FIELD_FILL_REQUEST", // { key, selector } → { filled }

  // Content → visões da extensão (atalho pressionado com o foco na página testada)
  PAGE_SHORTCUT_PRESSED: "PAGE_SHORTCUT_PRESSED",  // { shortcutAction } → { received, executed }

  // Popup → Content (mapeamento automático; também injeta o content script na aba, se faltar)
  AUTO_MAP_SYNC: "AUTO_MAP_SYNC"                    // {} → { active, paused, path, outcome }
});
```

## Fluxos de Comunicação

### Popup → Content (Request/Response) — Com Fila de Injeção (A2)
```javascript
// sendMessageToTab com fila pendingInjections + injectContentScript
sendMessageToTab(tabId, { action: ACTIONS.SCAN_FIELDS }, callback, allowInjection=true)

// 1. chrome.tabs.sendMessage(tabId, message)
// 2. Se erro "Could not establish connection" + allowInjection:
//    injectContentScript(tabId, (injectionError) => {
//      if (injectionError) callback(null, injectionError);
//      else sendMessageToTab(tabId, message, callback, false); // retry sem injeção
//    })

// injectContentScript serializa por tabId:
// - pendingInjections Map<tabId, callback[]> coalesce chamadas concorrentes
// - Uma única executeScript por aba; waiters notificados juntos ao terminar
// - Entry removida ANTES de notificar (evita órfãos se waiter lançar)
```

### Content → Popup (Async Request - Floating Button)
```javascript
// content.js - botão flutuante clicado
chrome.runtime.sendMessage({
  action: ACTIONS.PAGE_FIELD_FILL_REQUEST,
  key: field.key,
  selector: field.selector
}, (response) => { /* update button title */ });
// Popup responde via sendResponse({ filled: boolean })
```

### Content → Popup (Notification - Fire & Forget)
```javascript
// content.js - SPA navigation / DOM change
chrome.runtime.sendMessage({
  action: ACTIONS.PAGE_CONTENT_CHANGED,
  url: window.location.href,
  changeType: "route" | "dom"
});
// Popup listener em app.js: chrome.runtime.onMessage.addListener(...)
```

## Payload Types

### SCAN_FIELDS Response
```typescript
interface Field {
  key: string;                    // "${selector}::${index}"
  selector: string;               // CSS selector único
  label: string;                  // Label legível (max 120)
  inferredType: MappingType;      // 33 tipos
  tagName: "input"|"select"|"textarea"|"multi-select";
  inputType: string;              // "text"|"email"|"number"|"date"|"month"|"checkbox"|"radio"|""
  value: string;
  required: boolean;
  disabled: boolean;
  selectorRule: string;           // "id"|"data-cy"|"fallback proibido"|etc
  selectorStatus: "stable"|"fragile";
  selectorSuggestion: string;     // se fragile
  locatorName: string;            // "rota-contexto-tipo"
}
```

### PAGE_FIELD_FILL_REQUEST
```typescript
// Content → Popup
{ key: string, selector: string }
// Popup responde: { filled: boolean }
```

### PAGE_SHORTCUT_PRESSED
```typescript
// Content → visões abertas da extensão (chrome.runtime.sendMessage)
{ shortcutAction: "scan" | "fill" | "floating" | "save" | "mark" | "clear" }
// A visão que monitora a aba de origem (sender.tab.id === selectedTabId) responde:
{ received: true, executed: boolean } // executed: false = controle oculto/desabilitado
// Visões que monitoram outra aba não respondem (outra visão pode atender).
// Sem resposta (popup fechado, nenhuma visão monitorando a aba), o content script mostra
// por 3,5 s o aviso "Abra o FakeData no painel lateral para usar os atalhos."
```
Detalhes e motivos no ADR 011 (`docs/11-registro-decisoes.md`).

### CLEAR_PAGE_FIELDS
```typescript
// Popup → Content
{ selectors: string[] }
// Content responde:
{ cleared: number, total: number, failed: Array<{ selector: string, error: string }> }
// Limpa input/textarea/select/custom select/checkbox/radio/contenteditable
// e dispara os eventos nativos correspondentes. Falhas são isoladas por seletor.
```

### AUTO_MAP_SYNC
```typescript
// Popup → Content, ao iniciar o mapeamento automático (sendToPage injeta o content script se preciso)
{}
// Content relê a sessão (chrome.storage.local "fakedata-auto-map"), aplica e responde:
{ active: boolean, paused: boolean, path: string /* caminho normalizado */, outcome: object | null /* última captura */ }
```
Pausar, retomar e finalizar não usam mensagem: a visão e o indicador da página gravam a sessão em `chrome.storage.local` e todos os contextos reagem por `chrome.storage.onChanged`. A captura grava direto em `fakedata-field-mappings` pelo content script (a visão pode estar fechada). Detalhes no ADR 016.

### ACCESSIBILITY_ANALYZE

Extensão → content script, depois de injetar o axe-core no mundo isolado (`chrome.scripting.executeScript` só com `src/vendor/axe-core/axe.min.js`; a tradução do axe não é aplicada, ver ADR 019). Mensagem: `{ action, readerPaths }`, os caminhos (índices de filhos-elemento a partir do `<html>`) dos elementos da árvore de acessibilidade que precisam de seletor. Resposta: `{ result: { page, axeVersion, durationMs, rules, results, selectorsByPath, namesByPath, ownControlPaths, tabOrder, secrets, cleaningComplete, axeFailed } }` (cada elemento traz as checagens do axe que falharam, `checks.any`/`checks.all` com id e variante, para a extensão montar o "como corrigir" em português) ou `{ error }` (ex.: axe não carregado). `selectorsByPath` e `namesByPath` cobrem os caminhos pedidos e os da ordem do Tab; `namesByPath` só tem os nomes refeitos sem o conteúdo de campos. **`secrets`** é a lista das formas em que os valores atuais dos campos da página podem aparecer: é a única mensagem da extensão que carrega valores de campos, existe só para `buildReport` limpar o relatório inteiro (`domain/a11y-field-values.js`) e é descartada logo depois; nunca vai para o relatório, o storage nem para log (ADR 019). `cleaningComplete: false` diz que a página passou do teto de campos ou de tamanho, ou que algum texto estourou o limite de trabalho do casador, e a limpeza ficou incompleta; `axeFailed: true`, que o axe-core quebrou na página e só as checagens do FakeData rodaram (as duas viram aviso na tela e nos arquivos). O handler carrega `accessibility-page-audit.js` sob demanda e devolve `true` (resposta assíncrona).

A árvore em si não passa pelo content script: a extensão lê com `chrome.debugger` (`Accessibility.getFullAXTree` e `DOM.getDocument`, protocolo 1.3) em `services/accessibility-analyzer.js`, desconecta e junta tudo em `domain/a11y-analysis.js` (ADR 019).

### PAGE_CONTENT_CHANGED
```typescript
{ url: string, changeType: "route" | "dom" }
// "route": pushState/replaceState/popstate/hashchange
// "dom": MutationObserver detected relevant changes
```

### Aba Performance (sem action nova)

A medição não usa `sendMessage` (ADR 022). `services/performance-measurer.js` usa `chrome.scripting`:

1. Registra `performance-collector.js` (`document_start`, mundo isolado, só a página principal, `persistAcrossSessions: false`) na origem medida, recarrega com `bypassCache` e tira o registro no fim.
2. Lê com `executeScript`, que importa `performance-page-audit.js` e devolve o resultado já reduzido (sem texto, HTML nem valor de campo).
3. Para o INP ao vivo, o painel abre uma porta com `chrome.tabs.connect` e o nome `PERFORMANCE_INP_PORT` (`messages.js`); a página manda só `{ inp: { value, interactions } }`. Os outros observadores já pararam. Desconectar (painel fechado, saída do resultado, medição nova, navegação) encerra a coleta.

Localizar reaproveita `HIGHLIGHT_FIELD`.

## Tab Management

### getSelectedTab()
- Filtra tabs `http(s)://`
- Prioriza a guia selecionada por `selectedTabId`; se não estiver disponível, usa a ativa ou a primeira guia HTTP(S)
- Retorna `{ id, url, active }`

### refreshMonitoredTabOptions()
- Lista cada guia HTTP(S) individualmente, sem agrupar por URL base
- Atualiza dropdown `#monitored-tab-select` com a URL completa
- Mantém a guia selecionada enquanto ela existir; caso contrário, seleciona a guia ativa ou a primeira disponível
- Atualiza a lista ao navegar ou fechar uma guia

### Tab Activation Listener
```javascript
chrome.tabs.onActivated.addListener(() => {
  activeTab = null;
  activePageUrl = "";
  activeBaseUrl = "";
  refreshMonitoredTabOptions(() => scanPageFields());
});
```

## Injection Strategy (A2 — Fila + Retry + Coalescência)
- `web_accessible_resources` em manifest para `selector-engine.js`, `messages.js` e `domain/keyboard-shortcuts.js` (este último carregado à parte, em `installationProbe.shortcutsReady`, para que uma falha nele não derrube o mapeamento)
- Content script usa dynamic import: `Promise.all([import(...), import(...)])`
- `modulesReady` Promise garante imports antes de handlers
- Listener registrado imediatamente, handlers aguardam `modulesReady`
- **Fila por aba**: `pendingInjections = new Map()` em `src/scripts/services/tabs-service.js`
  - `injectContentScript(tabId, callback)` adiciona callback à fila da aba
  - Se já há injeção em andamento, callback entra na fila (coalescência)
  - `chrome.scripting.executeScript` chamado uma única vez
  - `notifyWaiters` remove entry do Map **antes** de notificar (evita órfãos)
  - Try/catch síncrono em `executeScript` para capturar erro de contexto invalidado

## Guarda de Re-injeção / Dispose (A2 — content.js)
```javascript
// No topo do content.js (IIFE):
const previousInstall = window.__fakedataContentInstalled;
if (previousInstall) {
  if (typeof previousInstall !== "function") return; // guarda antiga (booleana)
  try {
    if (previousInstall()) return; // probe de vivacidade: !disposed && chrome.runtime?.id
  } catch (_error) {
    // Contexto invalidado: segue para reinstalação
  }
  try {
    previousInstall.dispose?.(); // cleanup autoritativo
  } catch (_error) { /* ignora */ }
}

let disposed = false;
let disposeNavigationObserver = () => {};

// ... modulesReady, setup ...

// Probe de vivacidade exposto globalmente:
const installationProbe = () => !disposed && Boolean(chrome.runtime && chrome.runtime.id);
installationProbe.dispose = () => {
  if (disposed) return;
  disposed = true;
  disposeNavigationObserver(); // cleanup observer nav (retornado por installNavigationObserver)
  clearMarks();
  removePageControls();
  controlStyle.remove();
  try {
    chrome.runtime?.onMessage?.removeListener?.(messageListener);
  } catch (_error) { /* runtime anterior pode estar invalidado */ }
};
window.__fakedataContentInstalled = installationProbe;
```

- **Probe**: `installationProbe()` retorna `true` se instalação viva (não disposed + runtime.id existe)
- **Dispose**: Remove listener, limpa marcações (`clearMarks`), remove controles flutuantes, remove estilo injetado, chama cleanup do observer de navegação
- **Re-instalação autoritativa**: Se probe falha (retorna falsy ou lança), nova execução prossegue e sobrescreve `window.__fakedataContentInstalled`

## Side Panel API
```javascript
// Abrir
chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT })

// Fechar (ao abrir aba dedicada)
chrome.sidePanel.close({ windowId })
```

## Mapeamento de endpoints (fora do enum ACTIONS)
O mapeamento de endpoints não usa `chrome.runtime`/`tabs.sendMessage` nem novas ACTIONS (ADR 015):
- **Mundo MAIN → content script**: `endpoint-recorder.js` (envolve `fetch`/`XMLHttpRequest`) faz `window.postMessage({ source: "fakedata-endpoint-recorder", request }, location.origin)`. `endpoint-collector.js` aceita só `event.source === window` e esse `source`, e trata o `request` como entrada não confiável (`sanitizeCapturedRequest`). Sem nonce: o mundo MAIN não guarda segredo que a página não leia
- **Estrutura da resposta** (`request.responseShape`, ADR 021): o gravador lê o JSON e manda só nomes e tipos dos campos; o valor não sai do mundo da página. Nome que é um dado (CPF, e-mail, UUID, id, chave de mapa) também não sai. `sanitizeShape` valida de novo no coletor. As mesmas regras valem para `tokenPaths`. A leitura só acontece para `application/json` e `+json`, para em 1 MB ou 10 s e é solta quando a página cancela a resposta
- **Content script → visão aberta**: o coletor grava em `chrome.storage.session` (uma chave por requisição) e a visão escuta `chrome.storage.onChanged` (área `session`). Funciona com a extensão fechada; ao reabrir, a subaba lê o estado
- Injeção: `chrome.scripting.registerContentScripts` (mundo `MAIN` + isolado, `document_start`, padrão da origem, `persistAcrossSessions: false`) e `executeScript` na página já aberta; ao finalizar, `unregisterContentScripts`
- Erros do contexto (extensão recarregada, storage sem acesso) são engolidos pelo coletor sem afetar a página; o gravador nunca impede a requisição original

## Error Handling
- Sempre `return true` em `onMessage` listeners (async response)
- Valida `sender.tab.id` antes de responder
- `chrome.runtime.lastError` verificado após **toda** operação
- "Extension context invalidated" → flag silenciosa (`runtimeContextInvalidated` em `selector-engine.js`), não throw
- Timeouts: captureNextClick 30s, page change debounce 250ms

## Arquivos Relacionados
- `src/scripts/messages.js` - ACTIONS enum (Object.freeze, 17 actions)
- `src/scripts/app.js` - sendToPage, getSelectedTab, listeners
- `src/scripts/services/tabs-service.js` - sendMessageToTab, findSelectedTab, injectContentScript, pendingInjections
- `src/scripts/content.js` - handleMessage, chrome.runtime.onMessage, installationProbe, dispose, disposeNavigationObserver
- `src/scripts/selector-engine.js` - installNavigationObserver (retorna cleanup function)
- `src/scripts/endpoint-recorder.js`, `src/scripts/endpoint-collector.js`, `src/scripts/services/endpoint-mapping-service.js` - mapeamento de endpoints