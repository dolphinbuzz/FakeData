# Spec: Preenchimento de Formulários

## Visão Geral
Sistema de preenchimento automático de campos mapeados, suportando múltiplos tipos de entrada, Select2, componentes customizados e preenchimento em lote sequencial.

## Modos de Preenchimento

### Individual
- Botão 📥 no painel do campo
- Botão flutuante 📥 na página (se habilitado)
- Usa valor fixo (se `fixed=true`) ou gera novo valor
- **Confirmação** ("Confirmar senha", "Repita o e-mail"; veja abaixo) sem "Valor próprio": copia o valor atual da origem no cartão (o último preenchido ou o fixado). Sem valor na origem, gera como os demais. Vale para o Preencher da linha e para o botão flutuante
- Marca/modelo já presentes no formulário são reaproveitados para manter o veículo coerente (A2/P4)

### Preencher Todos
- Sequencial (Promise chain) para evitar race conditions
- Botão "Preencher todos" no painel
- Atalho `Alt+Shift+P`
- Feedback: `X de Y campo(s) preenchido(s)`
- Resolve o veículo **uma vez por lote**, considerando apenas campos fixados; marca/modelo fixados não são sobrescritos (P1)
- O ano gerado é coerente com o modelo escolhido quando o catálogo possui faixa conhecida, no formato `AAAA/AAAA` (P2 parcial)

### Preencher todos coerente
- **Um registro por execução**: `buildMappedRecord` (`generators/dataset.js`) gera de uma vez, sempre na mesma ordem, um valor para cada tipo mapeável. A sequência do `random()` não depende de quais campos a página tem, então com a mesma seed o registro é o mesmo (verificado em teste no domínio; o preenchimento em si não usa seed). Cada campo consulta o registro com `pickMappedValue`; `generateMappedValue` continua como fachada (um registro por valor)
- **Mesmo valor por tipo**: CPF, e-mail, senha, telefone, chave Pix, endereço etc. saem iguais em todos os campos do mesmo tipo. E-mail secundário e WhatsApp são tipos próprios e continuam distintos. Checkbox, radio e o texto genérico (`text`) seguem sorteados por campo
- **Chave Pix**: deriva do registro (tipo CPF = dígitos do CPF; e-mail = o e-mail; telefone = `+55` + dígitos do telefone; CNPJ = o CNPJ sem pontuação). Em Gerar dados a chave continua sorteada à parte
- **Opção "Mesmo valor em campos do mesmo tipo"** (painel Opções de preenchimento, ligada por padrão): desligada, cada campo gera o próprio valor. **"Valor próprio"** no cartão faz só aquele campo gerar o dele (ex.: CPF do titular e do cônjuge)
- **Confirmações**: campo cujo rótulo, seletor ou nome de locator fala em confirmar, repetir, redigitar, "novamente", "confirm", "repeat", "re-enter"… (`domain/confirmation-fields.js`; checkbox, radio e texto genérico ficam de fora) repete o campo de **mesmo tipo** que não é confirmação, o mais próximo antes dele (sem nenhum antes, o primeiro depois). No Preencher todos a confirmação copia a origem desta execução mesmo com a opção desligada, para o formulário não recusar; com "Valor próprio" ela gera o próprio valor (útil para testar a mensagem de divergência). O cartão mostra a etiqueta **"Repete: <campo>"**
- **Campo fixado** mantém o próprio valor. A chave Pix deriva do CPF gerado no registro, não de um CPF fixado
- Decisão por campo em `resolveFieldFills` (`domain/field-value.js`): fixado → confirmação → valor compartilhado → valor próprio
- A inferência de tipo ("Confirmar senha" vira `password`, "Confirmar e-mail" vira `email`) vem do escaneamento. Perfis salvos guardam o `dataType`: tipos e rótulos novos só valem depois de reescanear a página

### Limpar Todos
- Botão "Limpar" na barra fixa do painel / atalho `Alt+Shift+C`
- Envia `CLEAR_PAGE_FIELDS` ao content script e limpa de fato os campos da página
- Inputs, textareas, selects, custom selects, checkbox/radio e `contenteditable` recebem os eventos nativos
- Falhas por seletor são contabilizadas sem interromper os demais campos

### Botões Flutuantes
- Posicionamento: `getBoundingClientRect()` + scroll offsets
- Estilo: 28x28px, z-index 2147483647, canto superior direito do campo
- Visibilidade: Controlada por checkbox "Botões flutuantes" (persiste em `chrome.storage.local` + `localStorage`)
- Click → `PAGE_FIELD_FILL_REQUEST` → popup responde com valor gerado/fixo

## Tipos de Campo Suportados

| Tipo | Tratamento |
|------|------------|
| `text`, `email`, `tel`, `password`, `search`, `url` | `setNativeValue` + `input` + `change` events |
| `number` | Sanitiza: remove não-dígitos, trata vírgula decimal BR |
| `date` | `DD/MM/AAAA` → `YYYY-MM-DD` |
| `month` | `DD/MM/AAAA` → `YYYY-MM` |
| `checkbox` | Click se estado diferente do desejado |
| `radio` | Click para selecionar |
| `select` nativo | `waitForSelectOptions` → [correspondência em níveis](#correspondência-da-opção) → `input`+`change`; sem correspondência, opção de índice `floor(optionPick × n)` |
| `select` (Select2) | Detecta `.select2-hidden-accessible` → preenche nativo oculto |
| Custom select | `multi-select`, `[role=combobox]`, `.ui-autocomplete-multiselect`; mesma correspondência em níveis (só pelo texto) e mesma regra do `optionPick` |

O content script não usa `Math.random`: a escolha de opção sem correspondência vem do popup
(`optionPick`, do `random()` de `domain/random-source.js`). A seed vale só em Gerar dados:
o preenchimento da página (Preencher, Preencher todos e o botão na página) sorteia de novo a cada clique.

## Correspondência da opção
Opções desabilitadas do select nativo, por `disabled` próprio ou do `<optgroup>`, ficam fora da correspondência
e do sorteio.

`findMatchingOption` (`selector-engine.js`, lógica pura) escolhe a opção do select nativo e do
customizado. Os níveis são tentados em ordem e o primeiro com resultado vence:

1. **Exato**: `value` ou texto igual ao valor; depois sem diferenciar acentos, maiúsculas, pontuação e "(a)"
2. **Sigla e nome**, quando o valor é "SP - São Paulo", "Campinas - SP" ou "Campinas (SP)":
   1. a opção é só a sigla, só o nome ou os dois juntos, no texto ou no `value`; números (código IBGE) são ignorados
   2. o texto contém nome e sigla; depois só a sigla, como palavra inteira ("BR-SP"); depois só o nome
3. **Tipo sanguíneo**, quando o valor é só isso ("A-", "AB positivo"): mesmo grupo e mesmo Rh, no texto e depois no `value`, em qualquer escrita ("A+", "A positivo", "A pos", "A Rh+", "A (+)", "A_POS"); em lista sem Rh, só o grupo. Sem opção igual, nenhuma corresponde: nunca o Rh oposto
4. **Palavras inteiras** (demais valores): uma parte contém a outra ("Solteiro(a)" e "Solteiro", "4" e "4 portas"); texto de opção com menos de 3 letras não conta
5. **Inicial**: opção de uma letra ("M", "F") igual à primeira letra do valor
6. **Trecho** (último recurso): início de palavra e no mínimo 3 letras ("Fem." e "Feminino"). "Ativa" não corresponde a "Inativa"

Nos níveis por palavras e por trecho vence o texto de tamanho mais próximo ("Mato Grosso" antes de
"Mato Grosso do Sul"). Valores com sigla e nome não chegam ao trecho: sem Paraíba na lista, "Pará"
não é escolhido e vale o `optionPick`.

## Desfazer em select
Desfazer nunca sorteia nem usa a primeira opção: ou o campo volta ao que era, ou entra em `failed` e o popup
informa quantos não foram restaurados (esses mantêm o valor e a etiqueta Preenchido).
- **Nativo e Select2**: guarda as opções escolhidas (índice, `value` e texto) e volta para elas, inclusive placeholder, opção vazia ou desabilitada, nenhuma escolha e seleção múltipla. Espera até 700 ms por opções que voltam a carregar
- **Customizado**: guarda o texto mostrado, o `value` dos inputs internos e as opções com `aria-selected`. Volta clicando na opção com exatamente o texto de antes; na lista com `aria-multiselectable`, só nas que mudaram. Se só o input interno mudou e antes estava vazio, limpa o input
- **Não restaurado**: não havia escolha e não dá para limpar, a opção sumiu ou foi desabilitada, ou o componente não deixa ver o que está escolhido. Nesses casos nenhuma opção é clicada

## Select2 Support
- Detecta `select.select2-hidden-accessible`
- Encontra container via `aria-labelledby` → `select2-*-container`
- Ou sibling anterior `.select2-container` → `select` anterior
- Preenche o `<select>` nativo oculto

## Custom Selects
Seletores: `multi-select`, `[role=combobox]`, `.ui-autocomplete-multiselect`
1. Click no trigger (`input`, `[role=combobox]`, `.ui-autocomplete-multiselect`)
2. Busca opções visíveis: `li[list-select]`, `[role=option]`, `.ui-menu-item`, `.select2-results__option`. Ignora as desabilitadas: `aria-disabled="true"` (na opção ou num ancestral), `disabled` nativo ou classe terminada em `disabled` (`ui-state-disabled`, `Mui-disabled`…)
3. [Correspondência em níveis](#correspondência-da-opção) pelo texto; sem ela, `floor(optionPick × n)`
4. Click na opção → fecha menu (ESC + blur)

## Formatação de Valores (Brasil)
| Tipo | Entrada | Saída (HTML) |
|------|---------|--------------|
| Date | `DD/MM/AAAA` | `YYYY-MM-DD` |
| Month | `DD/MM/AAAA` | `YYYY-MM` |
| Number | `R$ 1.234,56` | `1234.56` |

## Validações
- Elemento deve existir e não estar disabled
- Select aguarda opções (timeout 700ms)
- Select vazio → falha silenciosa
- Custom select sem opções visíveis e habilitadas → falha, sem clicar em nenhuma opção

## Marcação Visual (Highlight/Mark)
- **Highlight**: Outline vermelho 3px temporário (1.4s) + scrollIntoView
- **Mark**: Outline persistente vermelho 3px + offset 2px (com `!important`)
- **Unmark**: Restaura outline original (com prioridade)
- **Batch**: `MARK_ALL_FIELDS` / `UNMARK_ALL_FIELDS` com relatório de falhas

## Floating Controls Sync
- `UPDATE_PAGE_FIELD_CONTROLS`: Recria botões com campos atuais + visibilidade
- `SET_PAGE_FIELD_CONTROLS_VISIBILITY`: Mostra/esconde (checkbox)
- Posicionamento recalculado a cada sync

## Arquivos Relacionados
- `src/scripts/content.js` - fill, fillSelect, fillCustomSelect, mark, highlight, floating controls, handleMessage, installationProbe, dispose
- `src/scripts/generators.js` - generateMappedValue (valores por tipo)
- `src/scripts/messages.js` - ACTIONS (FILL_FIELD, FILL_ALL, CLEAR_PAGE_FIELDS, MARK_*, PAGE_FIELD_FILL_REQUEST, etc.)
- `src/scripts/selector-engine.js` - isCustomSelect, findMatchingOption, normalize, visible, SELECT2_OPTION_SELECTOR