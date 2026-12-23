# Spec: Armazenamento e Persistência

## Visão Geral
Estratégia de armazenamento local-only (sem backend). Usa `chrome.storage.local` para dados estruturados e `localStorage` para preferências de UI.

## Chrome Storage (chrome.storage.local)

### Chaves Principais

#### `fakedata-field-mappings`
Estrutura hierárquica por Base URL:
```json
{
  "https://exemplo.com.br": {
    "pages": [
      {
        "id": "https://exemplo.com.br/page::123456::abc",
        "name": "Login",
        "pageUrl": "https://exemplo.com.br/page",
        "fields": [...],
        "audit": [...]
      }
    ]
  }
}
```

Perfis do mapeamento automático têm também `autoMap: { route, path, state, createdAt, updatedAt }`, id `auto::<route>::<estado>` e campos com `kind` (`"field"` ou `"button"`); botões têm `dataType: "button"`. O campo é opcional: perfis antigos não mudam (ADR 016).

#### `fakedata-auto-map`
```json
{ "active": true, "paused": false, "origin": "https://exemplo.com.br", "startedAt": 1797882488441, "finishedAt": 1797882999000 }
```
Sessão do mapeamento automático, lida pelo content script de cada página da origem e pela visão aberta (ambos acompanham `storage.onChanged`). Fica em `local`, e não em `session`, porque content scripts não leem `chrome.storage.session` sem mudar o nível de acesso. Ao finalizar, `active` vai a `false` (a chave fica).

#### `fakedata-vehicle-catalog`
```json
[
  { "marca": "Toyota", "modelos": ["Corolla", "Yaris"] },
  { "marca": "Ford", "modelos": ["Ka", "Ranger"] }
]
```

#### `fakedata-floating-controls`
```json
true  // boolean: mostra/oculta botões flutuantes
```

#### `fakedata-shortcuts`
```json
{ "scan": "Alt+Shift+S", "fill": "Alt+Shift+P", "floating": "Alt+Shift+F",
  "save": "Alt+Shift+L", "mark": "Alt+Shift+H", "clear": "Alt+Shift+C", "version": 2 }
```
Atalhos escolhidos no modal Atalhos de teclado. Ausente ou inválido: valem os padrões
(`mergeWithDefaults` em `domain/keyboard-shortcuts.js`); um valor inválido cai no padrão da
ação e atalhos repetidos fazem tudo voltar aos padrões. Dados sem `version` (gravados até a
1.0.1) com `mark: "Alt+Shift+M"`, o padrão antigo, passam a `Alt+Shift+H`.

### Operações CRUD

#### readProfiles(baseUrl, callback)
```javascript
chrome.storage.local.get({ "fakedata-field-mappings": {} }, (result) => {
  callback(result["fakedata-field-mappings"][baseUrl]?.pages || []);
});
```

#### writeProfiles(baseUrl, profiles, callback)
```javascript
chrome.storage.local.get({ "fakedata-field-mappings": {} }, (result) => {
  const stored = result["fakedata-field-mappings"] || {};
  stored[baseUrl] = { pages: profiles };
  chrome.storage.local.set({ "fakedata-field-mappings": stored }, callback);
});
```

#### Vehicle Catalog
```javascript
// Load
chrome.storage.local.get({ "fakedata-vehicle-catalog": [] }, (r) => {
  vehicleCatalog = normalizeVehicleCatalog(r["fakedata-vehicle-catalog"]);
});

// Save
chrome.storage.local.set({ "fakedata-vehicle-catalog": vehicleCatalog });
```

#### Floating Controls
```javascript
// Load
chrome.storage.local.get({ "fakedata-floating-controls": true }, (r) => {
  floatingControlsVisible = r["fakedata-floating-controls"];
});

// Save (on toggle)
chrome.storage.local.set({ "fakedata-floating-controls": visible });
```

## Chrome Storage (chrome.storage.session) — mapeamento de endpoints
Só em memória: o navegador apaga ao fechar. Nada do mapeamento vai para `chrome.storage.local` (ADR 015).
- `fakedata-endpoint-mapping`: `{ active, tabId, origin, startedAt, tabClosed? }`
- `fakedata-endpoint-request:<id>`: uma requisição já validada e mascarada (`method`, `url`, `headers`, `body`/`formData`, `bodyMode`, `bodyTruncated`, `status`, `durationMs`, `tokenPaths`, `sensitive` com nome/variável — nunca o valor —, `capturedAt`, `responseContentType` e `responseShape`: nomes e tipos dos campos da resposta, nunca os valores, até 8 KB)
- `fakedata-endpoint-count`: requisições gravadas na sessão (teto de 500)
- `fakedata-endpoint-shape-size`: soma em bytes das estruturas gravadas (teto de 1 MB; acima disso a requisição entra sem estrutura). No pior caso (500 corpos de 16 KB em ASCII mais 1 MB) fica abaixo dos 10 MB da área
- `fakedata-endpoint-edit:<group.key>`: `{ request?, name, description, editedAt }`, o cURL editado, o nome e a descrição do endpoint
- Acesso `TRUSTED_AND_UNTRUSTED_CONTEXTS` só enquanto o mapeamento está ativo (o content script coletor grava); volta a `TRUSTED_CONTEXTS` ao finalizar
- Exportar ou Descartar remove todas essas chaves e desregistra os scripts de captura

## LocalStorage (Preferências UI)

| Chave | Tipo | Default | Descrição |
|-------|------|---------|-----------|
| `fakedata-appearance` | objeto (JSON) | ausente | Cópia da aparência só para a primeira pintura (`theme-boot.js`); a fonte é `chrome.storage.local.appearance` = `{ theme, custom, textSize, spacing, motion }` (padrão: `theme: "system"`, ADR 014) |
| `fakedata-theme` | `"light"\|"dark"` | ausente | Escolha do antigo botão sol/lua; migrada para `appearance.theme` e apagada |
| `fakedata-uf` | string | `"ALL"` | UF selecionada |
| `fakedata-floating-controls` | `"true"\|"false"` | `"true"` | Sync com storage |

## Geração de IDs

### Profile ID
```javascript
profileId() = "${pageUrl}::${Date.now()}::${Math.random().toString(36).slice(2)}"
```
Ex: `https://exemplo.com/page::1700000000000::abc123`

### Field Key
- Scanned: `${selector}::${index}`
- Manual: `${selector}::manual-${Date.now()}`
- Legacy: `${pageUrl}::legacy`

### Locator Name (selector-engine)
```javascript
"${route}-${context}-${type}"
// route: pathname.lastSegment sanitized
// context: label/name/tagName sanitized
// type: inputType/tagName lowercased
```

## Aba Acessibilidade (ADR 019)

- `fakedata-a11y-level`: nível WCAG escolhido (ex.: `wcag21aa`).
- `fakedata-a11y-notice-seen`: `true` depois do aviso da faixa do depurador.
- `fakedata-a11y-reports`: índice dos relatórios salvos (id, datas, título, URL normalizada, nível, contagens).
- `fakedata-a11y-report-<id>`: o relatório (problemas com seletores e trechos de HTML até 400 caracteres, até 100 elementos por problema, ordem de leitura e do Tab até 1000 linhas), já limpo dos valores dos campos (`domain/a11y-field-values.js`; a lista de valores nunca é gravada). Limite de 20 relatórios, 512 KB por relatório e 4 MB somados (o índice guarda o tamanho de cada um) (`domain/a11y-report-store.js`); acesso com callbacks e `chrome.runtime.lastError` em `services/a11y-reports-repository.js`.
- `storage.session` `fakedata-open-tab`: pedido do popup para o painel lateral abrir na aba Acessibilidade; apagado ao ser lido.

## Aba Performance (ADR 022)

- `fakedata-perf-reports`: índice das medições salvas (id, datas, endereço reduzido, LCP, quantas medições, modo, se teve simulação, tamanho).
- `fakedata-perf-report-<id>`: a medição (números, até 30 arquivos com endereço reduzido, o que mais pesa, linha do tempo), sem título, texto, HTML nem valor de campo. Limite de 20 medições, 64 KB cada e 1 MB somado; com os 4 MB da Acessibilidade, sobram pelo menos 5 MB dos 10 MB do `storage.local`.
- `storage.session` `fakedata-open-tab` = `performance`: mesmo pedido do popup usado pela Acessibilidade.
- Ao listar, medições fora do índice (duas janelas salvando ao mesmo tempo) voltam para ele, com o id da chave; a que não dá para ler aparece como danificada, só para apagar; e itens sem medição saem (`repairIndex`).
- `storage.session` `fakedata-perf-simulation`: aba com simulação de rede ou processador ligada; existe só durante a simulação.
- Endereços: `reduceUrl` (`domain/perf-privacy.js`), mais restrito que `normalizePageUrl`.

## Normalização de URLs

### getBaseUrl(url)
```javascript
// app.exemplo.com.br + api.exemplo.com.br → https://exemplo.com.br
// Colapsa para os 2 últimos labels; sufixos de 2 níveis conhecidos
// (com.br, org.br, co.uk, com.au, co.jp, ...) preservam 3 labels
// IPs, localhost e TLDs reservados (test, example, invalid) não são colapsados
// Porta incluída se não padrão
```

### normalizePageUrl(url)
```javascript
// Remove query + hash
// https://exemplo.com/page?foo=1#section → https://exemplo.com/page
```

## Migração Legada (v1 → v2)
```javascript
// Detecta formato antigo: fakedata-field-mappings[url] = fields[]
// Converte para: fakedata-field-mappings[baseUrl].pages[]
// Gera legacyId: "${url}::legacy" (com sufixo -2, -3… se já houver outro com campos diferentes)
// Preserva todos os dados, não perde mapeamentos
```

### Usuário e senha na URL
Mapeamentos antigos podem ter `pageUrl` e `id` com `https://usuario:senha@site`. A mesma função
(`migrateLegacyProfiles`) tira essas credenciais dos dois campos (`domain/profile-credentials.js`):
- roda ao abrir a extensão, é idempotente e só grava quando há o que mudar; não há marca de versão no storage
- mapeamentos que ficam com a mesma URL continuam todos; um id repetido ganha sufixo `-2`, `-3`…
- com falha de leitura ou gravação (`runtime.lastError`), a extensão abre, os dados não mudam e a próxima abertura tenta de novo
- Importar e Exportar mapeamentos, o ZIP de seletores, os Page Objects e o Copiar como limpam por conta própria, sem depender da migração
- a chave do grupo (`getBaseUrl`) e os endpoints capturados nunca tiveram credenciais: usam só protocolo, host e porta

## Padrões de Código

### Callbacks (não Promises)
```javascript
chrome.storage.local.get({ key: default }, (result) => { ... });
chrome.storage.local.set({ key: value }, () => { ... });
// Sempre verifica chrome.runtime.lastError
```

### Clonagem de campos
```javascript
// Ao carregar/atualizar um campo, crie um novo objeto em vez de mutar o original
{ ...field, fixed: Boolean(field.fixed), fixedValue: field.fixedValue || "", ownValue: Boolean(field.ownValue) }
```

## Segurança
- Zero dados enviados para servidores (a única chamada externa é a BrasilAPI; o mapeamento de endpoints é local)
- Tudo local no navegador
- Permissões mínimas: `storage`, `activeTab`, `scripting`, `sidePanel`
- CSP: `script-src 'self'; object-src 'self'`

## Arquivos Relacionados
- `src/scripts/app.js` - Orquestração do uso do storage (preferências, seleção de base)
- `src/scripts/services/profiles-repository.js` - migrateLegacyProfiles, readProfiles, writeProfiles (chave `fakedata-field-mappings`)
- `manifest.json` - Permissões storage
- `src/scripts/content.js` - Floating controls sync
- `src/scripts/data/vehicle-catalog.js` - normalizeVehicleCatalog, CRUD puro