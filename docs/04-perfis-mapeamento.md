# Spec: Perfis de Mapeamento

## Visão Geral
Sistema de persistência e gerenciamento de mapeamentos de campos por URL base. Permite salvar, carregar, renomear e excluir perfis com valores fixos.

## Estrutura de Armazenamento

### chrome.storage.local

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

Cada campo salvo por **Salvar** guarda `key`, `selector`, `label`, `dataType`, `fixed`, `fixedValue`, `selectorRule`, `selectorStatus`, `selectorSuggestion` e `locatorName` e, quando o scan os informa, `tagName`, `inputType` e `inferredType` (metadados do elemento, nunca o valor digitado). Os três últimos servem ao **Exportar como** Page Object (API certa de cada elemento e valor gerado para campos em `auto`); perfis salvos antes não os têm, e a exportação deduz o elemento pelo fim do `locatorName` (`-select`, `-checkbox`, `-radio`, `-password`, `-file`…).

#### `fakedata-export-format`
```json
"playwright-ts"  // último formato usado em Exportar como / Copiar como (Editar seletores)
```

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
- Formato antigo: `fakedata-field-mappings[url] = fields[]`
- Formato novo: `fakedata-field-mappings[baseUrl].pages[]`
- Executa na inicialização (`migrateLegacyProfiles`)
- Gera `legacyId` para cada mapeamento antigo: `${url}::legacy`
- Preserva todos os dados, não perde mapeamentos
- Tira usuário e senha embutidos em `pageUrl` e `id` (detalhes em [07](07-armazenamento-persistencia.md#usuário-e-senha-na-url))

## Auditoria
`getMappingAudit()` gera relatório:
- Status: `estável` / `frágil — requer atenção manual`
- Sugestões para seletores frágeis
- Detecção de colisão de `locatorName`

## Campo Fixo vs Gerado
| Configuração | Comportamento |
|-------------|---------------|
| `fixed=false` | Gera novo valor a cada preenchimento |
| `fixed=true` | Usa `fixedValue` (persistido) |
| Após preenchimento | `value` é sempre atualizado; `fixedValue` só é gravado se `fixed=true` |
| `ownValue=true` | "Valor próprio": no Preencher todos o campo gera um valor só dele em vez de repetir o do mesmo tipo (persistido; ausente = `false`) |

O perfil guarda também `sameValueByType` ("Mesmo valor em campos do mesmo tipo"; ausente em
perfis antigos = `true`). Mudar a opção com um perfil selecionado grava na hora só esse campo
do perfil; Salvar grava a opção junto com os campos. Detalhes em `docs/03-preenchimento-formularios.md`.

## Fluxos Principais

### Salvar Mapeamento
1. Se perfil selecionado → atualiza (`existingId`)
2. Se novo → modal nome → `profileId()` → cria novo
3. Persiste em `chrome.storage.local`
4. Atualiza dropdown `savedMappingsSelect`

### Carregar Perfil
1. Usuário seleciona no dropdown
2. `loadSavedProfile(id)` → popula `pageFields`
3. `fixed` → Boolean, `fixedValue` default "", `ownValue` → Boolean; `sameValueByType` do perfil vai para o estado (ausente = ligado)
4. Re-render UI

### Renomear/Excluir
- **Renomear**: Modal com nome atual → atualiza storage
- **Excluir**: confirmação no modal da extensão (`ui/confirm-dialog.js`) → remove do array `pages`

## Arquivos Relacionados
- `src/scripts/app.js` - Orquestração dos perfis (seleção, renomeação, exclusão)
- `src/scripts/services/profiles-repository.js` - migrateLegacyProfiles, readProfiles, writeProfiles (storage)
- `src/scripts/messages.js` - ACTIONS (PAGE_FIELD_FILL_REQUEST)
- `src/scripts/content.js` - floating button click → PAGE_FIELD_FILL_REQUEST