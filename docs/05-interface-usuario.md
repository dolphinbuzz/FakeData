# Spec: Interface do Usuário

## Visão Geral
Interface multi-modo (Popup, Side Panel, Dedicated Tab) com abas, sub-abas, modais, temas e acessibilidade.

## Modos de Abertura

| Modo | Trigger | Comportamento |
|------|---------|---------------|
| **Popup** | Ícone extensão | Compacto, apenas aba "Mapear", elementos generator ocultos |
| **Side Panel** | Botão ↗ Lateral | Persistente, navegação entre abas mantida |
| **Dedicated Tab** | Botão maximizar | Interface completa (Generator + Mapping) |

### Detecção de Modo
```javascript
chrome.windows.getCurrent((win) => {
  isPopup = win.type === "popup";
});
```
- Popup: `applyPopupMode(true)` → oculta Generator, Playground, Selector Edition, botões extras
- Side Panel/Tab: Interface completa

## Estrutura de Abas

### Abas Principais
| Aba | ID | Conteúdo |
|-----|-----|----------|
| **Gerar Dados** | `generator-tab` | Pessoa/Veículo/Empresa, opções, resultado |
| **Mapear Campos** | `mapping-tab` | Automático + Playground + Selector Edition |

### Sub-abas (Mapping)
| Sub-aba | ID | Conteúdo |
|---------|-----|----------|
| **Automático** | `automatic-mapping-tab` | Scan, lista campos, ações |
| **Playground** | `playground-mapping-tab` | CSS selector testing |
| **Selector Edition** | `selector-edition-mapping-tab` | Edita seletor e tipo dos mapeamentos salvos |

## Gerar Dados (Aba Generator)

### Tipos
- **Pessoa**: `data-type="person"` - Opções: CPF formatado, UF
- **Veículo**: `data-type="vehicle"` - Opções: UF, botão catálogo
- **Empresa**: `data-type="company"` - Opções: CNPJ formatado, alfanumérico

### Resultado
- Título dinâmico ("Pessoa gerada", "Veículo gerado", "Empresa gerada")
- Campos: Label + Valor + Botão copiar (📋)
- Botão "Copiar JSON" → clipboard com objeto completo

### Catálogo de Veículos (Modal)
- Trigger: Botão "Cadastrar Marca x Modelo" (só em Veículo)
- CRUD: Adicionar marca+modelo, Editar nome, Excluir marca/modelo
- Persistência: `chrome.storage.local` (`fakedata-vehicle-catalog`)
- Validação: Marca/modelo obrigatórios, case-insensitive dedup

## Mapear Campos (Aba Mapping)

### Automático
- **URL monitorada**: Dropdown com uma opção por guia HTTP(S), mostrando a URL completa e selecionando pela identidade da guia (`tabId`)
- **Escanear**: `SCAN_FIELDS` → lista campos com tipo inferido, mesclando com o mapeamento salvo (não remapeia; o remapeamento tem botão próprio)
- **Linha de campo**: Label (editável), seletor pesquisável com 34 opções em ordem alfabética (33 tipos + auto), Seletor (editável), Fixed checkbox + value, Ações
- Ao abrir o seletor de tipo, a busca aparece dentro da lista e filtra por rótulo ou chave, ignorando caixa e acentos; o tipo atual muda somente após escolher uma opção
- Todos os campos da aba Gerar dados têm um tipo correspondente no mapeamento, incluindo Cor, Inscrição Estadual, Data de abertura e Segmento
- **Ações por linha**: Marcar/Desmarcar, Localizar (🔍), Capturar (🎯), Preencher (📥)
- **Ações em lote**: Marcar todos, Preencher todos, Salvar seletores, Limpar todos (limpa também os campos da página)
- **Botões flutuantes**: Toggle persiste em `localStorage` + `chrome.storage`

### Playground
- Input seletor CSS → contagem matches em tempo real
- 🎯 Capturar próximo clique
- Marcar/Desmarcar encontrados
- Validação seletor inválido (borda vermelha)
- Copiar JSON: `{locatorName: selector}`

### Selector Edition
- Lista todos os mapeamentos salvos de todos os sites (`readAllProfiles`), agrupados por base URL; relê o storage sempre que a subaba é aberta
- Clique num mapeamento → um por vez aberto, com seletor CSS (input) e tipo (select com `MAPPING_TYPES`) lado a lado; em telas estreitas o tipo desce
- **Salvar alterações**: valida sintaxe (`isValidCssSelector`), grava com `writeProfiles`, recalcula a auditoria; seletor alterado vira `selectorRule: "manual"` e perde a `selectorSuggestion`
- Sincroniza o dropdown de perfis e recarrega o mapeamento aberto na subaba Automático, se for o mesmo
- Ações no topo do mapeamento aberto (ocultas com ele fechado); nome do mapeamento editável
- **Salvar alterações**: desativado até mudar nome, seletor ou tipo
- **Descartar**: exclui o mapeamento (com `window.confirm`), sincronizando o select de perfis
- **Copiar JSON**: mesma ação do botão da subaba Automático (`copyMappingJson` em `app.js`), aplicada a `profile.fields` do perfil salvo → `{ locatorName: selector }`
- **Marcar/Desmarcar** por campo (na linha `[seletor][tipo][Marcar]`): `MARK_FIELD`/`UNMARK_FIELD` com o seletor digitado; compartilha `state.markedSelectors` com a subaba Automático; desativado se o mapeamento não é do site monitorado (`state.activeBaseUrl`)

## Perfis (Dropdown)
- Agrupados por `pageUrl` normalizada (host e caminho; query string e fragmento são ignorados)
- Seleção automática se apenas 1 perfil na URL
- Ações: Renomear (modal), Excluir (confirmação)

## Temas
- **Light/Dark**: Toggle ☀/☾ no header
- Persistência: `localStorage.fakedata-theme`
- CSS Custom Properties: `--fg`, `--bg`, `--accent`, `--border`, `--muted`
- Aplicado no `documentElement.dataset.theme`

## Acessibilidade
- ARIA labels em todos botões/icon-only
- `aria-selected` em tabs
- `tabIndex` management (ativo=0, inativo=-1)
- Focus management em modais (trap, restore)
- Escape para fechar modais
- Atalhos bloqueados em inputs/editáveis (`isEditableTarget`)

## Atalhos de Teclado (`Alt+Shift+`)
| Tecla | Ação | Seletor |
|-------|------|---------|
| `S` | Escanear campos | `#scan-fields-button` |
| `P` | Preencher todos | `#fill-all-button` |
| `F` | Toggle flutuantes | `#floating-controls-toggle` |
| `L` | Salvar seletores | `#save-mappings-button` |
| `M` | Marcar todos | `#mark-all-button` |
| `C` | Limpar todos | `#clear-all-button` |

## Estados de UI
- `hidden` attribute (não `display:none`)
- Componentes com `display` de autor (ex.: `.empty-state`, `.mapping-modal`) reafirmam a regra do user-agent com `.classe[hidden] { display: none }`
- Loading: botão disabled + texto "Carregando..."
- Status messages: `#page-fields-status`, `#vehicle-catalog-status`
- Empty states: `#empty-state` fica visível sempre que não houver campos mapeados — "Nenhum campo encontrado nesta página" (página HTTP(S)) ou "Nenhuma página acessível" (aba interna) — e é ocultado quando há campos; "Nenhum veículo cadastrado"

## Arquivos Relacionados
- `src/popup.html` - Estrutura completa
- `src/styles/popup.css` - CSS custom properties, responsivo
- `src/scripts/app.js` - Composição dos controladores, bootstrap e coordenação de abas/mensagens
- `src/scripts/ui/generator-panel.js` - Gerador, resultado e exportação JSON/CSV
- `src/scripts/ui/vehicle-catalog-panel.js` - CRUD e modal do catálogo de veículos
- `src/scripts/ui/selector-playground.js` - Playground de seletores
- `src/scripts/ui/selector-editor.js` - Subaba Selector Edition (edição de mapeamentos salvos)
- `src/scripts/ui/profile-controls.js` - Perfis e modal de mapeamento
- `src/scripts/ui/navigation-controls.js` - Tema, navegação, atalhos e modos popup/aba/painel
- `src/scripts/ui/page-fields-panel.js` - Lista, scan, preenchimento e ações dos campos
- `src/scripts/domain/` - Helpers puros usados pela UI (url-utils, html-utils, field-merge, field-value, vehicle-context, mapping-audit)
- `src/scripts/services/` - Serviços com dependência de `chrome.*` (tabs-service, profiles-repository)
- `src/privacy.html` + `src/styles/privacy.css` - Página privacidade
- `src/scripts/privacy.js` - Lógica página privacidade