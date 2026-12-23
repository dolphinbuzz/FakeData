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
- Popup: `applyPopupMode(true)` → oculta Generator, Testar seletor, Editar seletores, + Campo, Salvar e itens extras do menu ⋯
- Side Panel/Tab: Interface completa

## Estrutura de Abas

### Abas Principais
| Aba | ID | Conteúdo |
|-----|-----|----------|
| **Gerar Dados** | `generator-tab` | Pessoa/Veículo/Empresa, opções, resultado |
| **Mapear Campos** | `mapping-tab` | Campos + Testar seletor + Editar seletores |

### Sub-abas (Mapping)
| Sub-aba | ID | Conteúdo |
|---------|-----|----------|
| **Campos** | `automatic-mapping-tab` | Scan, lista campos, ações |
| **Testar seletor** | `playground-mapping-tab` | CSS selector testing |
| **Editar seletores** | `selector-edition-mapping-tab` | Edita seletor e tipo dos mapeamentos salvos |
| **Endpoints** | `endpoint-mapping-tab` | Mapeamento de endpoints e exportação Postman/Bruno/Swagger/HTML (só painel lateral e aba) |

## Gerar Dados (Aba Generator)

### Tipos
- **Pessoa**: `data-type="person"` - Opções: CPF formatado, UF
- **Veículo**: `data-type="vehicle"` - Opções: UF, botão catálogo
- **Empresa**: `data-type="company"` - Opções: CNPJ formatado, alfanumérico

### Resultado
- Título dinâmico ("Pessoa gerada", "Veículo gerado", "Empresa gerada")
- Quantidade e seed ficam antes do botão Gerar (`.generator-run-options`)
- Campos: Label + Valor + Botão copiar; em Pessoa, agrupados em `<details class="result-group">` por assunto (`domain/result-groups.js`): todos começam fechados e o estado aberto de cada grupo se mantém entre gerações e trocas de tipo
- Busca (`#result-search`, `type="search"`, placeholder "Buscar dado"): filtra por trecho do nome exibido (`displayResultLabel`) ou de um sinônimo dele (`SEARCH_SYNONYMS`: "Rua" também é encontrada por "endereço" e "logradouro"), ignorando maiúsculas, acentos e espaços repetidos (`domain/result-search.js`). Campos e grupos sem correspondência recebem `.is-hidden`; com a busca ativa os grupos com resultado ficam abertos e o evento `toggle` não altera o `Set` de grupos abertos, que é reaplicado quando a busca fica vazia. Sem correspondência, `#result-search-empty` mostra `Nenhum dado encontrado para "…"` (via `textContent`). O texto é mantido ao gerar de novo, trocar de tipo, restaurar ou excluir do histórico, e `applyResultSearch` roda a cada renderização. Enquanto a busca está ativa, `#result-section` guarda como `min-height` a altura do início da busca, para a página não encolher e o navegador não puxar a rolagem a cada letra
- Botão "Copiar JSON" → clipboard com objeto completo
- Menu "Baixar" (`#download-menu-button`) com JSON, CSV, SQL e XML; desativado sem registros válidos

### Conferir documento
- Recolhível `<details id="document-check">` abaixo do botão Gerar, fora de "Opções de CPF"; só aparece onde a aba Gerar dados aparece (painel lateral e aba, não no popup)
- Campo `#document-check-input` (`autocomplete="off"`, `spellcheck="false"`) e seletor **Conferir como** (`#document-check-type`): "Detectar automaticamente" (padrão) e um item por tipo, criados em `ui/document-checker.js` a partir de `DOCUMENT_TYPE_LABELS`
- Confere a cada tecla (`analyzeDocument` + `describeDocumentCheck` de `domain/document-check.js`). Resultado em `#document-check-result` (`role="status"`, `aria-live="polite"`) com `data-tone`: `valid` (token `--success` sobre `--ok-soft`, ícone de visto), `invalid` (`--danger` sobre `--danger-soft`, ícone de X), `neutral` (RG/IE "sem validação de dígito" e "Tipo não reconhecido", ícone de informação) e `idle` (vazio, sem ocupar espaço). Ícone + texto, nunca só cor; "válido" nunca usa o azul de destaque
- Automático: lista todos os tipos em que o dígito fecha ("Válido como CPF, PIS e Renavam"); a máscara segue o primeiro, ou o tipo cuja máscara bate com o texto colado. Sem tipo válido, confere pelo primeiro tipo com o mesmo tamanho e diz qual foi usado
- **Copiar com máscara** / **Copiar sem máscara** (`copyText`): desativados sem entrada; com máscara exige tipo reconhecido e tamanho certo. CNH, Renavam, chassi e IE não têm máscara: as duas cópias saem iguais e o detalhe avisa
- Privacidade: o valor é inserido só por `textContent`, nada vai para storage, histórico, rede ou console, e um `MutationObserver` no `hidden` de `#generator-panel` limpa campo, seletor e resultado ao sair do painel

### Catálogo de Veículos (Modal)
- Trigger: Botão "Cadastrar Marca x Modelo" (só em Veículo)
- Lista: todas as marcas (catálogo padrão + personalizadas) em ordem alfabética pt-BR, cada uma num `<details>` recolhido (`.vehicle-brand-row`) com etiqueta "Padrão" ou "Personalizada" e o total de modelos; a lista rola dentro do modal e as marcas abertas continuam abertas depois de salvar
- Marcas padrão: só leitura (sem Editar/Excluir marca); modelos que o usuário cadastrou nelas aparecem junto (borda tracejada) e podem ser editados/excluídos
- CRUD (marcas personalizadas): Adicionar marca+modelo, Editar nome, Excluir marca/modelo
- Nota no modal: a geração sorteia entre as marcas e os modelos padrão e os cadastrados pelo usuário
- Persistência: `chrome.storage.local` (`fakedata-vehicle-catalog`)
- Validação: Marca/modelo obrigatórios, case-insensitive dedup

## Mapear Campos (Aba Mapping)

### Campos
- **Cartão de contexto** (`.mapping-context`): Página e Mapeamento; o menu ⋯ do mapeamento (`#mapping-options-menu`) tem Renomear, Exportar, Importar e Excluir
- **Barra da lista** (`.mapping-toolbar`): contagem (`#page-fields-count`, "N campos"), Escanear, + Campo e menu ⋯ (`#more-actions-menu`)
- **Menus ⋯**: `ui/action-menu.js` (`initActionMenu`); abre pelo botão, fecha com Escape (foco volta ao botão), clique fora ou ao escolher um item; setas navegam
- **Opções de preenchimento** (`#fill-options-panel`): intervalo entre campos, botões flutuantes e **Mesmo valor em campos do mesmo tipo** (`#same-value-toggle`, `fields-checkbox-same-value`, ligada por padrão); aberto pelo item do menu Mais. A opção é do mapeamento: com um perfil selecionado ela é gravada nele na hora (`sameValueByType`, ausente em perfis antigos = ligada); sem perfil, vale até salvar o mapeamento
- **Atalhos de teclado** (`#shortcuts-modal`): modal próprio aberto pelo item do menu Mais (veja a seção Atalhos de Teclado)
- **Mapear automaticamente** (`#auto-map-start-button`, botão "Mapear automaticamente" na barra de Campos, logo depois de Escanear, com o balão `#auto-map-tooltip` (`role="tooltip"`, ligado por `aria-describedby`; aparece no hover e no foco do teclado, some com Esc); abaixo de 440 px o botão Campo fica só com o ícone e os botões quebram linha quando falta espaço; `ui/auto-map-controls.js`): inicia o mapeamento automático na origem da página monitorada (regras em `docs/02-mapeamento-campos.md` e ADR 016). Fica desativado enquanto a sessão está ativa. Disponível também no popup: a captura continua com o popup fechado
- **Barra do mapeamento automático** (`#auto-map-bar`, logo abaixo da barra da lista, escondida sem sessão ativa): ponto verde, texto `#auto-map-text` ("Mapeando *host* automaticamente" / "Mapeamento automático pausado em *host*", com reticências se não couber) e os botões **Pausar/Retomar** (`aria-pressed`) e **Finalizar**. Pausada, a barra fica neutra (`.is-paused`: borda `--border`, fundo `--surface-soft`, ponto `--muted`); ativa, usa `--accent`/`--accent-soft`/`--success`. Só tokens existentes; cabe em uma linha de 300 px a 800 px. O resumo ao finalizar e os avisos vão para `#page-fields-status`
- **Indicador na página**: pílula no canto inferior esquerdo da página testada (`#fakedata-auto-map-indicator`, `data-fakedata-control`, shadow root, estilos por CSSOM com `!important`, texto por `textContent`), com Pausar/Retomar e Finalizar. Mostra o estado e a quantidade de elementos do estado atual, ou o aviso de limite/erro no texto e no `title`
- **Barra fixa** (`.mapping-action-bar`, `position: sticky; bottom: 0`): Limpar, Salvar e Preencher todos; a lista rola por baixo
- **URL monitorada**: Dropdown com uma opção por guia HTTP(S), mostrando a URL completa e selecionando pela identidade da guia (`tabId`)
- **Escanear**: `SCAN_FIELDS` → lista campos com tipo inferido, mesclando com o mapeamento salvo (não remapeia; o remapeamento tem botão próprio)
- **Linha de campo**: Label (editável), seletor pesquisável com os tipos de `MAPPING_TYPES` em ordem alfabética (inclui auto e **Botão (só seletor)**, usado pelos botões do mapeamento automático, que não são preenchidos), Seletor (editável), Fixed checkbox + value, Ações
- Ao abrir o seletor de tipo, a busca aparece dentro da lista e filtra por rótulo ou chave, ignorando caixa e acentos; o tipo atual muda somente após escolher uma opção
- Todos os campos da aba Gerar dados têm um tipo correspondente no mapeamento, incluindo Cor, Inscrição Estadual, Data de abertura e Segmento
- **Valor próprio** (`.page-field-own-value-toggle`, `fields-item-checkbox-own-value`): ao lado de Fixar; o campo gera um valor só dele no Preencher todos. Gravado no mapeamento (`ownValue`) ao Salvar, como o Fixar
- **Etiqueta "Repete: <campo>"** (`.chip-repeats`, `fields-item-chip-repeats`): nas confirmações, com ícone de setas e o nome da origem (reticências se não couber); some quando o campo está fixado ou com Valor próprio, e acompanha troca de tipo e renomeação
- **Ações por linha** (com texto, sem botões só de ícone): Preencher ao lado do valor; Marcar/Desmarcar, Localizar e Capturar na última linha
- **Etiquetas**: *Marcado na página* (amarelo, borda do cartão também), *Seletor frágil* (vermelho, com a sugestão no `title`), *obrigatório*
- **Linha do valor** (`.page-field-value-row`): o valor reserva no mínimo 138 px; Fixar, Valor próprio e Preencher formam um grupo (`.page-field-value-controls`) que fica ao lado do valor quando cabe e desce inteiro para a linha de baixo quando não cabe. A quebra é por `flex-wrap`, então depende da largura do cartão (a aba tem várias colunas), do tamanho do texto e do espaçamento, sem breakpoint de janela
- Em larguras até 360 px, Marcar, Localizar e Capturar perdem os ícones
- **Botões flutuantes**: Toggle persiste em `localStorage` + `chrome.storage`

### Testar seletor
- Input seletor CSS → contagem matches em tempo real
- Capturar próximo clique
- Marcar/Desmarcar encontrados
- Validação seletor inválido (borda vermelha)
- Copiar JSON: `{locatorName: selector}`

### Editar seletores (antes "Selector Edition")
- Lista todos os mapeamentos salvos de todos os sites (`readAllProfiles`), agrupados por base URL; relê o storage sempre que a subaba é aberta
- Clique num mapeamento → um por vez aberto, com seletor CSS (input) e tipo (select com `MAPPING_TYPES`) lado a lado; em telas estreitas o tipo desce
- **Salvar alterações**: valida sintaxe (`isValidSelector`: CSS ou XPath), grava com `writeProfiles`, recalcula a auditoria; seletor alterado vira `selectorRule: "manual"` e perde a `selectorSuggestion`
- Sincroniza o dropdown de perfis e recarrega o mapeamento aberto na subaba Campos, se for o mesmo
- Salvar alterações e Copiar como no topo do mapeamento aberto (ocultos com ele fechado); nome do mapeamento editável
- **Salvar alterações**: desativado até mudar nome, seletor ou tipo
- **Excluir mapeamento**: no rodapé do cartão (`.selector-editor-footer`), longe do Salvar; exclui o mapeamento depois de confirmar no modal da extensão (veja Modal de confirmação), sincronizando o select de perfis
- **Lixeira na linha** (`.selector-editor-trash`): cada cartão tem o cabeçalho `.selector-editor-head` com dois botões irmãos, o de abrir/fechar (`.selector-editor-toggle`) e a lixeira (nunca um botão dentro do outro). A lixeira chama a mesma `remove()` do rodapé (mesmo modal de confirmação, mesmo `writeProfiles`, mesmo `onProfilesSaved`), com `aria-label` "Excluir mapeamento <nome>" e `title` "Excluir mapeamento". Cinza em repouso, `--danger`/`--danger-soft` no hover e no foco. A exclusão tira só a linha do DOM (e o grupo do site, se esvaziar), sem redesenhar os outros cartões, e leva o foco ao próximo mapeamento, ao anterior ou à lista (`tabindex="-1"`). O nome (`.selector-editor-name-text`) trunca com reticências e mostra o nome inteiro no `title`, de 300 px a aba larga
- **Copiar como ▾** (`.selector-editor-copy-as`, `aria-haspopup="menu"`, menu `.format-menu` com `initActionMenu`, recriado a cada renderização e fechado antes dela): itens montados por `copyFormatItemsMarkup()` (`ui/export-format-menu.js`), um por formato pronto. **JSON de seletores** (`.selector-editor-copy-json`) é a mesma ação de Copiar JSON dos seletores da subaba Campos (`copyMappingJson` em `app.js`) → `{ locatorName: selector }`; **Page Object Playwright (TS)** copia `renderPageObject()` do perfil salvo (`copyText`). O "✓" aparece no botão Copiar como, que recebe o foco de volta, e o aviso `.selector-editor-feedback` (`aria-live`) diz o que foi copiado. `qa-selector`: `selector-editor-button-copy-as`, `selector-editor-menu-copy`, `selector-editor-menuitem-copy-json`, `selector-editor-menuitem-copy-playwright`, `selector-editor-menuitem-copy-cypress`, `selector-editor-menuitem-copy-selenium` O aviso do cartão (`.selector-editor-feedback`, `aria-live="polite"`) só é escrito quando a cópia termina: `copyText` devolve se deu certo, e a falha tem texto próprio.
- **Adicionar seletor** (`.selector-editor-add`, à direita de Copiar como): mostra/esconde o formulário `.selector-editor-add-form` (Nome do campo, Seletor, Tipo de dado com as mesmas opções `MAPPING_TYPES` do select de cada linha); fechar (no próprio botão, em Cancelar ou com Esc) limpa os campos. **Inserir** habilita com os três preenchidos; valida com `isValidSelector` (CSS pelo `querySelector` ou XPath por `document.evaluate`), recusa seletor repetido e grava com `writeProfiles` no mesmo perfil, com `key` `seletor::manual-<timestamp>`, `selectorRule: "manual"` e `locatorName` no formato rota-rótulo-tipo (sem colisão). Edições ainda não salvas das outras linhas continuam na tela
- **Excluir seletor** (`.selector-editor-remove-field.danger-link`, à direita do rótulo em `.selector-editor-field-head`): modal de confirmação (título "Excluir seletor?") citando o seletor salvo e o rótulo do campo; grava com `writeProfiles` o perfil sem aquele campo (auditoria recalculada), rerrenderiza com o mapeamento aberto e restaura as edições pendentes das outras linhas (com o índice ajustado). Se o seletor salvo ou o digitado na linha estava em `state.markedSelectors` (e nenhum outro campo do mapeamento o usa), manda `UNMARK_FIELD`. Sincroniza o select de perfis e a subaba Campos pelo mesmo `onProfilesSaved` do Salvar. Excluir o último campo mantém o mapeamento, vazio. Como a linha some no redesenho, o foco vai ao Excluir da linha que ocupou o lugar, ao da anterior ou, sem linhas, ao Adicionar seletor
- **Marcar/Desmarcar** por campo (na linha `[seletor][tipo][Marcar]`): `MARK_FIELD`/`UNMARK_FIELD` com o seletor digitado; compartilha `state.markedSelectors` com a subaba Campos; desativado se o mapeamento não é do site monitorado (`state.activeBaseUrl`)
- **Exportar como ▾** (`#selector-editor-export-all`, `.copy-all-button` com svg + "Exportar como" + ▾, `aria-haspopup="menu"`, no topo da subaba, antes da lista; dica em `#selector-editor-export-hint`, ligada por `aria-describedby`): abre o menu `#selector-editor-export-menu` (padrão ▾ do "Baixar" de Gerar dados, com `initActionMenu`: setas, Home/End, Esc devolve o foco, abre para a direita a partir da borda esquerda do botão). Os itens de formato são montados em `#selector-editor-export-formats` por `exportFormatItemsMarkup()`, cada um com nome e o que sai (`.format-menu-name`/`.format-menu-detail`): **Seletores em JSON** baixa `fakedata-seletores-<host>-<data local>.zip` com um JSON por mapeamento do site monitorado e um `index.json`; **Page Objects Playwright (TS)**, **Page Objects Cypress (TS)** e **Page Objects Selenium (Java)**, nessa ordem, baixam `fakedata-<playwright|cypress|selenium>-<host>-<data local>.zip` com uma classe por mapeamento e o `fixture.json`, na estrutura de pastas de cada framework, que o detalhe do item informa (formatos em `docs/02-mapeamento-campos.md`). No fim, separado por um filete, o item marcável **Incluir senhas e cartões no fixture** (`#selector-editor-export-reveal`, `role="menuitemcheckbox"`, `aria-checked`, visual do `.appearance-check`; não fecha o menu e volta desmarcado ao abrir a extensão). O último formato usado (`services/export-preferences.js`, `fakedata-export-format`) recebe o foco quando o menu abre; depois de exportar, o foco volta ao botão. `qa-selector`: `selector-editor-button-export-all`, `selector-editor-menu-export`, `selector-editor-menuitem-export-json`, `selector-editor-menuitem-export-playwright`, `selector-editor-menuitem-export-cypress`, `selector-editor-menuitem-export-selenium`, `selector-editor-menuitemcheckbox-reveal-sensitive`. Com os quatro formatos, o menu tem cerca de 300 px de altura e cabe em 300, 390 e 800 px de largura. `updateExportButton()` roda a cada renderização e quando a lixeira tira uma linha sem redesenhar: sem página monitorada ou sem mapeamento salvo do site, o botão fica desativado e a dica (também no `title`) explica. No clique, relê o storage (`readAllProfiles`), monta os arquivos com `buildSelectorExport` e empacota com `createZip` (`domain/zip.js`); exporta só o que está salvo e, se o mapeamento aberto do mesmo site tem edição pendente, o status avisa. Em telas estreitas a dica desce para baixo do botão

### Endpoints (mapeamento de endpoints)
- `ui/endpoint-mapping-panel.js`; escondida no popup (`popupHiddenElements`), como Testar seletor e Editar seletores
- **Iniciar mapeamento / Finalizar** (`#endpoint-toggle-button`, `aria-pressed`, classe `is-recording`): liga a captura na aba monitorada (só `http(s)`) via `services/endpoint-mapping-service.js`
- Contagem `N endpoints · M requisições`; status (`role="status"`) explica captura ativa, aba fechada, teto de 500 requisições atingido, finalizado ou exportado
- **Filtros e credenciais** (`<details>`): ignorar estáticos (padrão), ignorar analytics (padrão), só o domínio da página; credenciais Mascarar (padrão) ou Remover. Mudar filtro rerrenderiza sem reler o storage
- Lista por host (`.endpoint-host`): cada item tem um botão de alternar (`.endpoint-item-toggle`, `aria-expanded` + `aria-controls` apontando para o detalhe) com seta, método, path normalizado (title com a URL de exemplo), etiqueta **editado**, "corpo cortado" e `×N` repetições; ao lado, fora do botão de alternar (sem botão dentro de botão), **cURL** (copia com `copyText` a versão editada, se houver, no modo de credenciais escolhido) e **×** (remove os ids do grupo e a edição dele do storage). Tudo que vem da página passa por `escapeHtml`
- **Requisição expandida** (`.endpoint-detail`, `role="region"`, `hidden` quando fechada): método, URL, headers, corpo (JSON indentado; formulário como `chave=valor`) e um `<textarea>` mono com o cURL (sempre no modo Mascarar, para os `{{placeholders}}` continuarem editáveis), **Restaurar capturado** (desativado sem edição) e **Salvar**. Vários itens podem ficar abertos; o estado (abertos, rascunho do textarea, erro, aviso) é guardado por `group.key` e sobrevive às novas renderizações durante a captura, com o foco e a seleção do texto devolvidos
- **Salvar** interpreta o texto com `parseCurl` (`domain/curl-parser.js`) e `buildEditedRequest` (`domain/endpoint-edit.js`): inválido mostra o erro (`role="alert"`, textarea com `aria-invalid`), mantém o rascunho e não grava; válido grava `fakedata-endpoint-edit:<group.key>` no `storage.session` e mostra um aviso (`role="status"`) listando as credenciais digitadas que viraram variáveis. Igual à captura, não marca como editado. `applyEndpointEdits` aplica as edições aos grupos antes de listar, copiar e exportar
- **Exportar Postman**, **Exportar Bruno** e **Descartar** ficam na barra do topo (`.mapping-toolbar-actions`), depois de Iniciar mapeamento; a barra quebra linha no painel estreito. Exportar baixa pelo `ui/download.js` e em seguida apaga a captura. Cada formato é **um ZIP** (um download só, sem o aviso de "vários downloads" do navegador): Postman com `<base>.postman_collection.json` e `<base>.postman_environment.json` (`buildPostmanFiles`), Bruno com a pasta da collection e `environments/<site>.bru` (`buildBrunoFiles`). As variáveis do ambiente vêm de `buildEnvironmentVariables` (`domain/endpoint-export.js`); regras no ADR 015
- **Swagger e HTML ▾** (`#endpoint-export-docs-button`, menu `#endpoint-export-docs-menu` com `initActionMenu`), entre Exportar Bruno e Descartar: Swagger em YAML, Swagger em JSON, Documentação em HTML ou Tudo num ZIP. Os arquivos de cada formato saem de `ui/endpoint-exports.js`; como nos outros, um download só e a captura é apagada em seguida. O botão fica desligado sem captura, então o foco vai para Iniciar mapeamento
- **Nome** (até 120 caracteres) e **Descrição** (até 2000) ficam na requisição expandida, antes do cURL, com o mesmo **Salvar**; vão para o Swagger, as collections e o HTML. Quem tem nome ou descrição ganha a etiqueta **documentado** (até 360 px, só para o leitor de tela). **Restaurar capturado** desfaz só o cURL. cURL inválido não salva nada e mantém o que foi digitado; o que parece credencial no texto (`domain/credential-text.js`) é trocado por `[credencial removida]`, com aviso; a dica dos campos diz que o reconhecimento não é completo
- Atualiza por `storage.onChanged` (área `session`, chaves do mapeamento) com debounce de 150 ms; `tabs.onRemoved` da aba mapeada para a captura
- Abaixo de 440 px as quatro subabas quebram em duas linhas
- Descartar e exportar apagam também as edições de cURL e fecham os itens

## Aba Acessibilidade (ADR 019)

Terceira aba principal (`#accessibility-tab`, `ui/accessibility-panel.js`, `accessibility-results.js`, `accessibility-saved.js`, `accessibility-render.js`). No popup a aba aparece com o cartão "A análise abre no painel lateral" (Analisar no painel lateral / Abrir em uma aba), porque o popup fecha ao clicar na página; o pedido fica em `storage.session` (`fakedata-open-tab`) ou em `?tab=accessibility` e a visão nova já abre na aba.

- **Contexto**: Página (abas HTTP(S)) e Regras (WCAG 2.0, 2.1 e 2.2 em A, AA e AAA; padrão 2.1 AA, escolha em `fakedata-a11y-level`). Trocar o nível só refiltra, sem analisar de novo.
- **Análise só no clique**: "Analisar página" (com o leitor) ou "Só as regras WCAG, sem o leitor". Na primeira análise com o leitor aparece "Antes de analisar", com a faixa amarela do Chrome e como parar (`fakedata-a11y-notice-seen`). Progresso por etapas (conectar, ler a árvore, desconectar, regras) com barra, região viva e **Parar análise**.
- **Erros**: sem página, página bloqueada (chrome://), falha ao conectar (DevTools aberto), comando recusado e "Análise interrompida" (Cancelar na faixa ou aba fechada); os três do depurador oferecem "Só as regras WCAG, sem o leitor". Sem `chrome.debugger` (extensão atualizada no disco e não recarregada; `services/manifest-check.js`), o erro é "Recarregue a extensão".
- **Problemas**: contagem, status ("Nada saiu do seu navegador"), filtros com `aria-pressed` por gravidade (Crítico, Grave, Moderado, Leve, Para conferir, cada um com ícone de forma própria e palavra) e **Boas práticas**; grupos por gravidade; detalhe com critério WCAG (nome em português e nível) ou "Boa prática", por que importa, como corrigir, exemplo e cada elemento com o que o leitor diz, resumo da falha, trecho de HTML, **Localizar** (mesmo destaque do Mapear campos) e **Copiar seletor**. Na aba larga (`data-view="tab"`), lista e detalhe lado a lado.
- **O que o leitor diz**: ordem de leitura (regiões como contexto) e ordem do Tab, com "Só com problema" e Localizar por linha. Sem o leitor, a subaba explica e oferece analisar com ele.
- **A página mudou desde a análise**: faixa com Analisar de novo quando a aba analisada navega, recarrega ou muda o DOM (mudanças até 1,5 s depois da análise não contam). Nunca analisa sozinha.
- **Exportar** (menu ⋯): Markdown, CSV, JSON, HTML e Copiar resumo em Markdown, sempre com o que está na tela (nível, gravidades e boas práticas).
- **Relatórios salvos**: Salvar, lista (página, URL normalizada, data, nível, totais), Abrir (faixa "Relatório salvo" e Fechar relatório, exportação a partir dele) e Excluir com o modal de confirmação. Limite de 20 relatórios e 4 MB somados, com aviso.

## Perfis (Dropdown)
- Agrupados por `pageUrl` normalizada (host e caminho; query string e fragmento são ignorados). Perfis do mapeamento automático (com `autoMap`) casam por qualquer URL do mesmo caminho normalizado (IDs viram `:id`), então os vários estados de um caminho aparecem juntos; com a sessão ativa, o dropdown é atualizado quando a página grava um estado
- Seleção automática se apenas 1 perfil na URL
- Ações (menu ⋯ do mapeamento): Renomear (modal), Exportar, Importar, Excluir (modal de confirmação; ao fechar, o foco volta ao botão ⋯, porque o item do menu ficou escondido)

## Temas e aparência (ADR 014)
- **Identidade "Ficha"** (ADR 009): caneta azul `--accent` (ação principal), marca-texto `--mark` (campo marcado), carimbo `--danger` (excluir, erro, seletor frágil), visto `--success` (preenchido)
- **Fontes**: Atkinson Hyperlegible (`--font-ui`) e JetBrains Mono (`--font-code`, só em código), em `src/fonts/` com licença OFL
- **Sete temas** (`domain/themes.js` e `src/styles/themes.css`, que um teste mantém iguais): Claro e Escuro (refinados, sem as 7 falhas de contraste da versão anterior), Alto contraste claro e escuro (AAA: texto ≥ 7:1, bordas de 2 px, foco de 3 px), Sinais (daltonismo, paleta Okabe-Ito, sem par vermelho/verde), Carbono (escuro) e Formulário contínuo (claro, cartões zebrados e furos na margem)
- **23 tokens** por tema; novos: `--mark-edge` (borda do campo marcado, 3:1 com o cartão), `--control-border` (contorno de campos, selects e botões, 3:1) e `--logo`, `--logo-on` e `--logo-accent` (corpo, pontos e campo do símbolo do cabeçalho; Urucum nos temas comuns, uma cor só nos de alto contraste; ADR 018). `--loading-bg`, `--empty-bg` e `--empty-text` viraram aliases. Fora de `themes.css` não há cor fixa (`tests/themes.test.js`)
- **Contraste conferido**: 18 pares (`CONTRAST_CHECKS`) medidos pela luminância relativa da WCAG para cada tema; o teste falha se algum cair abaixo do mínimo
- **Menu Aparência** (`ui/appearance-menu.js`, botão `#appearance-button`): `role="menu"` com `menuitemradio` (temas, tamanho do texto, animações), `menuitemcheckbox` (espaçamento) e `menuitem` (Editar tema personalizado). Setas, Home, End; Esc fecha e devolve o foco ao botão; as opções não fecham o menu
- **Seguir o sistema** (padrão): `prefers-color-scheme` escolhe Claro/Escuro e `prefers-contrast: more` o alto contraste correspondente, ao vivo. Com tema escolhido, o item avisa "Seu sistema pede mais contraste". `forced-colors: active` sempre vence (etiquetas ganham borda)
- **Texto e espaçamento**: `data-text-size` (`--font-scale` 1 / 1,15 / 1,3) e `data-spacing="comfortable"` (alvos de 40 px, mais espaço). Com texto maior, barras e ações quebram linha (sem estouro a 300 px)
- **Animações**: `prefers-reduced-motion` ou `data-motion="reduce"` zeram transições e animações
- **Personalizado** (`domain/custom-theme.js`, `ui/custom-theme-editor.js`): quatro cores; os outros tokens são calculados e empurrados até o mínimo (a ação é ajustada para 3:1 com o fundo). Aviso abaixo de 4,5:1 com "Ajustar", "Salvar tema" bloqueado abaixo de 3:1, "Restaurar padrão". O diálogo recebe `data-theme` do tema de base; só a prévia (`data-theme="custom"` com as cores por `style.setProperty`) muda
- **Nome do tema**: campo "Nome do tema" no editor (até 40 caracteres, salvo em `appearance.custom.name`); vai no arquivo exportado
- **Compartilhar tema** (`domain/theme-file.js`, `ui/theme-transfer.js`): grupo próprio no fim do menu Aparência, separado da exportação de mapeamentos, com `menuitem` **Exportar tema** (`appearance-button-export-theme`) e **Importar tema** (`appearance-button-import-theme`, abre o `input[type=file]` `appearance-input-import-theme`). Exportar abre o "Salvar como" do navegador (`showSaveFilePicker`, sem permissão no manifest; `saveFile` em `ui/download.js`) sugerindo `fakedata-tema-<nome>.json`, com o tema que está na tela; o aviso só aparece depois que o arquivo foi gravado, e cancelar não mostra nada. Se o navegador não tiver ou recusar essa janela, usa o download comum, sem aviso, porque ele não informa o resultado. No conteúdo: o personalizado ativo sai com o nome dele; um tema pronto (ou o resolvido por Seguir o sistema) sai como personalizado com as quatro cores e o nome do tema, e o aviso diz isso. Importar valida antes de mostrar qualquer coisa (até 4 KB, conferido pelo `File.size` antes de ler e pelos bytes do texto; JSON; `format: "fakedata-theme"`; `version: 1`; quatro cores hexadecimais; nome texto, sem caracteres de controle e de direção, até 40 caracteres) e abre o editor como prévia: título "Importar tema", botão "Aplicar tema", mesmas regras de contraste (aviso abaixo de 4,5:1, bloqueio abaixo de 3:1); fechar não muda nada. Ao exportar, o aviso diz que o download começou (o `<a download>` não devolve se o arquivo foi salvo); ao clicar em Importar tema, o aviso anterior some. Erro e confirmação aparecem no aviso abaixo do cabeçalho (`appearance-box-status`, fechável, sem sumir sozinho; erro com borda e ícone de carimbo) e são lidos pela região viva `appearance-text-live`, sempre presente. Sem rede: download por Blob e leitura por `FileReader`
- **Estados com forma**: ícones nas etiquetas em todos os temas; em Sinais e alto contraste, faixa listrada no marcado (`.is-marked`), borda tracejada no frágil (`.is-fragile`) e borda dupla no preenchido (`.is-filled`)
- **Persistência**: `chrome.storage.local.appearance` = `{ theme, custom, textSize, spacing, motion }` (`custom` = `{ name?, base, background, text, accent, mark }`) (`services/appearance-repository.js`, callbacks + `runtime.lastError`), sincronizado entre visões por `storage.onChanged`. Migração: `localStorage.fakedata-theme` (light/dark) vira `appearance.theme` e é apagado
- **Primeira pintura**: `src/scripts/theme-boot.js` (script clássico no `<head>`, como o `view-mode.js`) lê a cópia `localStorage.fakedata-appearance` e marca `<html data-theme data-text-size data-spacing data-motion>`; vale no popup, painel, aba e privacidade
- **Página testada**: o content script importa `domain/appearance.js` (em `web_accessible_resources`), lê `appearance` e escuta `storage.onChanged` e `matchMedia`, sem action nova. Marcação e Localizar: contorno `--mark` com anel `--on-mark` (box-shadow), ambos `!important`, 4 px no alto contraste; botão flutuante em `--accent`/`--on-accent`; campos já marcados mudam junto

## Aba Performance (ADR 022)

Quarta aba principal (`#performance-tab`). Nesta etapa só a parte Página; a dos endpoints entra depois, sem controle desabilitado até lá. Módulos: `ui/performance-panel.js` (escolha da página, medição, erros, INP ao vivo, popup), `performance-results.js`, `performance-saved.js`, `performance-render.js`, `performance-charts.js`, `performance-icons.js`. Estilos em `styles/performance.css`, só com tokens.

- **Quatro abas**: cada uma ocupa a largura do próprio nome e "Mapear campos"/"Gerar dados" quebram em duas linhas. Abaixo de 340 px a letra passa de 13 para 12 px. Com texto Grande (até 359 px) ou Maior (até 419 px), viram duas linhas de duas.
- **Início**: Recarregar e medir, Analisar sem recarregar, quantas vezes (padrão 3), simulação recolhida e o aviso de que recarregar apaga o digitado. Se há texto em campos ou editores, ou se não dá para conferir, o modal de confirmação pergunta antes.
- **Medindo**: uma linha por medição e **Parar**, que volta à tela anterior.
- **Resultado**: conclusão, cinco medidas (valor, palavra, forma e posição na faixa), condições da medição, o que mais pesa, linha do tempo e peso. A linha do tempo é focável: setas, Home e End leem cada barra, e "Ver em tabela" tem os mesmos valores. Em `data-view="tab"` com 700 px ou mais, duas colunas.
- **INP**: "Falta interagir" até a pessoa clicar ou digitar na página; depois atualiza sem refazer o resto da tela. Sair do resultado encerra o acompanhamento.
- **Erros**: página que não pode ser medida, segundo plano, página que não termina (2 min), aba fechada, depurador ocupado e Cancelar na faixa (os dois últimos oferecem medir sem simulação). Extensão não recarregada: "Recarregue a extensão", como na Acessibilidade.
- **Salvas e comparação**: marcar duas e comparar; mudança com sinal e palavra ("melhorou", "piorou", "quase igual" abaixo de 10%) e aviso quando página, simulação, recarga ou número de medições são diferentes.
- **Abrir direto**: `?tab=performance` ou `fakedata-open-tab` = `performance`.
- Durante a medição o `app.js` não escaneia campos nem injeta controles na página medida (`isMeasuring`).

## Acessibilidade
- ARIA labels em todos botões/icon-only
- `aria-selected` em tabs
- `tabIndex` management (ativo=0, inativo=-1)
- Focus management em modais (trap, restore)
- Escape para fechar modais
- Atalhos bloqueados em inputs/editáveis (`isEditableTarget`) e dentro de diálogos `aria-modal`

## Atalhos de Teclado (editáveis)
| Ação (`id`) | Padrão | Seletor |
|-------------|--------|---------|
| Escanear campos (`scan`) | `Alt+Shift+S` | `#scan-fields-button` |
| Preencher todos (`fill`) | `Alt+Shift+P` | `#fill-all-button` |
| Mostrar/ocultar botões flutuantes (`floating`) | `Alt+Shift+F` | `#floating-controls-toggle` |
| Salvar mapeamento (`save`) | `Alt+Shift+L` | `#save-mappings-button` |
| Marcar todos (`mark`) | `Alt+Shift+H` | `#mark-all-button` |
| Limpar preenchimentos (`clear`) | `Alt+Shift+C` | `#clear-all-button` |

- **Modal** (`#shortcuts-modal`, `ui/shortcuts-modal.js`): aberto por ⋯ > Atalhos de teclado; `role="dialog"`, `aria-modal`, foco preso (Tab/Shift+Tab), Esc ou X fecham e o foco volta ao botão ⋯. Uma linha por ação; clicar no atalho entra em captura (`aria-pressed="true"`) e a próxima combinação é gravada. Esc, Tab, sair do botão ou clicar de novo cancelam; tecla só de modificador não grava. **Restaurar padrões** volta à tabela acima.
- **Regras** (`domain/keyboard-shortcuts.js`, lógica pura): formato canônico `Ctrl+Alt+Shift+Tecla`; exige ao menos Alt, Ctrl ou Shift; recusa o atalho de outra ação dizendo qual a usa; Meta (Windows/Command) não é suportada. Letras e dígitos vêm de `event.code` (Alt/Shift mudam o `event.key` conforme o sistema e o layout).
- **Persistência**: `chrome.storage.local` (`fakedata-shortcuts`), gravado com `version: 2` (`serializeShortcuts`); `storage.onChanged` aplica a mudança nas outras visões abertas (popup, painel, aba). Dados inválidos caem nos padrões (`mergeWithDefaults`).
- **Migração do padrão antigo**: até a 1.0.1 o padrão de Marcar todos era `Alt+Shift+M` e salvar qualquer atalho gravava o objeto inteiro, sem versão. Em dados sem versão, `mark: "Alt+Shift+M"` é tratado como "nunca personalizado" e vira `Alt+Shift+H` (se `Alt+Shift+H` já for de outra ação, fica `Alt+Shift+M` para não perder as outras escolhas). Com `version: 2`, o valor salvo é respeitado, inclusive `Alt+Shift+M` escolhido de propósito.

### Escolha dos padrões e conflitos verificados (dez/2026)
Fontes: listas oficiais de atalhos do Chrome (support.google.com/chrome/answer/157179) e do Edge (support.microsoft.com, "Keyboard shortcuts in Microsoft Edge") e o bloco `commands` do `manifest.json` de extensões populares. Atalhos de `chrome.commands` de outras extensões valem no navegador inteiro e são atendidos antes da página e da extensão, por isso contam como conflito.

| Combinação | Quem usa |
|------------|----------|
| `Alt+Shift+A` | Chrome (foco em diálogos inativos); Dark Reader (ativar no site) |
| `Alt+Shift+B` | Edge (barra de favoritos) |
| `Alt+Shift+D` | Dark Reader (liga/desliga) — por isso não foi escolhido para Marcar todos |
| `Alt+Shift+I` | Chrome e Edge (enviar feedback) |
| `Alt+Shift+M` | MetaMask (abrir o popup) — motivo da troca |
| `Alt+Shift+N` | Chrome (visualização dividida) |
| `Alt+Shift+T` | Chrome e Edge (foco na barra de ferramentas) |
| `Alt+Shift+Y` / `Alt+Shift+U` | Bitwarden (barra lateral, só Firefox/Opera) |
| `Alt+Shift+L`, `Alt+Shift+S`, `Alt+Shift+C`, `Alt+Shift+R` | Loom (ativar, pausar, cancelar e reiniciar gravação) |

- `Alt+Shift+H` não aparece em nenhuma das listas acima nem em Bitwarden (`Ctrl+Shift+Y`/`L`/`9`), Redux DevTools (`Ctrl+Shift+E`), 1Password (`Ctrl+Shift+X`), LastPass (`Ctrl+Alt+H`, `Alt+Page Up/Down`), React DevTools e Grammarly (sem atalhos globais). Mnemônico: *highlight* (destacar).
- `S`, `P`, `F`, `L` e `C`: sem conflito com o Chrome, o Edge ou as extensões acima, exceto o **Loom**, que registra `Alt+Shift+L` (ativar a extensão) e usa `Alt+Shift+S` e `Alt+Shift+C` durante a gravação. Os padrões foram mantidos: trocar três atalhos de uma vez mudaria o hábito de todos por causa de uma extensão de gravação; quem usa o Loom troca os atalhos no modal (ou em `chrome://extensions/shortcuts`, do lado do Loom).
- No Windows, `Alt+Shift` sozinho troca o idioma do teclado quando há mais de um layout instalado; isso vale para qualquer atalho com `Alt+Shift` e não é conflito com a letra.
- **Textos**: elementos com `data-shortcut-action` recebem o atalho atual em `title` (`data-shortcut-title`), `aria-label` (`data-shortcut-label`) e no `<kbd data-shortcut-kbd>`.
- **Onde funcionam**: na interface da extensão (listener `keydown` em `navigation-controls.js`, que ignora campos editáveis e modais) e com o foco na página testada (listener `keydown` em captura no `content.js`, que vale também dentro dos campos da página, porque todo atalho tem modificador). Na página, a combinação do FakeData não chega aos listeners do site; as demais seguem normalmente. A ação é executada pela visão aberta (painel lateral ou aba) que monitora aquela aba (`PAGE_SHORTCUT_PRESSED`); sem nenhuma, aparece por 3,5 s o aviso "Abra o FakeData no painel lateral para usar os atalhos." O popup fecha quando a página recebe o foco, por isso não atende. Limitações: o content script só existe na aba depois que a extensão a leu (escaneou) uma vez e só no frame principal (`executeScript` sem `allFrames`), então atalhos com o foco dentro de um iframe não são vistos; com painel e aba abertos monitorando a mesma aba, os dois executam. Decisão no ADR 011.

## Estados de UI
- `hidden` attribute (não `display:none`)
- Componentes com `display` de autor (ex.: `.empty-state`, `.mapping-modal`) reafirmam a regra do user-agent com `.classe[hidden] { display: none }`
- Loading: botão disabled + texto "Carregando..."
- Status messages: `#page-fields-status`, `#vehicle-catalog-status`
- Empty states: `#empty-state` fica visível sempre que não houver campos mapeados — "Nenhum campo encontrado nesta página" (página HTTP(S)) ou "Nenhuma página acessível" (aba interna) — e é ocultado quando há campos; "Nenhum veículo cadastrado"

## Modal de confirmação
- **Onde**: `#confirm-modal` (um só, no fim do `popup.html`), controlado por `ui/confirm-dialog.js`. `app.js` cria `confirmDialog = createConfirmDialog(modal)` e o injeta em `selector-editor.js` e `profile-controls.js`. Substitui o `window.confirm` do navegador nas três exclusões: lixeira e rodapé do Editar seletores (Excluir mapeamento), Excluir seletor e Excluir mapeamento do menu ⋯ da subaba Campos. Nenhum script de `src/scripts` pode chamar `confirm(`, `alert(` ou `prompt(` (`tests/app-confirm-dialog.test.js` confere)
- **API**: `confirmDialog({ title, message, confirmLabel = "Excluir", cancelLabel = "Cancelar", danger = true, returnFocusTo })` devolve `Promise<boolean>`. Título curto ("Excluir mapeamento?", "Excluir seletor?") e a mensagem com o nome (`Excluir o mapeamento "<nome>"? Esta ação não pode ser desfeita.`); todo texto entra por `textContent`
- **Acessibilidade**: `role="alertdialog"`, `aria-modal="true"`, `aria-labelledby` (título) e `aria-describedby` (mensagem). O foco começa em **Cancelar** (ação destrutiva: Enter não exclui sem querer) e fica preso entre Cancelar e Excluir (Tab/Shift+Tab). Esc, Cancelar e clique no fundo resolvem `false`. Ao fechar, o foco volta ao elemento que abriu; se ele sumiu ou ficou escondido, vai para `returnFocusTo` (botão ⋯ do mapeamento) e, depois de excluir, quem chamou move o foco (próximo item, anterior ou a lista)
- **Sem empilhar**: com o modal aberto, um novo pedido resolve `false` na hora e o modal aberto continua como estava. Atalhos globais não disparam dentro dele (`aria-modal`)
- **Visual**: base `.mapping-modal` (véu `--scrim`, cartão `--surface`); botão Excluir `.confirm-modal-confirm.is-danger` com fundo `--danger` e texto `--surface` (o mesmo contraste do vermelho sobre o cartão, conferido em todos os temas). Largura `min(360px, 100% - 24px)`, mensagem com `overflow-wrap: anywhere` (seletores XPath longos) e botões que descem de linha se faltar espaço, de 300 px à aba. Entrada curta (`confirm-dialog-in`), zerada com animação reduzida

## Seletores para automação (`qa-selector`)
Atributo para os testes automatizados da própria extensão (Playwright, Cypress, Selenium). Decisão no ADR 017.

- **Nome**: exatamente `qa-selector` (não `data-qa`). Só os testes leem o atributo: nenhum CSS e nenhuma lógica da aplicação busca elementos por ele (`tests/qa-selector-static.test.js` confere). Mudar o comportamento ou o visual nunca depende dele.
- **Formato**: kebab-case em inglês, com ao menos três partes, `<area>-<elemento>-<ação/nome>`; regex `^[a-z0-9]+(-[a-z0-9]+){2,}$` (`QA_SELECTOR_PATTERN` em `src/scripts/domain/qa-selector.js`).
  - Áreas: `header`, `app` (abas principais), `mapping` (página, mapeamento salvo, subabas), `fields` (subaba Campos), `playground` (Testar seletor), `selector-editor` (Editar seletores), `endpoints` (Mapeamento de endpoints), `generator`, `result`, `history`, `name-modal` (modal de nome, também usado para renomear marca), `vehicle-catalog`, `shortcuts-modal`, `confirm-modal` (modal de confirmação das exclusões), `appearance` (menu Aparência), `custom-theme-modal` (editor do tema personalizado), `accessibility` (aba Acessibilidade), `performance` (aba Performance), `footer`, `privacy`.
  - Elementos: `button`, `input`, `select`, `checkbox`, `link`, `tab`, `panel`, `menu`, `menuitem`, `summary`, `list`, `item`, `option`, `text` (status, mensagens, contagens), `chip`, `form`, `overlay`/`backdrop`/`dialog` (modais).
  - Exemplos: `generator-button-generate`, `fields-button-fill-all`, `app-tab-mapping`, `mapping-tab-selector-editor`, `result-list-fields`, `shortcuts-modal-dialog`.
- **O que recebe**: todo `input`, `select`, `textarea`, `button`, `a[href]`, `summary` e `[role=button|tab|menuitem|switch|checkbox|radio|option|combobox]`, mais os contêineres úteis para asserção (`tablist`, `tabpanel`, `menu`, `dialog`, `listbox`, `status`, `alert`, `aria-live`, fundos dos modais, listas e mensagens de status). `<option>` nativo fica de fora: escolha pelo valor do `select` (exceção: as entradas do histórico, abaixo). Os botões flutuantes que o content script injeta na página testada **não** recebem o atributo: eles moram no DOM do site testado, onde um `qa-selector` poderia colidir com o do próprio site; já têm classes próprias (`.fakedata-page-fill`).
- **Elementos estáticos** (`popup.html`, `privacy.html`): valor único na página. Hoje são 290 no `popup.html` e 3 no `privacy.html`; a lista completa sai de `grep -o 'qa-selector="[^"]*"' src/popup.html`.
- **Elementos repetidos** (criados pelos módulos de `ui/`):
  - O contêiner de cada item tem um **valor base igual para todos os itens do tipo** (ex.: `result-field-row`), para contar e percorrer.
  - Os controles e valores do item levam `<base>-<chave>` quando o item tem uma **chave estável do domínio**: chave do dado no resultado (a mesma das colunas exportadas, não o rótulo exibido), id do tipo de mapeamento, id da ação do atalho, id do mapeamento salvo, nome da marca e do modelo. Sem chave estável (linhas de campos mapeados, campos de um mapeamento salvo), o controle usa o mesmo valor em todas as linhas e o teste o encontra dentro da linha (`row.locator(...)`).
  - **Nunca** índice de posição nem texto traduzível que muda.
  - A chave passa por `toQaSlug` (sem acento, minúsculas, tudo o que não é letra ou dígito vira hífen) e, em HTML montado em string, por `escapeHtml` (`qaSelectorAttr`). Duas chaves que só diferem em acento ou pontuação (ex.: marcas "Citroën" e "Citroen") geram o mesmo valor.

| Lista | Item (base) | Controles e valores |
|-------|-------------|---------------------|
| Campos mapeados (`fields-list-items`) | `fields-item-row` | `fields-item-input-label`, `fields-item-button-edit-label`, `fields-item-button-type`, `fields-item-input-type-search`, `fields-item-list-types`, `fields-item-option-type-<tipo>` (ex.: `fields-item-option-type-cpf`), `fields-item-text-no-types`, `fields-item-input-selector`, `fields-item-input-value`, `fields-item-checkbox-fixed`, `fields-item-button-fill`, `fields-item-button-mark`, `fields-item-button-locate`, `fields-item-button-capture`, `fields-item-chip-filled`/`-marked`/`-warning`/`-required` |
| Resultado (`result-list-fields`) | `result-field-row`; grupos de Pessoa `result-group-section` | `result-field-label-<chave>`, `result-field-value-<chave>`, `result-field-copy-<chave>` (ex.: `result-field-copy-cpf`; a Rua é `result-field-value-endereco`, pela chave `Endereço`); `result-group-summary-<título>` (ex.: `result-group-summary-identificacao`) |
| Histórico (`history-select-entries`) | `history-option-entry` (ordem: mais recente primeiro) | `history-option-placeholder` (item vazio) |
| Editar seletores (`selector-editor-list-profiles`; estáticos acima da lista: `selector-editor-button-export-all`, `selector-editor-text-export-hint`) | `selector-editor-item-site`, `selector-editor-item-profile`, `selector-editor-item-field` | `selector-editor-button-toggle-<id do mapeamento>`, `selector-editor-button-trash-<id do mapeamento>` (lixeira da linha); no mapeamento aberto: `selector-editor-button-save`, `-button-copy-json`, `-button-add`, `-form-add`, `-input-add-name`, `-input-add-selector`, `-select-add-type`, `-text-add-error`, `-button-add-insert`, `-button-add-cancel`, `-input-name`, `-text-empty`, `-text-error`, `-text-feedback`, `-button-delete-profile`; por campo: `selector-editor-input-selector`, `-select-type`, `-button-mark`, `-button-remove-field` |
| Catálogo de veículos (`vehicle-catalog-list-brands`) | `vehicle-catalog-item-brand` | `vehicle-catalog-brand-summary-<marca>`, `vehicle-catalog-brand-edit-<marca>`, `vehicle-catalog-brand-remove-<marca>`, `vehicle-catalog-model-edit-<marca>-<modelo>`, `vehicle-catalog-model-remove-<marca>-<modelo>` (ex.: `vehicle-catalog-model-remove-troller-t4`) |
| Atalhos (`shortcuts-modal-list-items`) | `shortcuts-modal-item-row` | `shortcuts-modal-button-key-<ação>` (ex.: `shortcuts-modal-button-key-scan`) |
| Endpoints (`endpoints-list-requests`; seções por host `endpoints-group-host`) | `endpoints-item-row` | Sem chave estável curta (método + origem + path), então o mesmo valor em todas as linhas: `endpoints-item-button-expand`, `-button-curl`, `-button-remove`, `-chip-edited`, `-chip-documented`; no detalhe: `endpoints-item-panel-detail`, `-input-name`, `-input-description`, `-text-method`, `-text-url`, `-list-headers`, `-text-body`, `-input-curl`, `-text-error`, `-text-notice`, `-button-save`, `-button-restore`; sem itens: `endpoints-text-empty` |
| Aba Acessibilidade | `accessibility-list-issues-<gravidade>`, `accessibility-group-<gravidade>`, `accessibility-item-saved-<id do relatório>`, `accessibility-item-step-<etapa>` | `accessibility-filter-<gravidade>` (`critical`, `serious`, `moderate`, `minor`, `review`), `accessibility-filter-best-practice`, `accessibility-item-button-details-<id da regra>[-review]`, `accessibility-item-button-locate`, `accessibility-item-button-copy-selector`, `accessibility-item-button-open-saved-<id>`, `accessibility-item-button-delete-saved-<id>`, `accessibility-option-order-reading`/`-tab`, `accessibility-checkbox-only-problems`, `accessibility-list-reading-order` |
| Aba Performance | `performance-item-metric-<medida>`, `performance-item-finding-<tipo>`, `performance-item-saved-<id>`, `performance-item-comparison-<medida>`, `performance-item-step` | `performance-item-summary-finding-<tipo>`, `performance-item-button-locate`, `performance-item-button-copy-selector`, `performance-item-checkbox-pick-<id>`, `performance-item-button-open-saved-<id>`, `performance-chart-timeline`, `performance-summary-timeline-table`, `performance-summary-runs` |

- **Testes**: `tests/qa-selector-static.test.js` falha se um elemento estático ficar sem o atributo, se um valor se repetir ou sair do padrão; `tests/app-qa-selector.test.js` cobre as listas acima e, depois de usar a extensão inteira, exige que nenhum elemento interativo do documento fique sem o atributo; `tests/qa-selector.test.js` cobre o helper. Componente novo: adicione o atributo junto com o elemento.

## Arquivos Relacionados
- `src/popup.html` - Estrutura completa
- `src/styles/popup.css` - CSS custom properties, responsivo
- `src/scripts/app.js` - Composição dos controladores, bootstrap e coordenação de abas/mensagens
- `src/scripts/ui/generator-panel.js` - Gerador, resultado e exportação JSON/CSV
- `src/scripts/ui/vehicle-catalog-panel.js` - CRUD e modal do catálogo de veículos
- `src/scripts/ui/copy-feedback.js` - Aviso "✓" dos botões de copiar (1,2 s a partir do último clique, com volta ao conteúdo original)
- `src/scripts/ui/document-checker.js` e `src/scripts/domain/document-check.js` - Conferir documento (validação, detecção de tipo e máscara)
- `src/scripts/ui/selector-playground.js` - Subaba Testar seletor
- `src/scripts/ui/action-menu.js` - Menus ⋯ e painel de opções de preenchimento
- `src/scripts/domain/result-groups.js` - Grupos dos resultados de Pessoa
- `src/scripts/domain/result-search.js` - Normalização e correspondência da busca do resultado
- `src/scripts/ui/selector-editor.js` - Subaba Editar seletores (edição de mapeamentos salvos)
- `src/scripts/ui/profile-controls.js` - Perfis e modal de mapeamento
- `src/scripts/ui/navigation-controls.js` - Navegação, atalhos e modos popup/aba/painel
- `src/scripts/ui/appearance-menu.js`, `appearance-controller.js`, `custom-theme-editor.js` - Menu Aparência, aplicação do tema e editor do personalizado
- `src/scripts/ui/theme-transfer.js` e `src/scripts/domain/theme-file.js` - Exportar e importar tema (arquivo local versionado)
- `src/scripts/ui/shortcuts-modal.js` - Modal de atalhos de teclado editáveis
- `src/scripts/ui/confirm-dialog.js` - Modal de confirmação das exclusões (no lugar do `window.confirm`)
- `src/scripts/domain/keyboard-shortcuts.js` - Regras dos atalhos (formatar, validar, mesclar com os padrões)
- `src/scripts/ui/page-fields-panel.js` - Lista, scan, preenchimento e ações dos campos
- `src/scripts/domain/` - Helpers puros usados pela UI (url-utils, html-utils, field-merge, field-value, vehicle-context, mapping-audit)
- `src/scripts/services/` - Serviços com dependência de `chrome.*` (tabs-service, profiles-repository)
- `src/privacy.html` + `src/styles/privacy.css` - Página privacidade
- `src/scripts/privacy.js` - Lógica página privacidade