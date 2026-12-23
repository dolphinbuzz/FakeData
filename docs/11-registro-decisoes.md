# Registro de Decisões de Arquitetura (ADRs 001–008)

Texto completo dos ADRs resumidos em [08-arquitetura-decisoes.md](08-arquitetura-decisoes.md),
que também traz os ADRs 009 e 010. Os módulos citados aqui são anteriores à divisão de
`app.js` em `ui/` e de `generators.js` em `generators/`; a estrutura atual está no `CLAUDE.md`.

## ADR 001: Manifest V3 com Service Worker Implícito
**Status**: Accepted
**Date**: 2026-01-15
**Context**: Chrome está descontinuando Manifest V2. Precisamos migrar para MV3.
**Decision**: Usar Manifest V3 com `action.popup` + `side_panel` + `content_scripts`. Não usar background service worker explícito - comunicação direta popup↔content via `chrome.runtime.sendMessage` + `chrome.tabs.sendMessage`.
**Consequences**: 
- Simplicidade: sem service worker para gerenciar ciclo de vida
- Limitação: content script não persiste estado entre navegações (resolvido com `PAGE_CONTENT_CHANGED`)
- Injeção programática via `chrome.scripting.executeScript` quando content script não carregado
**Alternatives Considered**: Background service worker persistente - rejeitado por complexidade desnecessária

## ADR 002: Comunicação Popup↔Content via Message Passing Direto
**Status**: Accepted
**Date**: 2026-01-15
**Context**: Necessidade de coordenar scan, fill, mark entre UI e página.
**Decision**: `ACTIONS` enum em `messages.js` como contrato único. Popup usa `sendMessageToTab()` com fallback de injeção. Content script usa `chrome.runtime.sendMessage()` para notificações (PAGE_CONTENT_CHANGED) e requests (PAGE_FIELD_FILL_REQUEST).
**Consequences**:
- Baixa latência, sem intermediário
- `ACTIONS` é fonte da verdade - mudanças exigem coordenação total
- Async request/response pattern com `return true` em listeners
**Alternatives Considered**: BroadcastChannel, SharedWorker - rejeitados por suporte limitado em extensões

## ADR 003: Storage Schema - Perfis Agrupados por Base URL
**Status**: Accepted
**Date**: 2026-01-15
**Context**: Usuários testam múltiplas páginas da mesma aplicação (subdomínios, rotas).
**Decision**: `fakedata-field-mappings` = `{ "https://base.com": { pages: [{ id, name, pageUrl, fields, audit }] } }`. `pageUrl` normalizada (sem query/hash). `baseUrl` via `getBaseUrl()` agrupa `app.exemplo.com.br` + `api.exemplo.com.br` → `https://exemplo.com.br`; colapsa para 2 labels, preserva 3 em sufixos de 2 níveis conhecidos (`.com.br`, `.co.uk`, ...) e não colapsa IPs, `localhost` nem TLDs reservados.
**Consequences**:
- Organização lógica por aplicação
- Migração legada necessária (formato v1: array por URL completa)
- Lookup O(1) por base URL
**Alternatives Considered**: Flat array com todos perfis - rejeitado por performance e UX

## ADR 004: Seletores CSS - Prioridade Estável > Semântico > Funcional > Fallback
**Status**: Accepted
**Date**: 2026-01-15
**Context**: Seletores frágeis quebram testes QA. Precisa de algoritmo determinístico.
**Decision**: `selectorFor()` tenta em ordem: 1) `#id`, `[data-cy]`, `[data-test]`, `[data-testid]` 2) `[role]`, `[aria-label]`, `[aria-labelledby]` 3) `[value]`, `[ng-model]`, `[name]`, `[type]` 4) Combinações 2-4 attrs 5) Texto estático / structural `:nth-of-type`. Cada seletor validado com `querySelectorAll().length === 1`. Status: `stable` ou `fragile` com `selectorSuggestion`.
**Consequences**:
- Incentiva boas práticas de teste (data-cy)
- Fallback funcional mas marcado para atenção
- Detecção de colisão pós-scan
**Alternatives Considered**: XPath, CSS Path completo - rejeitados por fragilidade e performance

## ADR 005: Geração de Dados - Funções Puras + Context Object Pattern
**Status**: Accepted
**Date**: 2026-01-15
**Context**: Testabilidade, reutilização, configuração via UI (formatted CPF, UF, catálogo veículos).
**Decision**: `createGeneratorData({ getState, ddds, getCpfFormatted, getCnpjFormatted, getCnpjAlphanumeric, getVehicleCatalog })` retorna objeto com `person`, `vehicle`, `company` cada um com `context()` e `fields[]`. `generateMappedValue(type, context, inputType, options)` para preenchimento de mapeamento.
**Consequences**:
- 100% testável sem mocks complexos
- UI passa callbacks para opções dinâmicas
- Zero dependências externas
**Alternatives Considered**: Classes com estado, Faker.js - rejeitados por bundle size e controle

## ADR 006: Content Script - Dynamic Import + IIFE + Strict Mode
**Status**: Accepted
**Date**: 2026-01-15
**Context**: MV3 não permite scripts não-modulares em `web_accessible_resources`. Precisa importar selector-engine e messages.
**Decision**: Content script é IIFE `(async () => { "use strict"; const modulesReady = Promise.all([import(...), import(...)]); ... })()`. `modulesReady` garante imports antes de handlers. `chrome.runtime.onMessage` listener registrado imediatamente, handlers aguardam `modulesReady`.
**Consequences**:
- Carregamento lazy dos módulos pesados
- `web_accessible_resources` necessário para imports
- Race condition evitada com `modulesReady`
**Alternatives Considered**: Bundler (webpack/rollup) - rejeitado para manter zero build step

## ADR 007: Floating Controls - Injetados no document.documentElement
**Status**: Accepted
**Date**: 2026-01-15
**Context**: Botões de preenchimento ao lado de cada campo na página.
**Decision**: Buttons criados em `document.documentElement` com `position: absolute`, `z-index: 2147483647`. Posicionados via `getBoundingClientRect()` + scroll. Marcados com `data-fakedata-control="true"` para MutationObserver ignorar. Click → `chrome.runtime.sendMessage(PAGE_FIELD_FILL_REQUEST)` → popup responde com valor gerado/fixo.
**Consequences**:
- Isolados da página (não interferem layout)
- Alto z-index garante visibilidade
- Cleanup em `removePageControls()` / `setPageControlsVisibility(false)`
**Alternatives Considered**: Shadow DOM - rejeitado por complexidade de posicionamento cross-shadow

## ADR 008: Testes - Vitest + jsdom + 90% Coverage Threshold
**Status**: Accepted
**Date**: 2026-01-15
**Context**: Necessidade de CI confiável, mocking Chrome APIs, funções puras testáveis.
**Decision**: Vitest (ESM nativo, rápido) + jsdom (DOM simulation). `vitest.config.js` com `coverage.thresholds.lines: 90`. Mock de `chrome.*` APIs (revisado: não há mais mock global; cada teste monta o seu com `createChromeMock`). Testes de funções puras (generators, selector-engine, vehicle-catalog) = alta cobertura. Testes integração (app, content) = mocks complexos, foco happy paths.
**Consequences**:
- CI falha se coverage < 90%
- Funções puras exportadas = fácil testar
- `app.js`/`content.js` mais difíceis - meta 90%
**Alternatives Considered**: Jest - rejeitado por config ESM complexa. Playwright - overkill para unit.
## ADR 009: Identidade visual "Ficha" com fontes empacotadas
**Status**: Accepted
**Date**: 2026-12-19
**Context**: Os botões tinham todos o mesmo peso e não diziam o que faziam; a proposta de UX aprovada ("Ficha": ficha cadastral preenchida a caneta azul e conferida com marca-texto) define cores com uma função cada e uma fonte legível para telas densas.
**Decision**: Tokens em `src/styles/popup.css` (`:root` e `[data-theme="light"]`; desde o ADR 014, em `src/styles/themes.css`, um bloco por tema): caneta `--accent` = ação principal, marca-texto `--mark` = campo marcado, carimbo `--danger` = excluir/erro/seletor frágil, visto `--success` = preenchido. Atkinson Hyperlegible na interface e JetBrains Mono só em código (seletores, seed, atalhos), empacotadas em `src/fonts/` (woff2 + licenças SIL OFL 1.1) e carregadas por `@font-face` relativo. A página de privacidade usa os mesmos tokens.
**Consequences**:
- Nenhuma chamada de rede para fontes; continua valendo "a única chamada externa é a BrasilAPI"
- ~66 KB a mais no pacote
- Novos componentes usam os tokens, nunca cores fixas (desde o ADR 014, `tests/themes.test.js` falha se `popup.css` ou `privacy.css` tiverem cor fixa)
**Alternatives Considered**: Google Fonts por CDN - rejeitado (rede e privacidade). Fonte do sistema - rejeitado (não diferencia Il1/O0 em todos os sistemas).
## ADR 010: Modal de veículos mostra o catálogo padrão junto do personalizado
**Status**: Accepted
**Date**: 2026-12-20
**Context**: O modal "Cadastrar Marca x Modelo" listava só o catálogo salvo pelo usuário; sem nenhum item aparecia "Nenhum veículo personalizado cadastrado." e o usuário não via as marcas que a extensão já conhece. Na época, a geração não mesclava os catálogos: `pickVehicle` e `resolveVehicleContext` usavam o catálogo personalizado quando ele tinha algum modelo e o padrão só quando ele estava vazio.
**Decision**: `buildVehicleCatalogView()` (`data/vehicle-catalog.js`) monta uma visão só de exibição: junta padrão e personalizado por marca, sem diferenciar maiúsculas (mesma chave de `normalizeVehicleCatalog`), em ordem `localeCompare(..., "pt-BR")`. Marca que existe no padrão fica "Padrão", com a grafia padrão e sem Editar/Excluir marca; os modelos padrão são só leitura e os modelos salvos pelo usuário nela continuam editáveis e removíveis (inclusive um que repita um modelo padrão, para que ele sempre consiga tirá-lo do catálogo salvo). Marca só do usuário fica "Personalizada", com as ações de antes. Cada marca é um `<details>` recolhido; a lista rola dentro do modal e as marcas abertas continuam abertas depois de salvar. A regra de geração não mudou; o modal explica isso numa nota.
**Consequences**:
- O formato salvo em `fakedata-vehicle-catalog` não muda; o catálogo padrão nunca é gravado no storage
- ~~Cadastrar um modelo numa marca padrão (ex.: Toyota Etios) ainda faz a geração usar só os personalizados~~ (resolvido na atualização abaixo)
**Alternatives Considered**: Mesclar também na geração - adiado na primeira versão; feito na atualização abaixo.
**Atualização (2026-12-20, bug "cadastrar marca x modelo ignora os veículos já cadastrados")**: a geração passou a usar `mergeVehicleCatalogs()`, que junta padrão e personalizado com a mesma chave por marca e por modelo. As marcas padrão vêm primeiro, na ordem e na grafia padrão (com os modelos do usuário depois dos padrão), e as marcas novas no fim, na ordem salva. Consequências: quem tem catálogo personalizado passa a receber também os veículos padrão, e a saída com `withSeed` muda para esse caso (continua determinística para o mesmo catálogo); sem catálogo personalizado nada muda. Ano, combustível, motorização e valor FIPE continuam calculados a partir de marca e modelo, então seguem coerentes.

## ADR 011: Atalhos na página testada pelo content script, não por chrome.commands
**Status**: Accepted
**Date**: 2026-12-20
**Context**: Os atalhos só funcionavam com o foco na extensão. Quem testa clica no site e espera que Alt+Shift+P continue preenchendo.
**Decision**: O content script escuta `keydown` na fase de captura da janela, lê os atalhos de `chrome.storage.local` (`fakedata-shortcuts`, com os padrões quando ausente, e acompanha `storage.onChanged`) e, quando a combinação é de um atalho do FakeData, chama `preventDefault`/`stopPropagation` e envia `PAGE_SHORTCUT_PRESSED` por `chrome.runtime.sendMessage`. A visão aberta (painel lateral ou aba) que monitora a aba de origem executa a mesma ação do atalho (clica no controle) e responde; as outras não respondem. Sem resposta, o content script mostra um aviso curto na página. As regras de atalho vêm de `domain/keyboard-shortcuts.js` por `import()` dinâmico (entrou em `web_accessible_resources`), sem duplicar código.
**Consequences**:
- Os atalhos personalizados no modal valem também na página, com a mesma regra de comparação
- Precisa de uma visão da extensão aberta: o popup fecha ao clicar na página, então na prática painel lateral ou aba
- Só funciona em abas onde o content script já foi injetado (depois do primeiro escaneamento) e no frame principal
- Combinações do FakeData deixam de chegar ao site testado; as outras não são tocadas
**Alternatives Considered**: `chrome.commands` — rejeitado: o Chrome aceita no máximo 4 atalhos sugeridos por extensão (o FakeData tem 6), o usuário só troca os atalhos em `chrome://extensions/shortcuts` e não pelo modal, e com a extensão fechada a ação teria de rodar num service worker em background, que hoje não existe (escanear, preencher e salvar dependem do estado da visão aberta).
## ADR 012: Endereços reais com a BrasilAPI - lista local, limite por lote e cache só em memória
**Status**: Accepted (armazenamento persistente pendente de decisão)
**Date**: 2026-12-20
**Context**: Sem CEP digitado, o CEP era sorteado com dígitos aleatórios (quase nunca existia) e rua, bairro e cidade vinham de listas fixas, sem relação entre si. A BrasilAPI só faz CEP → endereço (não há busca por cidade); sortear dígitos e consultar até acertar geraria muitas 404 e o tipo de varredura que o projeto pede para evitar. O limite de uso não é publicado (pede volume de "uma pessoa real consultando"; projeto beta, sem SLA).
**Decision**: Lista local de CEPs de logradouro conferidos uma vez na API (`data/real-ceps.js`, 84 CEPs, todas as cidades de `estados.js`, com rua, bairro e coordenadas guardados). Ao clicar em Gerar, sorteia da lista e consulta `/cep/v2` (mesma versão do CEP digitado; a v3 devolveu 404 para um CEP que a v2 encontrou e recebe o CEP como inteiro). No máximo 5 CEPs distintos por geração, 1 s entre chamadas, pausa de 5 min após 429/5xx e de 30 s após timeout/sem rede; com seed, nenhuma chamada. Falhou, usa os dados da lista. Cache só em memória.
**Consequences**:
- A extensão funciona igual sem a API; a API só atualiza dados que já existem na lista
- Endereços se repetem mais (84 CEPs); ampliar a lista exige conferir cada CEP na API
- Cidade digitada fora da lista continua com rua/bairro genéricos
- As coordenadas da BrasilAPI costumam ser do centro do município
**Pendente (decisão do usuário)**: guardar as respostas em `chrome.storage.local` para evitar reconsultas entre sessões. Não foi ativado: mudaria `PRIVACY_POLICY.md` (dados gravados no navegador) e precisaria de validade/limpeza do cache. Nenhuma estrutura de persistência foi criada.
**Alternatives Considered**: Sortear dígitos e consultar até acertar - rejeitado (404 em excesso, uso abusivo). ViaCEP ou outra API com busca por logradouro - rejeitado (nova chamada externa; a regra do projeto é só BrasilAPI). Só a lista local, sem API - viável, mas o card pede dados atualizados.

## ADR 013: Campo "Endereço" exibido como "Rua", com a chave de exportação mantida
**Status**: Accepted
**Date**: 2026-12-20
**Context**: O campo "Endereço" de Gerar dados (Pessoa e Empresa) e o tipo de mapeamento `address` têm só o logradouro, mas "endereço" é o conjunto (rua, número, bairro, CEP, cidade, UF). O nome do campo é a chave das colunas exportadas (JSON, CSV, SQL, XML) e dos registros guardados no histórico.
**Decision**: Mudar só o nome exibido. No resultado, `displayResultLabel` mostra a chave `Endereço` como "Rua" (como já faz com Chave de API e User-Agent); no menu de tipos, `address` passa a ter o rótulo "Rua". As chaves exportadas, o histórico e o identificador `address` dos perfis salvos não mudam. A busca do resultado e a do menu de tipos aceitam "endereço" e "logradouro" como sinônimos da Rua.
**Consequences**:
- Arquivos exportados, scripts e planilhas que leem a coluna `Endereço` continuam funcionando; gerações antigas do histórico restauram normalmente
- A tela diz "Rua" e o arquivo diz `Endereço`: a diferença fica registrada na documentação
- Mapeamentos salvos abrem e preenchem como antes, já mostrando "Rua"
- A seção "Endereço" de Pessoa, "Endereço IP", "Endereço MAC" e a inferência de tipo ao escanear não mudam
**Alternatives Considered**: Renomear também a chave para `Rua` - rejeitado: quebraria o formato dos arquivos exportados (mudança incompatível para quem automatiza a leitura) e deixaria o histórico com duas chaves para o mesmo dado. Um campo "Endereço completo" (rua, número, bairro, cidade, UF numa linha) fica para um card separado.

## ADR 014: Sete temas, tema personalizado e aparência em chrome.storage.local
**Status**: Accepted
**Date**: 2026-12-21
**Context**: Só havia Claro e Escuro, num botão de sol e lua, salvos em `localStorage` e aplicados quando o `app.js` carregava (podia piscar). A proposta aprovada ("Sete fichas") mediu sete falhas de contraste no popup.css de então e pediu temas acessíveis (alto contraste AAA e um para daltonismo), dois com personalidade, um personalizado e opções de leitura. A marcação na página usava vermelho (`#ef4444`), que na Ficha é a cor de erro, e o botão flutuante um azul fixo.
**Decision**:
- Cores só em `src/styles/themes.css` (um bloco `[data-theme]` por tema, 20 tokens, dois novos: `--mark-edge` e `--control-border`) e as mesmas em `domain/themes.js`; um teste confere que batem, que os 15 pares de contraste passam em cada tema (7:1 de texto nos de alto contraste) e que `popup.css`/`privacy.css` não têm cor fixa.
- Fonte da verdade: `chrome.storage.local.appearance` (`{ theme, custom, textSize, spacing, motion }`). Cópia síncrona em `localStorage.fakedata-appearance` lida por `theme-boot.js` (script clássico externo no `<head>`, sem inline, CSP do MV3) só para a primeira pintura; depois `ui/appearance-controller.js` sincroniza com o storage e com `storage.onChanged`.
- Padrão "Seguir o sistema" (`prefers-color-scheme`, `prefers-contrast: more` → alto contraste); a escolha antiga (`fakedata-theme`) é migrada e apagada. `forced-colors` sempre vence no CSS.
- Personalizado com quatro cores; os demais tokens são calculados e empurrados até o mínimo (`domain/contrast.js`, busca binária em direção ao preto ou branco). Aviso abaixo de 4,5:1, bloqueio abaixo de 3:1. O diálogo fica no tema de base; a prévia recebe as cores por `style.setProperty` (CSSOM, permitido pela CSP).
- Na página testada, o content script importa `domain/appearance.js` (com `themes.js`, `custom-theme.js` e `contrast.js` em `web_accessible_resources`), lê o storage e escuta `storage.onChanged`, sem action nova em `messages.js`. Marcação: contorno amarelo com anel escuro (`box-shadow`), ambos `!important` e restaurados ao desmarcar.
**Consequences**:
- Sete temas multiplicam a manutenção; o teste de tokens e contraste segura regressões
- A paleta existe em dois arquivos (CSS e JS) porque o CSS precisa dela sem JavaScript e o content script e o editor precisam dela em JS
- A resolução de "Seguir o sistema" é repetida, resumida, no `theme-boot.js` (não pode importar módulos); um teste confere que concorda com `domain/appearance.js`
- A marcação passa a mexer também no `box-shadow` inline do campo enquanto ele está marcado
- O botão de tema da página de privacidade saiu: ela segue a aparência da extensão
- Sem atalho para trocar de tema (Alt+Shift+T é do Chrome); exportar o tema ficou para depois (ver revisão abaixo)
**Alternatives Considered**: Gerar as variáveis só por JavaScript - rejeitado (sem JS não haveria tema e a primeira pintura dependeria de módulo). `zoom` para o tamanho do texto - rejeitado (aumenta também larguras e estoura o painel de 300 px). Ler o tema em `localStorage` no content script - impossível (é o armazenamento do site testado).
**Revisão (2026-12-21) - exportar e importar tema**: por decisão do usuário, o tema tem exportação **própria**, separada da dos mapeamentos, para as pessoas trocarem temas entre si. Arquivo `{ format: "fakedata-theme", version: 1, name, base, colors: { background, text, accent, mark } }` (`domain/theme-file.js`), no máximo 4 KB. Leva só o tema personalizado (4 cores, nome e o tema de base, que decide as cores de erro e de Preenchido, para a ida e volta ser exata); tamanho do texto, espaçamento e animações ficaram de fora e podem entrar numa versão 2 do formato (quem lê a 1 recusa a 2 com aviso para atualizar). Exportar leva o tema que está na tela: um tema pronto sai como personalizado com as cores dele, em vez de um botão desabilitado. Importar valida tudo e abre o editor do personalizado como prévia (mesmas regras de 4,5:1 e 3:1); nada é aplicado sem "Aplicar tema". O personalizado ganhou `name` (até 40 caracteres, sem controles nem marcas bidi). Sem rede e sem permissão nova.
## ADR 015: Mapeamento de endpoints - captura no mundo MAIN com scripts registrados e dados só no storage.session
**Status**: Accepted
**Date**: 2026-12-21
**Context**: Montar uma collection de API a partir do que a página chama exigia copiar cada requisição à mão no DevTools. O card pede capturar XHR/fetch enquanto o usuário navega, listar o cURL de cada chamada e exportar para Postman e Bruno, sem guardar o mapeamento depois da exportação e sem pedir permissões amplas novas. A extensão já tem `scripting`, `storage`, `activeTab` e `host_permissions` `<all_urls>`; não tem service worker.
**Decision**:
- **Captura (opção a)**: `endpoint-recorder.js`, script clássico injetado no mundo `MAIN`, envolve `window.fetch` e `XMLHttpRequest.prototype.open/setRequestHeader/send`. Anota método, URL, headers definidos pela página, corpo da requisição (texto, `URLSearchParams`, `FormData` com o nome dos arquivos, binário só como tamanho), status, tempo e o **nome** dos campos de token na resposta JSON (ex.: `data.accessToken`), nunca o valor. Repassa por `window.postMessage(…, location.origin)` ao content script `endpoint-collector.js` (mundo isolado), que só aceita `event.source === window` e `source: "fakedata-endpoint-recorder"`, valida tudo com `sanitizeCapturedRequest()` (formato, métodos, tamanhos, só `http(s)`) e grava.
- **Sem nonce**: um segredo no mundo MAIN seria legível pela página, então não protegeria nada. A defesa é tratar a mensagem como entrada não confiável: a página consegue no máximo incluir requisições falsas na própria captura (que o usuário vê na lista antes de exportar), nunca ler dados da extensão. O mundo MAIN não guarda nada nem tem acesso a `chrome.*`; sem `eval`/`new Function`.
- **Mascaramento na captura**: os valores de `Authorization` (`Bearer {{authToken}}`, `Basic {{basicAuth}}`), `Cookie`, `Set-Cookie`, `Proxy-Authorization`, `X-API-Key` e headers com token/secret/session/csrf/auth no nome, campos de query, JSON, urlencoded e multipart com nome de senha/token/chave viram `{{variável}}` **antes** de gravar. O valor real nunca chega ao storage. Ao exportar, o usuário escolhe manter as variáveis (padrão) ou remover esses headers/parâmetros (campos de corpo ficam vazios).
- **Navegação**: a captura é **por origem**, não por página. Ao iniciar, os dois scripts são registrados com `chrome.scripting.registerContentScripts` (`runAt: document_start`, `persistAcrossSessions: false`, padrão da origem) e injetados na página já aberta com `executeScript`. A cada navegação na mesma origem eles voltam antes dos scripts da página; o coletor confere a origem completa (com porta) e se o mapeamento continua ativo. Funciona com a extensão fechada.
- **Onde fica**: `chrome.storage.session` (só em memória; o navegador apaga ao fechar), uma chave por requisição (`fakedata-endpoint-request:<id>`), a sessão em `fakedata-endpoint-mapping` e o contador em `fakedata-endpoint-count`. Para o content script gravar, o acesso do `storage.session` passa a `TRUSTED_AND_UNTRUSTED_CONTEXTS` só enquanto o mapeamento está ativo e volta a `TRUSTED_CONTEXTS` ao finalizar (gravações tardias passam a falhar). Nunca `chrome.storage.local`.
- **Limites**: corpo de 16 KB (cortado e marcado "corpo cortado" na lista e na descrição exportada), 200 requisições por página carregada e 500 na sessão (aviso na tela), o que fica abaixo da cota de 10 MB do `storage.session`.
- **Filtro**: só XHR/fetch entram (imagens, scripts e CSS carregados por tag não passam pelo `fetch`). Por padrão a lista ignora arquivos estáticos por extensão e hosts de analytics/anúncios; as opções permitem incluí-los ou limitar ao domínio da página.
- **Agrupamento**: método + origem + path com segmentos dinâmicos (números, UUID, hashes, ids longos) trocados por `:recursoId`; cada grupo guarda uma amostra (preferindo a que tem token na resposta) e quantas vezes foi chamado. Pastas por domínio e subpastas pelo primeiro segmento depois do prefixo comum.
- **Exportação**: Postman Collection v2.1 (JSON, testes `pm.test` de status e tempo — 3x o observado, mínimo 1 s — e script que guarda o token do login em `pm.environment`/`pm.collectionVariables`). Bruno no formato nativo `.bru`: ZIP com a pasta da collection (`bruno.json`, `environments/<site>.bru`, um `.bru` por endpoint com `tests` em `res.getStatus()`/`res.getResponseTime()` e `script:post-response` com `bru.setEnvVar`). O ZIP é "stored" (sem compressão), feito à mão porque o projeto não tem dependências de runtime. Download pelo mesmo `ui/download.js` do menu Baixar.
- **Ambiente (revisão de 2026-12-21)**: a exportação gera também o ambiente pronto para importar, com as mesmas variáveis no Postman e no Bruno (`buildEnvironmentVariables`):
  - **URL base por origem**: a origem da página é sempre `baseUrl`; cada outra origem vira `baseUrl` + host em PascalCase (`https://api.exemplo.com:8443` → `baseUrlApiExemploCom8443`), e o mesmo host com outro protocolo ganha sufixo `2`, `3`… O nome depende só do host, não da ordem de captura, então não muda entre exportações. Toda URL da collection passa a usar uma variável (antes, as outras origens iam com a URL completa).
  - **IDs do path**: os segmentos dinâmicos (`:userId`) passam a apontar para `{{userId}}` (Postman `url.variable`, Bruno `params:path`) e o valor capturado (não sensível) vai para o ambiente; o mesmo nome em endpoints diferentes usa o valor do primeiro grupo.
  - **Segredos**: credenciais mascaradas (`authToken`, `basicAuth`, `apiKey`, `cookie`, campos de senha/token…) e a variável que o script de pós-resposta preenche (`authToken`/`refreshToken`) saem **vazias** e marcadas como secretas (Postman `type: "secret"`; Bruno só o nome em `vars:secret`, o valor digitado fica guardado no Bruno, fora da pasta). Se um segredo tiver o mesmo nome de um ID do path, vale o segredo.
  - **Modo Remover**: as credenciais capturadas não entram no ambiente nem na collection; a variável do token do login continua (o script grava nela) e sai vazia.
  - **Ordem**: URLs base (a da página primeiro), IDs do path e segredos, em ordem alfabética. A collection do Postman declara as mesmas variáveis em `variable` (segredos vazios), para rodar mesmo sem o ambiente.
  - **Nome**: o site mapeado (host com porta). No Postman é o `name` do ambiente; no Bruno é o nome do arquivo (`environments/localhost-3000.bru`, com `:` trocado por `-`), que o Bruno usa como nome.
  - **Formato do Postman**: o de exportação de ambiente do Postman (`name`, `values: [{ key, value, type: "default"|"secret", enabled: true }]`, `_postman_variable_scope: "environment"`), sem `id` (o Postman cria um ao importar).
  - **Entrega**: **Exportar Postman** baixa um ZIP com `<base>.postman_collection.json` e `<base>.postman_environment.json` (sufixos das exportações do próprio Postman). Um download só por formato porque disparar dois downloads seguidos faz o Chrome pedir permissão para "baixar vários arquivos"; o Import do Postman aceita selecionar os dois arquivos (ou a pasta) de uma vez. O Bruno já era um ZIP.
  - **Consistência**: testes garantem, nos dois formatos e nos dois modos, que toda `{{variável}}` usada na collection (URL, headers, corpo, path, scripts) existe no ambiente e vice-versa, que segredos saem vazios e que nenhum valor real aparece.
- **Expandir a requisição e editar o cURL (revisão de 2026-12-21)**: o usuário via só método e caminho e não conferia nem ajustava a requisição antes de exportar.
  - **Expandir**: o item tem um `<button>` de alternar com `aria-expanded` + `aria-controls` (não `details/summary`, porque Copiar cURL e Remover ficam na mesma linha e não podem ficar dentro do `summary`, nem botão dentro de botão). Os dois botões da linha ficam fora do de alternar, então não expandem nem recolhem. **Vários itens podem ficar abertos** ao mesmo tempo (comparar requisições é comum e acordeão exclusivo fecharia a edição em curso). Abertos, rascunho, erro e aviso são guardados por `group.key` e sobrevivem à nova renderização que cada requisição capturada provoca, com o foco e a seleção do textarea devolvidos.
  - **O que mostra**: método, URL, headers, corpo (JSON indentado, formulário como `chave=valor`) e o cURL num `<textarea>` mono, sempre no modo Mascarar (os `{{placeholders}}` continuam editáveis; o modo Remover vale para o cURL copiado e a exportação). Tudo entra por `escapeHtml`.
  - **Parser** (`domain/curl-parser.js`, `parseCurl`, puro): lê o texto como o bash (aspas simples, duplas com `\" \\ \$`, `$'...'` do "Copiar como cURL (bash)" do Chrome, barra invertida, continuação com `\` + quebra de linha, CRLF) e entende `-X/--request`, URL posicional ou `--url`, `-H/--header`, `-d/--data/--data-raw/--data-binary/--data-ascii` (vários viram `a&b`), `-F/--form` (`@arquivo` vira campo de arquivo) e `--form-string`, `-u` (vira `Authorization: Basic`), `-A`, `-e`, `-b nome=valor`, `-I/--head`, e ignora o que não muda a requisição (`--globoff`, `--compressed`, `-s/-S/-L/-k/-i/-v`, `-o`, `--max-time`…). Sem `-X`: POST com corpo/formulário, HEAD com `-I`, senão GET. **Recusa com mensagem**: sem URL, mais de uma URL, aspas sem fechar, opção desconhecida, URL que não é http(s), header sem `:`, corpo ou campo lido de arquivo (`-d @x`, `-F a=<x`, `-b arquivo`), `-u` sem senha, mistura de `-d` com `-F`, expansão do shell (`$VAR`, `$(…)`, crase) e operadores fora de aspas (`| ; & < >`). Testes de ida e volta garantem que gerar → parsear → gerar dá o mesmo cURL.
  - **Credenciais na edição**: a opção mais segura, **mascarar como na captura e avisar**. A requisição editada passa por `sanitizeCapturedRequest(..., { keepPlaceholders: true })`: o que parece segredo (`Authorization`, `Cookie`, `X-API-Key` e headers sensíveis, token/senha em query, JSON, urlencoded e formulário) vira `{{variável}}` e o aviso lista o que foi trocado; o valor digitado não chega ao storage nem ao arquivo. Valor que já é só uma variável (`{{x}}`, ou `Bearer {{x}}` em header) e valor vazio ficam como estão, com o nome que o usuário escolheu. No modo Remover, as credenciais da versão editada saem da exportação como as capturadas (o aviso diz isso).
  - **Escopo**: a edição vale para o **grupo inteiro** (a collection já tem um item por grupo): substitui a amostra, preserva o que o cURL não tem (status, tempo, campos de token da resposta) e recalcula método, origem, host e path (`applyEndpointEdits`), sem mudar a chave nem a ordem da lista. Novas capturas do mesmo grupo continuam contando (`×N`) e não desfazem a edição. Salvar um cURL igual ao capturado não marca como editado. **Restaurar capturado** apaga a edição.
  - **Onde fica**: `chrome.storage.session`, `fakedata-endpoint-edit:<group.key>`, já mascarada; apagada ao exportar, descartar, remover o item ou fechar o navegador, como a captura.
  - **Ambiente**: além de URLs base, IDs do path e segredos, toda `{{variável}}` usada na URL, headers, corpo ou formulário que não seja nenhuma dessas entra vazia e não secreta (junto com os IDs do path, em ordem alfabética); `{{$guid}}` e outras dinâmicas da ferramenta ficam de fora. O teste de consistência collection ↔ ambiente cobre também grupos editados, nos dois modos.
  - **Ações no topo**: Exportar Postman, Exportar Bruno e Descartar foram para a barra de Iniciar mapeamento (mesmos ids, `qa-selector`, classes e estados), que quebra linha no painel de 300 px.
- **Depois de exportar**: a captura e as edições de cURL são apagadas (sessão, requisições, edições, contador), os scripts são desregistrados e o acesso volta a `TRUSTED_CONTEXTS`. Descartar faz o mesmo sem exportar.
- **Fechar antes de exportar**: fechar a aba mapeada para a captura e mantém o que foi anotado, com aviso para exportar ou descartar (o `tabs.onRemoved` da visão aberta, ou a conferência ao reabrir a extensão). Fechar o painel/popup não para a captura (os scripts continuam registrados); ao reabrir, a subaba mostra o estado. Fechar o navegador apaga tudo (`storage.session` e registros não persistentes).
- **Popup**: a subaba Endpoints fica no painel lateral e na aba, como Testar seletor e Editar seletores (o popup fecha ao clicar na página).
**Consequences**:
- Nenhuma permissão nova e nenhuma chamada externa: a captura é local e só sai da extensão como arquivo baixado ou cURL copiado
- Não vê requisições feitas antes de iniciar (na página já aberta), nem a navegação de documento, `<img>`/`<script>`, `sendBeacon`, WebSocket ou Service Worker; nem headers que o navegador acrescenta sozinho (cookies enviados por `credentials: include`, `User-Agent`), então o cURL pode precisar do cookie à mão
- Uma página que substitua `fetch`/`XMLHttpRequest` antes do `document_start` ou guarde a referência original escapa da captura
- Outras abas da mesma origem também entram enquanto o mapeamento estiver ativo (o content script não conhece o id da própria aba sem service worker)
- Enquanto ativo, qualquer content script da extensão pode ler o `storage.session`; os dados já estão mascarados
- Exportar Postman deixou de baixar o JSON solto: é preciso descompactar o ZIP antes de importar (custo aceito para trazer o ambiente junto)
- Com várias origens, nomes como `baseUrlApiExemploCom8443` ficam longos, mas são estáveis e dizem a que origem se referem
- O parser de cURL não cobre tudo o que o curl aceita (`-G`, `--data-urlencode`, `--json`, `-K`, sintaxe do cmd do Windows com `^`): o que ele não entende é recusado com mensagem, nunca aplicado pela metade
- Uma variável escrita pelo usuário (`{{tenantId}}`) vai vazia para o ambiente: o valor precisa ser preenchido no Postman/Bruno
- O formato `.bru` está em descontinuação no Bruno (suportado até jan/2028; o padrão novo é OpenCollection YAML). O Bruno atual abre a pasta `.bru` e oferece migrar para YAML; o JSON do Postman também é importado pelo Bruno
**Alternatives Considered**: (b) `chrome.webRequest` — rejeitado: permissão nova (aviso na instalação/atualização), não dá o corpo da resposta (sem token para o script sugerido) e headers sensíveis exigem `extraHeaders`; exigiria service worker para ouvir com a extensão fechada. (c) `chrome.debugger` — rejeitado: permissão nova muito invasiva e barra amarela de "está depurando este navegador" durante toda a captura. Captura só na página atual, sem reinjeção — rejeitado: login e listagens costumam estar em páginas diferentes. Ambiente com nomes por posição (`baseUrl2`, `baseUrl3`) — rejeitado: o número muda quando uma nova origem entra na captura e quebra ambientes já preenchidos. Dois downloads separados (collection e ambiente) — rejeitado pelo aviso de vários downloads; botão só para o ambiente — rejeitado: mais um botão para algo que sempre acompanha a collection. Edição com `details/summary` — rejeitado: os botões da linha ficariam dentro do `summary`. Só avisar (sem mascarar) quando o usuário digita uma credencial — rejeitado: o valor real iria para o storage e para o arquivo. Edição por item capturado (não por grupo) — rejeitado: a collection tem um item por grupo e a edição se perderia ao trocar a amostra. Editar campos separados (método, URL, headers) em vez do cURL — adiado: o card pede o cURL, que é o formato que o usuário já copia e cola. Gerar OpenCollection YAML para o Bruno — adiado: a especificação ainda muda e não havia como conferir a importação num Bruno real; o `.bru` e o Postman v2.1 são aceitos hoje.
## ADR 016: Mapeamento automático durante a navegação - content script registrado, sessão no storage e estados como perfis normais
**Status**: Accepted
**Date**: 2026-12-21
**Context**: Mapear cada tela com Escanear e Salvar é manual e lento. O card pede um modo em que o usuário navega e a extensão salva sozinha os elementos (inclusive botões), com um mapeamento por caminho da URL e vários por caminho, porque o DOM muda conforme o usuário preenche ou clica. O content script só existe depois do primeiro escaneamento (`executeScript`), toda navegação entre páginas o descarta, não há service worker e o popup fecha ao clicar na página.
**Decision**:
- **Sobrevivência à navegação**: ao iniciar, a visão grava a sessão em `chrome.storage.local` (`fakedata-auto-map`: `active`, `paused`, `origin`, `startedAt`) e registra `content.js` com `chrome.scripting.registerContentScripts` para `<protocolo>://<host>/*` (só frame principal, `document_idle`, `persistAcrossSessions: false`). Cada página da origem recebe o content script, que lê a sessão e continua sozinho (a visão pode estar fechada). Navegação SPA não recarrega o content script: o `MutationObserver` continua e a nova rota entra pelo caminho normalizado. A sessão vale só para a origem exata (o match pattern não aceita porta; o content script confere a origem). Finalizar tira o registro; ao abrir a extensão, o registro é refeito se a sessão estiver ativa (não sobrevive ao reinício do navegador) e removido se tiver sobrado.
- **Quem grava**: o próprio content script, direto em `fakedata-field-mappings` (lê, junta e grava no mesmo callback), com as regras puras de `domain/auto-map.js` carregadas por `import()` (entrou em `web_accessible_resources` junto com `url-utils.js` e `mapping-audit.js`, que ele importa). Pausar/retomar/finalizar não usam mensagem: indicador da página e barra da extensão gravam a sessão e todos reagem por `storage.onChanged`. Única ACTION nova: `AUTO_MAP_SYNC` (visão → página, ao iniciar; também garante a injeção na aba atual).
- **URL dinâmica**: caminho normalizado com IDs trocados por `:id` (número, UUID, hexadecimal de 12+ com dígito, token de 20+ com letras e dígitos), sem query string, âncora comum e barra final; rota por hash (`#/...`) entra no caminho.
- **Estado de tela**: o conjunto de seletores visíveis, comparado com os estados do caminho. A captura espera 800 ms sem mudanças no DOM e pula a tela já processada. Junta ao estado mais parecido quando há menos de 3 elementos novos ou 80%+ da tela já é conhecida; senão cria um estado novo com tudo o que está visível. Voltar a uma tela já vista não grava nada.
- **Formato**: cada estado é um perfil comum no grupo do site, com o campo opcional `autoMap` (`route`, `path`, `state`, datas) e id determinístico `auto::<route>::<n>`. Perfis com `autoMap` casam com a página por caminho normalizado (`profileMatchesPage`); os demais, pela URL normalizada, como antes. Não há migração.
- **Privacidade**: só seletores e metadados, por lista de permissão (`sanitizeAutoMapElement`); no modo automático o seletor não usa o atributo `value` de campos de texto (React espelha o digitado nele) nem `aria-labelledby` com ID gerado. Botões ficam com `kind: "button"`/`dataType: "button"` e nunca são preenchidos, limpos ou clicados (o content script também recusa).
- **Limites**: 100 elementos por estado, 5 estados por caminho, 20 caminhos por site; ao passar, a tela não é salva (ou os excedentes ficam de fora) e o indicador avisa. Falha de gravação (cota) também aparece no indicador e a próxima mudança tenta de novo.
- **Permissões**: nenhuma nova. `scripting` e `host_permissions: <all_urls>` já existiam e bastam para `registerContentScripts`.
**Consequences**:
- Funciona com popup, painel lateral ou aba, e até com a extensão fechada depois de iniciar
- Durante a sessão, todas as abas da origem mapeiam; duas abas gravando ao mesmo tempo podem perder uma captura (última escrita vence); a próxima mudança de DOM regrava
- Um registro pode sobrar se a sessão for finalizada pela página com a extensão fechada; ele só injeta o content script (que não faz nada sem sessão ativa) até a extensão ser aberta ou o navegador reiniciar
- Outra origem (ex.: login por SSO em outro domínio) e iframes não são mapeados
- Estados se acumulam a cada visita se o site gerar IDs/atributos aleatórios que o motor de seletores não reconhece como dinâmicos; os limites seguram o crescimento
**Alternatives Considered**: Service worker com `chrome.tabs.onUpdated`/`webNavigation` reinjetando - rejeitado: cria a peça de background que o projeto não tem (ADR 001) e `webNavigation` seria permissão nova. Reinjetar pela visão aberta (`tabs.onUpdated`) - rejeitado como mecanismo principal: o popup fecha ao clicar na página. `content_scripts` fixo no manifesto - rejeitado: injetaria em todo site, sempre. Sessão em `chrome.storage.session` - rejeitado: content scripts não leem sem `setAccessLevel`. Um perfil por caminho com lista de estados dentro - rejeitado: quebraria Campos, Editar seletores, exportação e preenchimento, que esperam `fields` no perfil.
## ADR 017: Atributo `qa-selector` para automação de testes da interface
**Status**: Accepted
**Date**: 2026-12-21
**Context**: Quem automatiza testes da própria extensão (Playwright, Cypress) dependia de ids, classes e textos. Classes mudam com o visual, textos mudam com a redação e as listas criadas pelos módulos de `ui/` não têm id. O card pediu um atributo dedicado, `qa-selector`, em inputs, botões e demais elementos de tela.
**Decision**: Todo elemento interativo (`input`, `select`, `textarea`, `button`, `a[href]`, `summary`, roles `button`/`tab`/`menuitem`/`switch`/`checkbox`/`radio`/`option`/`combobox`) e os contêineres úteis para asserção (abas, painéis, menus, modais, listas, status) do `popup.html`, do `privacy.html` e do HTML gerado pelos módulos de `ui/` recebem `qa-selector`, em kebab-case inglês no formato `<area>-<elemento>-<ação/nome>`. Estáticos têm valor único. Em itens repetidos, o contêiner tem um valor base comum (`result-field-row`) e os controles levam `<base>-<chave>` quando há chave estável do domínio (chave do dado exportado, tipo de mapeamento, ação do atalho, id do mapeamento, marca/modelo), nunca índice nem texto traduzível. A chave passa por `toQaSlug` (`domain/qa-selector.js`, ASCII minúsculo e hífen) e por `escapeHtml` no HTML em string. O atributo é só para testes: CSS e lógica não o leem. Os botões flutuantes do content script ficam de fora.
**Consequences**:
- Seletores de teste estáveis, independentes de visual e redação; a convenção e as listas estão no doc 05
- Testes falham se um elemento interativo novo ficar sem o atributo, se um valor estático se repetir ou sair do padrão
- Cada componente novo precisa do atributo; renomear um valor quebra a automação de quem o usa (tratar como mudança incompatível nos testes externos)
- O HTML fica um pouco maior (cerca de 180 atributos)
**Alternatives Considered**: `data-qa`/`data-testid` - rejeitado: o card pede `qa-selector`, e `data-testid` já tem significado no `selector-engine.js` para a página testada. Usar só ids - não cobre itens repetidos nem é pensado para testes. Atributo nos botões flutuantes - rejeitado: ficam no DOM do site testado e poderiam colidir com o `qa-selector` do próprio site.

## ADR 018: Símbolo "Seis vira campo" na paleta Urucum, com cores por token de tema
**Status**: Accepted
**Date**: 2026-12-21
**Context**: A extensão não tinha ícone (o Chrome mostrava a letra padrão) e o cabeçalho usava um quadrado com "FD". Na rodada 2 da proposta de logo, a pessoa escolheu a direção A, "Seis vira campo" (a face seis de um dado: a coluna da esquerda continua sorte pura e, na da direita, cada ponto se estica até virar um campo preenchido), na paleta Urucum: corpo `#e5560b`, pontos `#ffffff` e campo de acento `#2a1209`. É a única paleta da proposta que passa nas barras clara e escura do Chrome sem contorno: 3,33:1 contra `#f1f3f4` e 3,26:1 contra `#35363a`.
**Decision**:
- `src/icons/fakedata.svg` (viewBox 32) e `src/icons/fakedata-16.svg` (versão ajustada ao pixel, `crispEdges`) são as fontes, copiadas da proposta sem redesenho. Os PNGs `icon-16/32/48/128.png` saem deles com fundo transparente: o de 16 da versão de pixel (só 4 cores, sem antisserrilhado), o de 128 com o quadrado do símbolo em 96 px e 16 px de respiro, como pede a Chrome Web Store. O manifest declara os quatro em `icons` e em `action.default_icon`; `popup.html` e `privacy.html` usam os PNGs de 16 e 32 como favicon.
- No cabeçalho o símbolo é SVG inline decorativo (`aria-hidden="true"`, `focusable="false"`; o nome "FakeData" segue em texto) pintado por três tokens novos, `--logo`, `--logo-on` e `--logo-accent`, definidos para os 7 temas em `themes.css` e `domain/themes.js` (o teste de consistência cobre os dois). Nos 5 temas comuns, Urucum sem ajuste; nos de alto contraste, a versão de uma cor da proposta (o campo assume a cor dos pontos): preto com branco no claro, branco com preto no escuro. No personalizado, o Urucum só muda de tom se o fundo escolhido o apagar (`ensureContrast`, 3:1). Em `forced-colors`, `CanvasText` com `Canvas`.
- Os três pares entram na tabela de contraste como não texto (3:1). Contraste do corpo com o fundo do cabeçalho: Claro 3,40; Escuro 4,71; Alto contraste claro 21,00; Alto contraste escuro 21,00; Sinais 3,37; Carbono 4,58; Formulário contínuo 3,31. Pontos/corpo 3,71 e campo/corpo 4,77 no Urucum; 21,00 nos de alto contraste.
**Consequences**:
- A marca acompanha todos os temas sem cor fixa em `popup.css`/`privacy.css`
- O Urucum fica perto do mínimo nos temas claros (3,31 a 3,40): mudar o fundo desses temas exige conferir o símbolo (o teste falha abaixo de 3:1)
- Os PNGs são gerados por um script de desenvolvimento com Playwright, que não é dependência do projeto, por isso o script não está no repositório; mudar o SVG exige regenerá-los. Receita: abrir cada SVG numa página de fundo transparente e tirar screenshot do elemento com `omitBackground: true` e `deviceScaleFactor: 1`: `fakedata-16.svg` em 16x16; `fakedata.svg` (viewBox `0 0 32 32`) em 32x32 e 48x48; `fakedata.svg` com viewBox `3 3 26 26` em 96x96 dentro de uma caixa de 128x128 com 16 px de padding. `tests/brand-logo.test.js` confere tamanho e canal alfa
**Alternatives Considered**: Imagem `<img src="icons/...">` no cabeçalho - rejeitado: não acompanharia os temas de alto contraste nem `forced-colors`. Cores fixas no SVG inline - rejeitado pelo teste que proíbe cor fixa no CSS da página e pelo mesmo motivo. Gerar os PNGs no build - não há bundler; os PNGs ficam no repositório.

## ADR 019: Aba Acessibilidade - axe-core empacotado e permissão "debugger" obrigatória
**Status**: Accepted
**Date**: 2026-12-21
**Context**: O card "Análise de acessibilidade: o leitor de tela consegue ler os textos e os botões da página?" pediu uma aba que confira regras WCAG e mostre o que o leitor de tela diz (nome, papel, estado, ordem de leitura e do Tab). As regras WCAG exigem um motor maduro (o projeto não tem dependências de runtime), e o "o que o leitor diz" exige a árvore de acessibilidade que o próprio Chrome entrega às tecnologias assistivas, só disponível pelo Chrome DevTools Protocol (`chrome.debugger`). O card decidia "debugger" como permissão opcional, pedida no clique. A documentação de `chrome.permissions` lista `debugger` entre as permissões que não podem ser opcionais, e o teste no Chromium confirmou: com `optional_permissions: ["debugger"]` a permissão é descartada, `chrome.debugger` fica indefinido e `chrome.permissions.request` responde "Only permissions specified in the manifest may be requested". A pessoa escolheu a permissão obrigatória.
**Decision**:
- **axe-core** (Deque, MPL 2.0) é a única dependência de runtime, como exceção à regra "sem dependências de runtime". Versão exata nas devDependencies (4.14.1, a última estável com mais de duas semanas em dez/2026) e cópia em `src/vendor/axe-core/` (`axe.min.js`, `LICENSE` e `LICENSE-3RD-PARTY.txt`), gerada por `npm run vendor:axe`. A tradução do axe **não** é aplicada: `axe.configure({ locale })` faz o doT do axe compilar os textos com template (`{{...}}`) usando `new Function`, proibido pela CSP do projeto. O mesmo script gera `src/scripts/data/axe-texts-pt-br.js` (MPL 2.0) só com os textos fixos do `pt_BR.json` (títulos e descrições das regras, mensagens de falha das checagens, sem nenhum template); o "como corrigir" de cada elemento é montado com eles na extensão (`domain/a11y-failure-summary.js`). Nenhuma mensagem do axe (em inglês ou não) é usada: a página manda só o id e a variante das checagens que falharam, e uma checagem sem texto fixo vira "A checagem X do axe-core falhou."; título e resumo de uma regra fora dos catálogos usam o id da regra. `tests/vendor-axe.test.js` compara a cópia com o pacote travado no package-lock; `.gitattributes` marca a pasta `-text` e o ESLint a ignora. Sem CDN e sem rede.
- O axe é injetado por `chrome.scripting.executeScript({ files })` no **mundo isolado** da extensão, só quando a pessoa clica em analisar: a página não enxerga o axe e nada do vendor entra em `web_accessible_resources`. O content script carrega `accessibility-page-audit.js` (import dinâmico, em `web_accessible_resources` como os outros módulos), roda o axe com todas as tags WCAG e de boa prática (o nível escolhido só filtra), faz as checagens próprias (origem "FakeData") e calcula os seletores com o `selector-engine`.
- **"debugger" em `permissions`** (obrigatória). Salvaguardas: conecta só no clique de analisar com o leitor, depois de um aviso na primeira vez sobre a faixa "“FakeData” começou a depurar este navegador"; só na aba escolhida, que vem para a frente antes de conectar; usa só `Accessibility.getFullAXTree` e `DOM.getDocument`; desconecta (`detach`) logo depois da leitura, em erro e no Parar análise; trata `onDetach` (Cancelar na faixa ou aba fechada) como "Análise interrompida", sem resultado parcial. Se o attach falhar ou for cancelado, a pessoa pode seguir com "Só as regras WCAG, sem o leitor". Nada sai do navegador.
- **Valores dos campos: fonte única e ponto único de limpeza** (depois de três auditorias de segurança que acharam vazamentos na máscara caso a caso). Na análise, a página (`collectFieldSecrets` em `accessibility-page-audit.js`) lê o valor atual de todos os campos do documento: `input` (menos botões, checkbox e radio, cujo `value` é do autor), inclusive ocultos e escondidos com `display:none`, `hidden` ou `aria-hidden`; `textarea`; texto e valor das opções escolhidas em `select` (inclusive múltiplo e com `size`); `aria-valuetext` e `aria-valuenow` de qualquer elemento; `meter` e `progress`; componentes próprios com propriedade `value`; e campos em shadow DOM aberto. Os controles do próprio FakeData ficam de fora. `secretVariants` (`domain/a11y-field-values.js`) gera as formas em que cada valor aparece: como digitado, com espaços juntados e linha a linha; número em `String`, float32 (`Math.fround`, como a árvore do Chrome), `toExponential`, `%g` de 6 dígitos e com separadores de pt-BR, en-US e do idioma do navegador; CPF, CNPJ, telefone, CEP e cartão com e sem pontuação; data, mês, hora e data e hora nos formatos numéricos e por extenso; e a forma escapada em HTML. A lista vai só na resposta interna de `ACCESSIBILITY_ANALYZE` (content script → extensão, dentro do navegador). `buildReport` monta o relatório e o passa inteiro por `sanitizeReport`, que percorre recursivamente todo texto e troca cada ocorrência por `***` (sem diferenciar maiúsculas; valores de até 3 caracteres só como palavra inteira), menos as chaves estruturais (`STRUCTURAL_KEYS`: ids, seletores, papéis, gravidade, estados) e os textos fixos do catálogo. Campo novo no relatório é limpo sem precisar ser lembrado (`tests/a11y-field-values.test.js` percorre o relatório). O painel descarta a lista logo depois (`raw.secrets = null`); ela nunca vai para o relatório, o storage nem para log. Tudo que é mostrado, salvo, exportado ou copiado sai desse relatório limpo.
  - **Nome acessível**: quando o nome viria de `aria-labelledby`, `<label>` ou do conteúdo de um elemento com campo dentro, a página o refaz sem o campo (`rebuiltName`, devolvido em `namesByPath`) e ele substitui o nome da árvore. Nome que vem de `aria-label` fica o da árvore (e passa pela limpeza).
  - **Seletor**: nunca é mascarado (o Localizar precisa dele). Na página, um candidato cujo valor de atributo ou id contém um valor de campo é descartado (`rejectSelector` do `selector-engine`) e o próximo candidato, ou o caminho por tags, é usado.
  - **Trechos de HTML**: além da limpeza do relatório, a limpeza estrutural no clone continua (`value` vira `***`, `textarea` vazio, atributos que espelham valor, lista fixa de atributos em campos, `selected`/`checked` fora, URLs sem query nem fragmento, `srcdoc` vazio) e agora tira atributos de evento (`on…`) e reduz `javascript:` a `javascript:…`.
  - **Limites** (declarados em `PRIVACY_POLICY.md`, `privacy.html` e no aviso ao salvar, com o pedido "Confira o relatório antes de compartilhar"): a procura compara textos, então um valor que a página transforma de um jeito não previsto (abreviado, traduzido, outra máscara, só uma parte) pode ficar; texto que a página mostra (inclusive quando repete o que foi digitado), `contenteditable`, valores mostrados como texto por componentes e estados marcado/selecionado entram; uma palavra igual a um valor digitado vira `***` onde aparecer (inclusive em textos da página que não são o campo). Shadow DOM fechado e iframes não são lidos (o axe também roda com `iframes: false`).
- Relatórios salvos em `chrome.storage.local` (índice `fakedata-a11y-reports` e uma chave `fakedata-a11y-report-<id>` por relatório), com até 20 relatórios de até 512 KB e 4 MB somados, e URL sem query, hash nem credenciais.
**Consequences**:
- O pacote cresce cerca de 686 KB (axe.min.js, licenças e os textos pt-BR fixos)
- Instalar ou atualizar mostra o aviso "Acessar o back-end do depurador de páginas"; quem já usa a extensão tem ela desativada na atualização até aprovar a permissão nova (o CHANGELOG avisa)
- Atualizar o axe-core é `npm install --save-exact axe-core@x.y.z` + `npm run vendor:axe`, conferindo a licença e o teste de versão
- Páginas com DevTools aberto ou outro depurador conectado podem recusar o attach; a análise só com regras continua possível
**Alternatives Considered**: "debugger" opcional - impossível no Chrome (acima). Máscara caso a caso (valor da árvore do Chrome procurado nos nomes, atributos comparados só com os campos de dentro do elemento) - rejeitada depois da 3ª auditoria: a árvore traz o número em float32, listas sem `value` e não traz campos ocultos, e cada correção abria outro caminho. Mascarar o seletor - rejeitado: quebraria o Localizar. Sem `chrome.debugger`, só as regras WCAG - sem "o que o leitor diz". Calcular nome e papel pela própria página com as funções do axe-core - aproximação, não o que o Chrome entrega ao leitor. Carregar o axe por `web_accessible_resources` - expõe o arquivo às páginas. Pacote de CDN - viola a regra de rede.

## ADR 020: Exportação como Page Object - adaptador por framework, Playwright primeiro
**Status**: Accepted
**Date**: 2026-12-21
**Context**: Quem automatiza testes copiava o JSON de seletores e reescrevia tudo como código. O card aprovado pede, em Editar seletores, um menu "Exportar como" (JSON e frameworks) e "Copiar como" no cartão aberto, com uma classe Page Object por mapeamento, um método `preencher(dados)` e um `fixture.json`. Seletores, rótulos, URLs e nomes de mapeamento vêm da página (não confiáveis) e o arquivo gerado roda no CI de quem exporta. (O número 019 ficou reservado para um ADR de acessibilidade em outra branch.)
**Decision**:
- Ordem dos frameworks, decidida pelo usuário: **Playwright (TypeScript) primeiro, depois Cypress, depois Selenium e depois Robot Framework**. O card entregou o Playwright TS e, na segunda etapa pedida pela pessoa, o Cypress (TypeScript) e o Selenium (Java); o Robot Framework entra depois, como mais um adaptador. O menu mostra só os formatos prontos (nada de itens desativados de frameworks futuros).
- `domain/page-object-export.js` é puro e monta um modelo independente de framework (classe, campos com identificador, seletor, se é XPath, ação, tipo do valor, aviso de frágil); cada framework é um adaptador (`domain/page-object-playwright.js`) que só escreve texto a partir desse modelo. Formato `fakedata-page-object`, `formatVersion: 1`, no cabeçalho de cada arquivo junto com a versão da extensão.
- Regras de literal em `domain/code-literals.js`: string sempre por `JSON.stringify` (com U+2028/U+2029 escapados), nunca template literal; identificador só da allowlist `[A-Za-z_][A-Za-z0-9_]*`, sem acento, deduplicado (`nome`, `nome2`) e com fuga de palavras reservadas e de membros da classe (`class_`, `page_`); comentário sem quebra de linha nem `*/`. XPath com a API do framework (no Playwright, `page.locator("xpath=…")`).
- `fixture.json` gerado dentro de `withSeed` no domínio, com a seed de Gerar dados (a seed só vale lá) ou, sem ela, uma seed nova escrita no fixture para reproduzir. Senhas, cartões, JWT e chave de API mascarados por padrão; uma opção do menu (não persistida) inclui os valores.
- Cypress: getters com `cy.get`, `type` com `clear` e `parseSpecialCharSequences: false` (valor vazio só limpa) e XPath por um helper gerado com `document.evaluate` dentro de `.should()`, sem plugin e com o retry do Cypress.
- Selenium em **Java** (a linguagem não estava no card; escolha da sessão principal, isolada no adaptador `selenium-java` para poder trocar): `By` por campo, `WebDriver` no construtor e `preencher(Map<String, ?>)` com as chaves do `fixture.json`, lido pela biblioteca JSON do projeto; só depende de `selenium-java`. Como o javac traduz `\uXXXX` antes de analisar o fonte, o Java tem literal próprio (`javaStringLiteral`: barra dobrada, controles em octal) e comentário sem barra invertida (`javaComment`), e foge de palavras do Java e de métodos de `Object`.
- Cada framework põe classes e fixture onde ele os lê (`cypress/support/pages` e `cypress/fixtures`; `src/test/java/pages` e `src/test/resources`); o conteúdo do fixture é o mesmo.
- Reaproveita `domain/selector-export.js` (caminho, nome do site, data local), `domain/zip.js` e `ui/download.js`. O último formato usado fica em `chrome.storage.local` (`fakedata-export-format`).
**Consequences**:
- Um framework novo é um arquivo de adaptador e uma linha no registro; o menu e os `qa-selector` (`selector-editor-menuitem-export-<qaName>`) saem sozinhos
- O botão "Exportar todos os seletores" e o "Copiar JSON" viraram menus: automação que clicava neles direto precisa abrir o menu e escolher o item (os ids e as classes do JSON foram mantidos)
- Os testes compilam o TypeScript gerado com o oxc que já vem no vite (dependência do vitest) e o espree do ESLint, sem dependência nova, e executam a classe contra uma página falsa com seletores hostis
- Os testes do repositório não dependem de javac: o Java é conferido por um léxico mínimo que aplica a tradução de `\uXXXX` antes (`tests/helpers/java-source.js`); a compilação com o javac 21 e a execução real ficam na verificação manual
- Valor gerado para `select` pode não existir nas opções da página: o Page Object usa `selectOption` direto, sem a escolha aproximada do preenchimento da extensão
**Alternatives Considered**: Template literal com escape manual - rejeitado: um escape esquecido executa código no CI. Gerar JavaScript para escapar da checagem de TS - rejeitado: o card pede TS e o oxc já valida a sintaxe. Itens desativados "em breve" no menu - rejeitado pela decisão do usuário (só formatos prontos) e por poluir um menu de ação. Persistir a opção de incluir senhas - rejeitado: o padrão seguro precisa voltar a cada abertura. `cy.xpath` (plugin `@cypress/xpath`) - rejeitado: exigiria dependência no projeto do usuário. Classe de dados tipada em Java ou leitura do JSON no Page Object - rejeitado: obrigaria uma biblioteca JSON específica; o `Map` aceita qualquer uma.

## ADR 022: Aba Performance - APIs do navegador, coleta temporária e resultado reduzido na página
**Status**: Accepted
**Date**: 2026-12-23
**Context**: O card pede medir a página e os endpoints sem sair da extensão, em duas etapas. Esta é a primeira, só Página. O usuário aprovou a aba no nível das outras, a simulação de rede ou celular lento só quando escolhida (com o `debugger` que a Acessibilidade já trouxe), quatro formatos de relatório, salvar e comparar. A Acessibilidade foi bloqueada quatro vezes por vazar valores de campo.
**Decision**:
- **Sem biblioteca**: `PerformanceObserver` com `buffered`, Navigation Timing e Resource Timing bastam. CLS (janela de sessão) e INP (percentil 98) são poucas linhas puras em `domain/perf-metrics.js`. A web-vitals não daria a coleta temporária nem a parada.
- **Coleta temporária**: `performance-collector.js` é registrado só durante a recarga, em `document_start` e no mundo isolado, e sai no fim. Uma coleta abandonada (painel fechado antes da leitura) se desliga em 3 minutos; a do INP termina quando a porta do painel fecha.
- **Recarga sem cache** (`bypassCache`): todas as medições partem do mesmo ponto. "Analisar sem recarregar" declara que pode ter usado o cache. Antes de recarregar, a página volta ao topo: o Chrome restaura a rolagem, e no ensaio isso zerou o CLS e tirou o LCP.
- **Mediana** por medida; gráfico, peso e lista vêm da medição com LCP mais perto dela.
- **Segundo plano** (`visibility-state`): na recarga, qualquer momento escondido descarta tudo; sem recarregar, só se foi antes do fim do carregamento.
- **O que conta como carregamento**: o que começa até 3 s depois do load ou do LCP. O resto é contado à parte.
- **Privacidade por construção**: `performance-page-audit.js` reduz tudo dentro da página. Não existe campo para título, texto ou HTML. Endereços passam por `reduceUrl`; seletores usam só `id`/atributo de teste com cara de nome escrito pela equipe e que não repita valor de campo, senão o caminho por tags. O `selectorFor` do `selector-engine` não é usado aqui porque aceita `name`, `aria-label` e `placeholder`.
- **Simulação** (`services/network-simulation.js`): `Network.emulateNetworkConditions` e `Emulation.setCPUThrottlingRate`, com os números do DevTools. `stop()` é síncrono para funcionar no `pagehide`.
- **Tarefas longas**: o arquivo vem de `long-animation-frame`. Sem essa API, o texto diz que o navegador não informou o autor.
**Consequences**:
- Nenhuma permissão nova e nenhuma rede além da recarga. Três módulos a mais em `web_accessible_resources`
- A lista de medições salvas mostra endereço e data, porque o título não é guardado
- Um nome de pessoa no endereço ou num `id`, fora dos padrões e de qualquer campo, não é reconhecido (declarado na política e no aviso ao salvar)
- O registro usa a origem sem porta: outra aba do mesmo host aberta durante a medição também recebe a coleta, que só fica na memória dela e se desliga sozinha
- O Chrome não diz depois do fato que uma página voltou do bfcache; o aviso só aparece se a coleta estava ligada na volta
- Com a mesma aba já depurada (DevTools ou análise de acessibilidade), a simulação falha com mensagem e oferta de medir sem ela
**Alternatives Considered**: web-vitals - rejeitada (acima). Trace pelo `chrome.debugger` - rejeitado: faixa do Chrome em toda medição. Mascarar no painel, como na Acessibilidade - rejeitado: os dados brutos sairiam da página. Guardar o título para nomear as medições - rejeitado: é texto da página. Dar a escolha de cache frio ou quente - adiado: não está na proposta.
