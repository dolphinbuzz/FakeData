# Spec: Mapeamento de Campos

## Visão Geral
Sistema de descoberta, inferência e mapeamento de campos de formulário em páginas web. Permite scan automático, edição manual e validação de seletores CSS.

## Sub-abas

### Campos (antes "Automático")
- **Escanear**: Descobre inputs, selects, textareas, custom selects, mesclando com o mapeamento salvo (sem remapear)
- **Revisar campos**: Tipo inferido, seletor CSS, label, status
- **Ações por campo** (todas com texto): Marcar, Localizar, Capturar, Preencher; etiquetas de estado *Marcado na página* e *Seletor frágil*
- **Barra fixa no rodapé**: Limpar (limpa também a página), Salvar, Preencher todos
- **Menu ⋯ (Mais ações)**: Marcar todos, Remapear todos, Desfazer preenchimento, Copiar JSON dos seletores, Opções de preenchimento…, Atalhos de teclado. O **Mapear automaticamente** fica na barra, ao lado de Escanear (ver abaixo)

### Testar seletor (antes "Playground")
- **Verificar seletor CSS**: Conta matches em tempo real
- **Capturar seletor**: clica na página → captura seletor
- **Marcar/Desmarcar encontrados**: Highlight visual dos matches
- **Copiar JSON**: Exporta `locatorName: selector`

### Editar seletores (antes "Selector Edition")
- **Lista**: todos os mapeamentos salvos, de todos os sites, agrupados por site
- **Editar**: ao clicar num mapeamento, cada campo mostra o seletor CSS e, ao lado, o tipo de dado
- **Salvar**: habilita só com alteração (nome, seletor ou tipo); valida a sintaxe CSS; seletor editado passa a ter `selectorRule: "manual"`
- **Excluir mapeamento**: no rodapé do cartão aberto, exclui o mapeamento após confirmação no modal da extensão ("Excluir mapeamento?", com Cancelar e Excluir; Esc ou clique fora cancelam)
- **Lixeira na linha**: à direita de cada mapeamento da lista, mesmo recolhido, exclui sem abrir o cartão. Usa o mesmo modal de confirmação (`Excluir o mapeamento "<nome>"?`) e a mesma exclusão do rodapé: some da lista, do select Mapeamento e da subaba Campos. Não abre nem fecha cartões; um cartão aberto de outro mapeamento continua com as edições não salvas. O foco vai para o próximo mapeamento (ou o anterior; sem nenhum, para a lista). Nomes longos terminam em reticências
- **Copiar como ▾** (antes Copiar JSON): JSON de seletores (`{ locatorName: seletor }` de todo o perfil salvo) ou Page Object Playwright (TS) do mapeamento (veja abaixo)
- **Adicionar seletor**: à direita de Copiar como; abre um formulário com Nome do campo, Seletor (CSS ou XPath começando com `/` ou `(`) e Tipo de dado. Inserir habilita com os três preenchidos, valida a sintaxe, recusa seletor já existente no mapeamento e grava o campo no fim do mesmo mapeamento (`selectorRule: "manual"`). Não exige que o elemento exista na página aberta: use Marcar na nova linha para conferir
- **Excluir seletor**: botão Excluir (lixeira) à direita do rótulo de cada linha; após confirmar no modal ("Excluir seletor?", `Excluir o seletor "#cpf" do campo "CPF"?`), apaga só aquele campo do mapeamento salvo. O mapeamento continua aberto (mesmo vazio, com Adicionar seletor disponível), as edições não salvas das outras linhas continuam na tela e, se o campo estava marcado na página, ele é desmarcado
- **Marcar/Desmarcar**: destaca o elemento na página monitorada, como na subaba Campos
- **Exportar como ▾** (antes Exportar todos os seletores): no topo da subaba, baixa um ZIP com os mapeamentos salvos do site da página monitorada, como seletores em JSON ou Page Objects Playwright com fixture (formatos abaixo)

### Exportar como > Seletores em JSON

Leva de uma vez, para a automação de testes, os seletores de todas as páginas navegadas de uma aplicação. Lógica pura em `domain/selector-export.js` (`buildSelectorExport`), ZIP sem dependências em `domain/zip.js` (o mesmo `createZip` dos exports do Postman e do Bruno, reexportado por `endpoint-export.js`), download por `ui/download.js`. Nada sai da máquina.

- **Escopo**: o site da página monitorada, ou seja, o grupo `fakedata-field-mappings[getBaseUrl(página)]`, com todos os mapeamentos dele: os salvos à mão e os do mapeamento automático (um por estado de tela, ADR 016). Mapeamentos de outros sites listados no editor não entram. Como o grupo usa `getBaseUrl`, subdomínios entram juntos (`demo.automationtesting.in` fica em `https://automationtesting.in`).
- **Botão**: desativado, com a dica ao lado (e no `title`) explicando, quando não há página HTTP(S) monitorada ou quando o site não tem mapeamento salvo. Ativo, a dica diz quantos mapeamentos vão no ZIP.
- **O que vai**: o que está salvo no storage, relido no clique (inclui o que o mapeamento automático gravou com a subaba aberta). **Edições não salvas não entram**: se o mapeamento aberto tem alteração pendente, o ZIP sai mesmo assim e o status avisa para clicar em Salvar alterações e exportar de novo; a edição continua na tela.
- **Status**: `N página(s) de <site> exportada(s) em <arquivo>.`; falha ao ler o storage ou ao gerar/baixar o ZIP mostra uma mensagem de erro, sem quebrar a tela.
- **Nome do ZIP**: `fakedata-seletores-<host do site>-<AAAA-MM-DD>.zip`, com a data **local** (não `toISOString`) e a porta trocada por hífen (`localhost-8080`).
- **Nome de cada arquivo**: `<caminho>__<nome do mapeamento>.json` (ex.: `register-html__cadastro.json`). O caminho é o `autoMap.path` nos automáticos (com `:id` e rota de hash) ou o `pathname` da URL salva; a raiz vira `root` e nome vazio vira `mapeamento`. Cada parte é ASCII minúsculo (acentos removidos), com tudo que não é letra ou dígito virando hífen (nada de `/ \ : * ? " < > |`) e no máximo 50 caracteres. Repetidos ganham `-2`, `-3`… (`index.json` é reservado).

Arquivo de cada mapeamento (campos na mesma ordem do mapeamento):

```json
{
  "selectors": {
    "register-first-name-text": "input[ng-model='FirstName']",
    "register-countries-select": "#countries"
  },
  "meta": {
    "format": "fakedata-selectors",
    "formatVersion": 1,
    "mapping": "Cadastro",
    "mappingId": "https://demo.automationtesting.in/Register.html::1766340000000::k3j9x2",
    "site": "https://automationtesting.in",
    "pageUrl": "https://demo.automationtesting.in/Register.html",
    "path": "/Register.html",
    "autoMap": false,
    "fields": {
      "register-first-name-text": { "label": "First Name", "type": "name" },
      "register-countries-select": { "label": "Countries", "type": "auto" }
    },
    "skippedFields": 0,
    "exportedAt": "2026-12-21T20:40:05.000Z",
    "extensionVersion": "1.0.1"
  }
}
```

- `selectors` é exatamente o objeto do **Copiar JSON** (`automationSelectors` em `domain/mapping-audit.js`, a mesma função por trás de `auditJson`): `{ locatorName: seletor }`, só com campos que têm seletor e locator. Na automação, use `require("./register-html__cadastro.json").selectors`.
- `meta.fields` tem as mesmas chaves de `selectors`, com rótulo e tipo de dado; `skippedFields` conta os campos sem seletor ou sem locator, que ficaram de fora. Nos automáticos, `autoMap: true` e `autoMapState` (número do estado de tela). `exportedAt` é ISO 8601 em UTC.

`index.json`, sempre o primeiro arquivo do ZIP:

```json
{
  "format": "fakedata-selectors",
  "formatVersion": 1,
  "site": "https://automationtesting.in",
  "exportedAt": "2026-12-21T20:40:05.000Z",
  "extensionVersion": "1.0.1",
  "pageCount": 2,
  "pages": [
    { "file": "register-html__cadastro.json", "mapping": "Cadastro", "pageUrl": "https://demo.automationtesting.in/Register.html", "path": "/Register.html", "autoMap": false, "selectorCount": 2 },
    { "file": "webtable-html__automatico-webtable-html-estado-1.json", "mapping": "Automático /WebTable.html · estado 1", "pageUrl": "https://demo.automationtesting.in/WebTable.html", "path": "/WebTable.html", "autoMap": true, "selectorCount": 12 }
  ]
}
```

### Exportar como Page Object (Playwright, Cypress, Selenium) e Copiar como (ADR 020)

Para quem automatiza: em vez de copiar o JSON de seletores e reescrever tudo como código, o FakeData gera o Page Object. Lógica pura em `domain/page-object-export.js` (modelo, identificadores, fixture e arquivos do ZIP), com **um adaptador por framework** (`domain/page-object-playwright.js`) e as regras de literal seguro em `domain/code-literals.js`. O ZIP sai do mesmo `createZip` (`domain/zip.js`) e o download do mesmo `ui/download.js`. Nada sai da máquina e não há permissão nova.

- **Onde**: o botão do topo de Editar seletores virou o menu **Exportar como ▾** (Seletores em JSON, o formato de sempre, ou Page Objects Playwright (TS), Cypress (TS) e Selenium (Java)), e o antigo Copiar JSON do cartão aberto virou **Copiar como ▾** (JSON de seletores ou o Page Object de um desses frameworks, só daquele mapeamento, sem fixture). O último formato usado fica em `chrome.storage.local` (`fakedata-export-format`) e recebe o foco quando qualquer um dos dois menus abre.
- **Ordem dos frameworks** (decisão do usuário): Playwright, depois Cypress, depois Selenium e depois Robot Framework (`FRAMEWORK_ORDER`). Playwright, Cypress e Selenium estão prontos; o Robot Framework ainda não, e não aparece desativado no menu.
- **ZIP** `fakedata-playwright-<host>-<AAAA-MM-DD>.zip`: `pages/<Classe>.ts`, um por mapeamento do site (cada estado do mapeamento automático é um mapeamento e vira uma classe), e `fixture.json` na raiz. Vai o que está salvo, como no JSON: edições pendentes não entram e o status avisa.
- **Classe**: nome do mapeamento em PascalCase + `Page` (`Cadastro de cliente` → `CadastroDeClientePage`; repetidos ganham `2`, `3`…). Um `Locator` por campo com seletor e locator (os mesmos do Copiar JSON), nomeado pelo rótulo em camelCase (`Nome completo` → `nomeCompleto`), `static url`, `goto()` e `preencher(dados)`, tipado por uma interface `<Classe>Dados`. Botões entram só como locator; upload de arquivo entra como locator e um comentário com `setInputFiles`.
- **API certa por elemento**: texto → `fill(String(valor))`; `select` → `selectOption`; caixa de seleção → `setChecked(Boolean(valor))`; botão de opção → `check()` só quando o valor é verdadeiro. XPath (começa com `/` ou `(`) vai para o mesmo `page.locator()` com o prefixo `xpath=`; CSS vai direto.
- **Cabeçalho** de cada arquivo: `formato: fakedata-page-object | formatVersion: 1 | framework: playwright-ts`, `extensionVersion`, data da exportação, mapeamento e página. Seletor frágil (status diferente de estável) ganha o comentário `// Aviso: seletor frágil (regra: …). Sugestão: …` acima do locator.
- **fixture.json**: `format: "fakedata-fixture"`, `formatVersion`, `extensionVersion`, `site`, `exportedAt`, `seed`, `seedSource` e `pages: { <Classe>: { <campo>: valor } }`, com as mesmas chaves do `preencher`. Valor fixado no mapeamento entra como está; os demais são gerados dentro de `withSeed` no domínio, com uma pessoa só para todas as telas (nome, e-mail e CPF batem entre cadastro e login). A seed é a digitada em **Gerar dados** (`seedSource: "generator"`); sem ela, a extensão gera uma (`fd-` + 12 hexadecimais, `seedSource: "random"`) e a escreve no fixture para reproduzir. Mesma seed, mesmos mapeamentos e mesma versão: o mesmo fixture. `<input type="date">` recebe `AAAA-MM-DD`.
- **Mascarado por padrão**: senha (tipo Senha ou `input type=password`), cartão (número, validade, CVV), JWT e chave de API saem como `********`, listados em `masked` com uma nota. A opção **Incluir senhas e cartões no fixture** (item marcável no fim do menu, desmarcada a cada abertura da extensão) inclui os valores.
- **Segurança do código gerado** (seletores, rótulos, URLs e nomes vêm da página e o arquivo roda no CI): strings sempre por `JSON.stringify` (com U+2028/U+2029 escapados), nunca template literal; identificadores só da allowlist `[A-Za-z_][A-Za-z0-9_]*`, com acento removido, deduplicados e com fuga de palavras reservadas de JS/TS e dos membros da classe (`class` → `class_`, `page` → `page_`); comentários sem quebra de linha (nem as Unicode) e sem `*/`. Os testes compilam o TS gerado (oxc do vite e espree), provam que não há template literal e executam a classe contra uma página falsa com seletores hostis.
- **Elemento de cada campo**: pelo `tagName`/`inputType` salvos com o mapeamento; em perfis salvos antes desta versão (sem esses dados), pelo fim do `locatorName` (`-select`, `-checkbox`, `-radio`, `-password`, `-file`, `-submit`…).
- **Limite conhecido**: valor gerado para um `select` pode não existir nas opções da página (o preenchimento da extensão escolhe a opção mais parecida; o Page Object não). Fixe o valor no mapeamento ou ajuste o fixture.

Exemplo (`pages/CadastroPage.ts`, trecho):

```ts
export class CadastroPage {
  static readonly url = "https://demo.automationtesting.in/Register.html";
  readonly page: Page;
  // First Name
  readonly firstName: Locator;
  // Password
  // Aviso: seletor frágil (regra: xpath). Sugestão: Adicione data-testid
  readonly password: Locator;

  constructor(page: Page) {
    this.page = page;
    this.firstName = page.locator("input[ng-model='FirstName']");
    this.password = page.locator("xpath=//input[@type='password'][1]");
  }

  async preencher(dados: CadastroPageDados): Promise<void> {
    if (dados.firstName !== undefined) await this.firstName.fill(String(dados.firstName));
    if (dados.password !== undefined) await this.password.fill(String(dados.password));
  }
}
```

#### Cypress (TypeScript) e Selenium (Java)

Mesmo modelo, mesma seed e o **mesmo `fixture.json`** (as chaves são os identificadores dos campos); muda só o adaptador.

| | Playwright (TS) | Cypress (TS) | Selenium (Java) |
|---|---|---|---|
| Adaptador | `page-object-playwright.js` | `page-object-cypress.js` | `page-object-selenium.js` |
| ZIP | `fakedata-playwright-…zip` | `fakedata-cypress-…zip` | `fakedata-selenium-…zip` |
| Classe | `pages/<Classe>.ts` | `cypress/support/pages/<Classe>.ts` | `src/test/java/pages/<Classe>.java` (`package pages;`, arquivo = classe pública) |
| Fixture | `fixture.json` | `cypress/fixtures/fixture.json` (`cy.fixture("fixture")`) | `src/test/resources/fixture.json` |
| Elemento | `readonly x: Locator` | `get x(): Cypress.Chainable` (`cy.get`) | `public final By x` (`By.cssSelector`/`By.xpath`) |
| Abrir | `goto()` | `visit()` | `abrir()` (`driver.get(URL)`) |
| Texto | `fill(String(v))` | `clear()` e `type(v, { parseSpecialCharSequences: false })`; vazio só limpa | `clear()` e `sendKeys(v)`; vazio ou `null` só limpa |
| `select` | `selectOption` | `select` | `Select.selectByVisibleText`, senão `selectByValue` |
| Caixa de seleção | `setChecked` | `check`/`uncheck` | clica só se `isSelected()` for diferente do pedido |
| Botão de opção | `check()` se verdadeiro | `check()` se verdadeiro | clica se verdadeiro e ainda não marcado |
| XPath | `page.locator("xpath=…")` | helper `fakedataXPath` (sem plugin) | `By.xpath` |

- **Cypress e XPath**: o Cypress não tem XPath nativo e `cy.xpath` depende de plugin. O arquivo traz, só quando o mapeamento tem XPath, a função `fakedataXPath`: `cy.document().should(...)` com `document.evaluate(..., FIRST_ORDERED_NODE_TYPE)`, que o Cypress repete até o elemento aparecer (mesmo retry do `cy.get`), e devolve o elemento como assunto da cadeia. Os valores são digitados como texto literal (`{enter}` não vira tecla).
- **Selenium e os dados**: `preencher(Map<String, ?> dados)`. Chave ausente = campo não mexido. O fixture entra com a biblioteca JSON que o projeto já usa (Jackson, Gson…), sem dependência gerada: `Map<String, Object> dados = (Map) ((Map) fixture.get("pages")).get("CadastroPage")`. Depende só de `selenium-java` (`By`, `WebDriver`, `WebElement`, `Select`). A linguagem fica isolada no adaptador `selenium-java`: outra linguagem do Selenium é outro adaptador.
- **Java e `\uXXXX`**: o javac traduz todo `\uXXXX` do fonte antes de analisá-lo, até em comentários e strings: um rótulo com o texto `\u000a` quebraria um comentário de linha, e `\u002a\u002f` fecharia um de bloco. Por isso o Java usa `javaStringLiteral` (barra invertida dobrada, controles em octal, fora do ASCII em `\uXXXX`; nunca `JSON.stringify`) e `javaComment` (sem barra invertida, sem quebra de linha e sem `*/`). Palavras do Java, métodos de `Object` (`getClass`, `wait`, `notify`…) e membros da classe gerada (`driver`, `abrir`, `fill`…) ganham `_` no fim; nas classes, `By`, `WebDriver`, `Select`, `Map`.
- **Botões de opção do mesmo grupo**: o valor gerado é sempre verdadeiro; com dois radios do mesmo grupo no mapeamento, o último marcado vale. Ajuste o fixture.

**Novo framework**: um arquivo `domain/page-object-<framework>.js` exportando `{ id, label, qaName, directory, fixturePath, fileExtension, reserved, classReserved, renderPage(model, header) }`, registrado em `ADAPTERS` (`page-object-export.js`). O menu monta os itens a partir de `availableExportFormats()`, com `qa-selector` `selector-editor-menuitem-export-<qaName>` e `selector-editor-menuitem-copy-<qaName>`; o texto do item fica em `ui/export-format-menu.js`. O adaptador escreve os literais com as funções de `code-literals.js` da sua linguagem (`stringLiteral`/`sanitizeComment` em JS/TS, `javaStringLiteral`/`javaComment` em Java) e usa a API de XPath do próprio framework (no Robot Framework, o prefixo `xpath:`).

## Inferência de Tipo (33 tipos + `auto`)

| Categoria | Tipos | Heurística |
|-----------|-------|------------|
| Identificação | `name`, `cpf`, `cnpj`, `rg` | name, placeholder, autocomplete, pattern |
| Contato | `email`, `secondaryEmail`, `phone` | type=email/tel, autocomplete, label |
| Endereço | `cep`, `address` (exibido como **Rua**: só o logradouro), `number`, `neighborhood`, `city`, `state` | autocomplete, label, select options (UF); campos chamados endereco, address, logradouro, rua etc. continuam inferidos como `address` |
| Pessoal | `birthDate`, `gender`, `mother`, `father`, `profession`, `income` | label, type=date/month, select options |
| Veículo | `brand`, `model`, `color`, `year`, `plate`, `chassi`, `renavam` | label, placeholder |
| Empresa | `company`, `stateRegistration`, `openingDate`, `segment`, `website` | autocomplete=organization, label |
| UI | `checkbox`, `radio`, `text`, `number` | type attribute |

**E-mail secundário** (`secondaryEmail`): testado antes de `email`, com as palavras de `SECONDARY_EMAIL_KEYWORDS` (`selector-engine.js`): secundário, alternativo, segundo, adicional, (de) recuperação; em inglês, secondary, second, alternate, alternative, additional, backup, recovery. Cada uma vale com "email" e "e-mail". "Confirme o e-mail" continua `email`; "Confirme o e-mail secundário" é `secondaryEmail` e repete o secundário. Perfis salvos mantêm o tipo salvo.

No menu de tipos (Mapear campos > Campos e Editar seletores), `address` aparece como "Rua"; a busca do menu também o encontra por "endereço" e "logradouro" (`TYPE_SEARCH_SYNONYMS` em `data/mapping-types.js`). Os perfis salvos guardam o identificador `address`, não o rótulo, por isso mapeamentos antigos abrem e preenchem como antes, já mostrando "Rua".

Todos os campos gerados nas categorias Pessoa, Veículo e Empresa possuem um tipo correspondente para preenchimento. Para Veículo e Empresa, isso inclui Cor, Inscrição Estadual, Data de abertura e Segmento.

## Nome do Campo (rótulo)
Ordem em `fieldLabel` (`selector-engine.js`), no scan, no mapeamento automático e na captura por clique:
1. Rótulo visível: `<label>` associado ou em volta e texto do irmão anterior, junto do texto de `aria-labelledby` quando existir
2. `aria-labelledby` sozinho
3. `aria-label`
4. Placeholder que descreve o campo ("Digite seu CPF", "Senha")
5. `name`
6. Placeholder só de máscara, formato ou exemplo (`000.000.000-00`, `dd/mm/aaaa`, `nome@exemplo.com`)
7. Tag + posição (`input 2`)

O placeholder descreve o campo quando sobra ao menos uma palavra depois de tirar os formatos e exemplos (`describesField`):
- **Formato ou exemplo**: e-mail e `@usuário`; URL e domínio; letra única ou repetida (`dd/mm/aaaa`, `mm/dd/yyyy`, `hh:mm`, `AAA-0A00`, `XXX`); código com letras e números (`ABC-1234`, `MG-12.345.678`, chassi); moeda e unidade (`R$ 0,00`, `0,00 kg`); e tudo que começa por "Ex.:", "Exemplo", "e.g." ou "Por exemplo"
- **Descrição com formato junto** continua descrição: "Data (dd/mm/aaaa)", "CPF 000.000.000-00", "Placa ABC-1234"
- **Casos ambíguos**: "DDD" é descrição, embora seja letra repetida. Exemplo sem marca ("João da Silva") e formato por extenso ("dia/mês/ano") não têm como ser distinguidos com segurança e contam como descrição

A ordem não afeta a prioridade dos seletores nem a inferência de tipo, que lê todos esses textos. Perfis salvos mantêm o rótulo salvo; para trocar, renomeie o campo no cartão. O `locatorName` vem do escaneamento e só muda onde era genérico, por isso confirmações com `aria-label` de perfis antigos passam a ser reconhecidas mesmo com o nome "input 2".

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
- Contexto: label, `name` ou placeholder sanitizado; sem nenhum deles, `aria-label` + posição (`cadastro-confirme-o-e-mail-2-email`) ou tag + posição (`cadastro-input-2-text`)
- Tipo: inputType ou tagName lowercased

## Observação de Navegação (SPA) — Atualizada A2
- `history.pushState`/`replaceState` interceptados (wrappers restaurados no cleanup)
- `popstate`, `hashchange` listeners (removidos no cleanup)
- `MutationObserver` no body (ignora `data-fakedata-control`)
- Debounce 250ms → notifica `PAGE_CONTENT_CHANGED`
- **Cleanup**: `installNavigationObserver()` retorna função que desconecta observer, remove listeners, restaura `history.pushState`/`replaceState` originais, limpa timer

## Mapeamento automático durante a navegação (ADR 016)

Com a função ativa, o usuário navega normalmente pelo site e a extensão salva sozinha os elementos de cada tela (campos e botões). Cada estado vira um **mapeamento normal** no grupo do site (`fakedata-field-mappings[baseUrl].pages`), que aparece no select Mapeamento, em Campos e em Editar seletores.

- **Iniciar**: botão **Mapear automaticamente** na barra de Campos, ao lado de Escanear (um balão explica a função ao passar o mouse ou focar com o teclado), com a página do site aberta. Vale só para a **origem** (protocolo + host + porta) da página monitorada naquele momento.
- **Indicador**: na extensão, uma barra abaixo da barra de ferramentas ("Mapeando *host* automaticamente", com **Pausar/Retomar** e **Finalizar**); na página, uma pílula discreta no canto inferior esquerdo ("FakeData mapeando · estado N · M elementos") com os mesmos botões. Pausar ou finalizar por um lado reflete no outro (via `storage.onChanged`).
- **Finalizar**: tira o registro do content script e mostra quantos estados e caminhos foram gravados durante a sessão.

### O que é capturado
- Campos: os mesmos do Escanear (inputs, selects, textareas, selects customizados) visíveis e habilitados.
- Botões: `button`, `input[type=submit|button|reset]` e `[role=button]` visíveis, inclusive desabilitados (costumam ser habilitados depois do preenchimento). `[role=button]` em elemento não nativo só entra com seletor estável, para cabeçalhos de grade não virarem cadeias `nth-of-type`. Botões ficam com `kind: "button"` e tipo **Botão (só seletor)** (`dataType: "button"`): aparecem na lista, mas **nunca** são preenchidos, limpos, clicados nem recebem botão flutuante (o content script recusa preencher botões).
- Controles da própria extensão (`[data-fakedata-control]`) são ignorados.
- **Nada digitado é salvo**: cada elemento passa por uma lista de permissão (`sanitizeAutoMapElement`: seletor, rótulo, tipo inferido, tag, `inputType`, obrigatório, regra/status/sugestão do seletor, `locatorName`). No modo automático, o seletor também não usa o atributo `value` de campos de texto (alguns frameworks espelham o valor digitado nesse atributo) nem `aria-labelledby` com ID gerado; `value` continua valendo em checkbox, radio e botões, onde identifica a opção.

### Caminho normalizado (URL dinâmica)
`normalizeRoute(url)` em `domain/auto-map.js`:
- Segmentos que são IDs viram `:id`: número puro, UUID, hexadecimal com 12+ caracteres e dígito (ObjectId), token com 20+ letras e dígitos (ULID etc.). Nomes legíveis (`etapa-2`, `v2`, `Register.html`) ficam.
- Query string e âncora comum são ignoradas; barra final também.
- Rota de SPA por hash (`#/...`, `#!/...`) entra no caminho, normalizada do mesmo jeito: `/#/usuarios/:id`.
- Chave do caminho: `origin + caminho` (ex.: `https://app.com/clientes/:id/editar`).

### Estados no mesmo caminho
Captura com espera de **800 ms** sem mudanças no DOM (`MutationObserver` em `childList`, `subtree` e nos atributos `style`, `class`, `hidden`, `open`, `aria-hidden`, `aria-expanded`, `disabled`; também `popstate`/`hashchange`). A mesma tela (mesmo caminho + mesmos seletores) não é reprocessada. Para cada captura (`applyAutoMapSnapshot`):
1. Escolhe o estado do caminho que já tem mais elementos da tela atual.
2. Nada novo → nada é gravado (voltar a uma tela já vista não cria estado).
3. **Mudança pequena** → os elementos novos entram nesse estado: menos de **3** elementos novos **ou** **80%** ou mais da tela já conhecida.
4. Senão → **novo estado** com tudo o que está visível (mapeamento autossuficiente para preencher aquela tela).

### Limites (com aviso no indicador)
- **100** elementos por estado (os excedentes ficam de fora).
- **5** estados por caminho (a nova tela não é salva).
- **20** caminhos com mapeamento automático por site.
- Falha ao gravar (ex.: cota do `chrome.storage.local`) → aviso no indicador; a próxima mudança tenta de novo.

### Formato salvo (compatível com perfis antigos)
```json
{
  "id": "auto::https://app.com/clientes/:id/editar::2",
  "name": "Automático /clientes/:id/editar · estado 2",
  "pageUrl": "https://app.com/clientes/42/editar",
  "fields": [{ "key": "auto::#cpf", "selector": "#cpf", "label": "CPF", "dataType": "cpf", "kind": "field", "fixed": false, "fixedValue": "" }],
  "audit": [],
  "autoMap": { "route": "https://app.com/clientes/:id/editar", "path": "/clientes/:id/editar", "state": 2, "createdAt": 0, "updatedAt": 0 }
}
```
- Perfis sem `autoMap` continuam casando com a página pela URL normalizada; perfis com `autoMap` casam por qualquer URL do mesmo caminho normalizado (`profileMatchesPage`). Não há migração: o campo é opcional e exportar/importar o preserva.
- Os estados podem ser renomeados, editados e excluídos como qualquer mapeamento. Um novo estado recebe o número seguinte ao maior existente.
- Se o grupo do site ainda estiver no formato antigo (lista), o content script não grava e pede para abrir o FakeData uma vez no site (a migração roda na abertura).

### Sobrevivência à navegação
Ao iniciar, a extensão grava a sessão em `chrome.storage.local` (`fakedata-auto-map`: `{ active, paused, origin, startedAt }`) e registra `content.js` com `chrome.scripting.registerContentScripts` (id `fakedata-auto-map`, `matches: ["<protocolo>://<host>/*"]`, `document_idle`, só frame principal, `persistAcrossSessions: false`). A cada carregamento de página da origem, o content script é injetado, lê a sessão e continua, mesmo com o popup fechado. Navegação SPA não recarrega o content script: o `MutationObserver` segue ativo e a nova rota entra pelo caminho normalizado. Ao abrir a extensão com sessão ativa, o registro é refeito (não sobrevive ao reinício do navegador); com sessão finalizada, um registro que tenha sobrado é removido.

## Arquivos Relacionados
- `src/scripts/selector-engine.js` - Scan, scanAutoMapElements, inferType, selectorFor, captureNextClick, installNavigationObserver (retorna cleanup), normalize, visible, isDynamicId, hasAngularAttributes
- `src/scripts/content.js` - captureNextClick handler, fieldFromTarget, messageListener, installationProbe, dispose
- `src/scripts/messages.js` - ACTIONS (SCAN_FIELDS, CAPTURE_NEXT_CLICK, PAGE_CONTENT_CHANGED, AUTO_MAP_SYNC, etc.)
- `src/scripts/domain/page-object-export.js` - Exportar como Page Object: modelo, identificadores, fixture com seed e arquivos do ZIP; `page-object-playwright.js`, `page-object-cypress.js` e `page-object-selenium.js` (adaptadores) e `code-literals.js` (literais seguros, inclusive o de Java)
- `src/scripts/domain/auto-map.js - Mapeamento automático: normalizeRoute, sanitizeAutoMapElement, applyAutoMapSnapshot, profileMatchesPage, limites
- `src/scripts/ui/auto-map-controls.js` - Iniciar/pausar/finalizar, sessão e registro do content script