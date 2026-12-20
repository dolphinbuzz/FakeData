# Spec: Mapeamento de Campos

## Visão Geral
Sistema de descoberta, inferência e mapeamento de campos de formulário em páginas web. Permite scan automático, edição manual e validação de seletores CSS.

## Sub-abas

### Campos (antes "Automático")
- **Escanear**: Descobre inputs, selects, textareas, custom selects, mesclando com o mapeamento salvo (sem remapear)
- **Revisar campos**: Tipo inferido, seletor CSS, label, status
- **Ações por campo** (todas com texto): Marcar, Localizar, Capturar, Preencher; etiquetas de estado *Marcado na página* e *Seletor frágil*
- **Barra fixa no rodapé**: Limpar (limpa também a página), Salvar, Preencher todos
- **Menu ⋯ (Mais ações)**: Marcar todos, Remapear todos, Desfazer preenchimento, Copiar JSON dos seletores, Opções de preenchimento…

### Testar seletor (antes "Playground")
- **Verificar seletor CSS**: Conta matches em tempo real
- **Capturar seletor**: clica na página → captura seletor
- **Marcar/Desmarcar encontrados**: Highlight visual dos matches
- **Copiar JSON**: Exporta `locatorName: selector`

### Editar seletores (antes "Selector Edition")
- **Lista**: todos os mapeamentos salvos, de todos os sites, agrupados por site
- **Editar**: ao clicar num mapeamento, cada campo mostra o seletor CSS e, ao lado, o tipo de dado
- **Salvar**: habilita só com alteração (nome, seletor ou tipo); valida a sintaxe CSS; seletor editado passa a ter `selectorRule: "manual"`
- **Excluir mapeamento**: no rodapé do cartão aberto, exclui o mapeamento após confirmação
- **Copiar JSON**: `{ locatorName: seletor }` de todo o perfil salvo
- **Adicionar seletor**: à direita de Copiar JSON; abre um formulário com Nome do campo, Seletor (CSS ou XPath começando com `/` ou `(`) e Tipo de dado. Inserir habilita com os três preenchidos, valida a sintaxe, recusa seletor já existente no mapeamento e grava o campo no fim do mesmo mapeamento (`selectorRule: "manual"`). Não exige que o elemento exista na página aberta: use Marcar na nova linha para conferir
- **Excluir seletor**: botão Excluir (lixeira) à direita do rótulo de cada linha; após confirmar (`Excluir o seletor "#cpf" do campo "CPF"?`), apaga só aquele campo do mapeamento salvo. O mapeamento continua aberto (mesmo vazio, com Adicionar seletor disponível), as edições não salvas das outras linhas continuam na tela e, se o campo estava marcado na página, ele é desmarcado
- **Marcar/Desmarcar**: destaca o elemento na página monitorada, como na subaba Campos

## Inferência de Tipo (33 tipos + `auto`)

| Categoria | Tipos | Heurística |
|-----------|-------|------------|
| Identificação | `name`, `cpf`, `cnpj`, `rg` | name, placeholder, autocomplete, pattern |
| Contato | `email`, `phone` | type=email/tel, autocomplete, label |
| Endereço | `cep`, `address` (exibido como **Rua**: só o logradouro), `number`, `neighborhood`, `city`, `state` | autocomplete, label, select options (UF); campos chamados endereco, address, logradouro, rua etc. continuam inferidos como `address` |
| Pessoal | `birthDate`, `gender`, `mother`, `father`, `profession`, `income` | label, type=date/month, select options |
| Veículo | `brand`, `model`, `color`, `year`, `plate`, `chassi`, `renavam` | label, placeholder |
| Empresa | `company`, `stateRegistration`, `openingDate`, `segment`, `website` | autocomplete=organization, label |
| UI | `checkbox`, `radio`, `text`, `number` | type attribute |

No menu de tipos (Mapear campos > Campos e Editar seletores), `address` aparece como "Rua"; a busca do menu também o encontra por "endereço" e "logradouro" (`TYPE_SEARCH_SYNONYMS` em `data/mapping-types.js`). Os perfis salvos guardam o identificador `address`, não o rótulo, por isso mapeamentos antigos abrem e preenchem como antes, já mostrando "Rua".

Todos os campos gerados nas categorias Pessoa, Veículo e Empresa possuem um tipo correspondente para preenchimento. Para Veículo e Empresa, isso inclui Cor, Inscrição Estadual, Data de abertura e Segmento.

## Geração de Seletores (Prioridade)

| Prioridade | Tipo | Exemplo | Status |
|------------|------|---------|--------|
| 1 | ID único | `#user-email` | stable |
| 1 | data-cy | `[data-cy="email"]` | stable |
| 1 | data-test | `[data-test="email"]` | stable |
| 1 | data-testid | `[data-testid="email"]` | stable |
| 2 | ARIA | `[aria-label="Email"]`, `[role="textbox"]` | stable |
| 3 | Funcional | `[name="email"]`, `[type="email"]`, `[value="x"]`, `[ng-model="x"]` | stable |
| 4 | Combinações | `name+type+value`, `role+aria-label` | stable |
| 5 | Texto estático | Label visível curto | fragile |
| 5 | Estrutural | `form > div:nth-of-type(2) > input` | fragile |

**Nota**: Atributos de teste (`data-cy`, `data-test`, `data-testid`) são verificados ANTES da detecção Angular, permitindo seletores estáveis mesmo em elementos Angular.

## Validações
- **Unicidade**: `document.querySelectorAll(selector).length === 1`
- **IDs dinâmicos detectados**: hashes, `ember-`, `component-`, `r123`, padrões Angular (`mat-input-*`, `cdk-describedby-*`) → evitados
- **Atributos Angular instáveis**: `ng-reflect-*`, `_ngcontent-*`, `_nghost-*`, `ng-version` → seletor marcado `fragile` com sugestão
- **Colisão pós-scan**: Múltiplos elementos com mesmo seletor → `fragile` + sugestão
- **Sugestões**: `data-cy` recomendado para elementos `fragile`

## Locator Names
Formato: `rota-contexto-tipo` (ex: `cadastro-email-email`)
- Rota: último segmento do pathname sanitizado
- Contexto: label/name/tagName sanitizado
- Tipo: inputType ou tagName lowercased

## Observação de Navegação (SPA) — Atualizada A2
- `history.pushState`/`replaceState` interceptados (wrappers restaurados no cleanup)
- `popstate`, `hashchange` listeners (removidos no cleanup)
- `MutationObserver` no body (ignora `data-fakedata-control`)
- Debounce 250ms → notifica `PAGE_CONTENT_CHANGED`
- **Cleanup**: `installNavigationObserver()` retorna função que desconecta observer, remove listeners, restaura `history.pushState`/`replaceState` originais, limpa timer

## Arquivos Relacionados
- `src/scripts/selector-engine.js` - Scan, inferType, selectorFor, captureNextClick, installNavigationObserver (retorna cleanup), normalize, visible, isDynamicId, hasAngularAttributes
- `src/scripts/content.js` - captureNextClick handler, fieldFromTarget, messageListener, installationProbe, dispose
- `src/scripts/messages.js` - ACTIONS (SCAN_FIELDS, CAPTURE_NEXT_CLICK, PAGE_CONTENT_CHANGED, etc.)