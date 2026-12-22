# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Aba **Acessibilidade**: confere a página com o **axe-core 4.14.1** empacotado (WCAG 2.0, 2.1 e 2.2, níveis A, AA e AAA à escolha, padrão 2.1 AA lembrado; boas práticas marcadas e filtráveis) e com checagens próprias (rótulo só no placeholder, erro solto do campo, campo inválido sem explicação, clicável fora do teclado, cursor de mão sem foco e foco possivelmente invisível). Mostra **o que o leitor de tela diz** (ordem de leitura e do Tab, com nome, papel e estado) pela árvore de acessibilidade do Chrome. Cada problema tem gravidade com ícone e palavra, critério WCAG, como corrigir, Localizar e Copiar seletor. Roda só no clique, avisa quando a página mudou, exporta Markdown, CSV, JSON e HTML, copia resumo e **salva relatórios** (até 20, em `chrome.storage.local`) para abrir, exportar ou excluir depois. No popup, leva ao painel lateral. Nada sai do navegador (ADR 019). Antes de mostrar, salvar, exportar ou copiar, o relatório inteiro passa por uma limpeza única com os valores atuais de todos os campos da página (inclusive ocultos, listas, `aria-valuetext`/`aria-valuenow` e shadow DOM aberto, nas formas em que aparecem): cada ocorrência vira `***`. Texto que a página mostra entra, mesmo quando repete o que foi digitado: confira o relatório antes de compartilhar
- **Permissão nova: `debugger`** (obrigatória, o Chrome não aceita como opcional). A instalação e a atualização mostram "Acessar o back-end do depurador de páginas"; quem já usa o FakeData tem a extensão desativada na atualização até aprovar a permissão. O depurador só conecta durante a análise com o leitor, na aba escolhida, e desconecta ao terminar, em erro, ao parar ou com Cancelar na faixa do Chrome (ADR 019)
- Editar seletores: **Exportar como** e **Copiar como** ganharam **Page Objects Cypress (TypeScript)** e **Selenium (Java)**, depois do Playwright. Cypress: `cypress/support/pages/<Classe>.ts` com um getter `cy.get` por elemento, `visit()` e `preencher(dados)` (`type` com `clear` e sem sequências especiais, valor vazio só limpa; `select`; `check`/`uncheck`; radio) e XPath por um helper sem plugin que mantém o retry do Cypress; fixture em `cypress/fixtures/fixture.json`. Selenium: `src/test/java/pages/<Classe>.java` com `By.cssSelector`/`By.xpath`, `WebDriver` no construtor, `abrir()` e `preencher(Map<String, ?>)` com as chaves do fixture (em `src/test/resources/fixture.json`), só com `selenium-java`. O Java usa literal próprio e comentários sem barra invertida, porque o javac traduz `\uXXXX` antes de ler o código; palavras do Java e métodos de `Object` viram `nome_`. Mesmo fixture e mesmas regras de máscara dos outros formatos (ADR 020)

- Mapear campos: **Preencher todos coerente**. Cada execução gera um registro só e repete CPF, e-mail, senha, telefone e chave Pix nos campos do mesmo tipo; a chave Pix sai do CPF, e-mail ou telefone desse registro. Campos de confirmação ("Confirmar senha", "Repita o e-mail") copiam a origem e mostram a etiqueta **Repete: <campo>**; o Preencher da linha de confirmação copia o valor atual da origem. Nova opção **Mesmo valor em campos do mesmo tipo** (Opções de preenchimento, ligada) e **Valor próprio** por campo, para casos como titular e cônjuge; as duas ficam no mapeamento salvo e perfis antigos continuam com a opção ligada. O preenchimento continua sem seed e sorteia de novo a cada clique; a saída de Gerar dados não mudou

- Gerar dados > **Conferir documento** (recolhível abaixo do botão Gerar, no painel lateral e na aba): cole um CPF, CNPJ (inclusive alfanumérico), CNH, PIS, título de eleitor, Renavam, chassi, placa ou cartão de crédito e veja "Válido como CPF" ou o motivo ("Inválido como CPF: dígito verificador esperado 5", tamanho, caracteres, sequência repetida). O tipo é detectado automaticamente e, quando o dígito fecha em mais de um (ex.: 11 dígitos válidos como CPF, PIS e Renavam), todos são listados; o seletor **Conferir como** força o tipo. RG e inscrição estadual mostram "sem validação de dígito", nunca "válido". **Copiar com máscara** e **Copiar sem máscara** seguem o tipo conferido. Tudo roda só no navegador: sem rede, storage, histórico ou console, com `autocomplete="off"` e o campo limpo ao trocar de painel. A lógica é a função pura `validateDocument(type, raw)` (motivo no enum `VALIDATION_REASONS`) em `domain/document-check.js`, que reaproveita os validadores dos geradores

- Editar seletores: **Exportar como ▾** e **Copiar como ▾** com **Page Object Playwright (TypeScript)**. O botão Exportar todos os seletores virou o menu Exportar como (Seletores em JSON, como antes, ou Page Objects Playwright (TS)) e o Copiar JSON do cartão aberto virou Copiar como (JSON de seletores ou Page Object do mapeamento). O ZIP `fakedata-playwright-<site>-<data local>.zip` traz uma classe por mapeamento em `pages/` (cada estado do mapeamento automático vira uma classe), com um `Locator` por campo, `goto()` e `preencher(dados)` com a API certa de cada elemento (`fill`, `selectOption`, `setChecked`, `check`; XPath com o prefixo `xpath=`), cabeçalho com `formatVersion` e versão da extensão e aviso nos seletores frágeis, mais um `fixture.json` com os valores fixados e um registro gerado com a seed de Gerar dados (sem seed, uma nova é criada e escrita no fixture; mesma seed, mesmo fixture). Senhas, cartões, JWT e chave de API saem mascarados, salvo marcando **Incluir senhas e cartões no fixture**. Seletores e rótulos da página viram literais por `JSON.stringify` e identificadores da allowlist `[A-Za-z_][A-Za-z0-9_]*`, deduplicados e sem palavras reservadas, e comentários sem quebra de linha nem `*/`: um seletor hostil gera arquivo válido e inerte. O menu lembra o último formato. Arquitetura com um adaptador por framework; próximos, nesta ordem: Cypress, Selenium e Robot Framework. Sem rede e sem permissão nova (ADR 020). O Salvar da subaba Campos passa a guardar também `tagName`, `inputType` e `inferredType` de cada campo (só metadados do elemento); em perfis antigos a exportação deduz o elemento pelo fim do locator

- Aparência > **Compartilhar tema**: **Exportar tema** e **Importar tema**, separados da exportação de mapeamentos, para trocar temas entre pessoas. Exportar salva um `.json` pequeno e versionado (`format: "fakedata-theme"`, `version: 1`, nome, tema de base e as quatro cores) com o tema que está na tela (um tema pronto sai como personalizado com as cores dele). Importar recusa, sem mudar o tema atual e com mensagem clara, arquivo malformado, de outra versão, com cor inválida ou acima de 4 KB, e abre a prévia antes de aplicar, com aviso abaixo de 4,5:1 e bloqueio abaixo de 3:1. O tema personalizado ganhou **nome**. Arquivo local, sem rede (ADR 014)

- **Logo da extensão**: símbolo "Seis vira campo" (a face seis de um dado em que os pontos da direita viram campos preenchidos), na paleta Urucum (`#e5560b` com acento `#2a1209`). Ícones de 16, 32, 48 e 128 px no manifest (`icons` e `action.default_icon`; o de 16 ajustado ao pixel, o de 128 com 16 px de respiro), favicon no modo aba e na página de privacidade e o símbolo no lugar do quadrado "FD" do cabeçalho. No cabeçalho ele usa os tokens novos `--logo`, `--logo-on` e `--logo-accent`, acompanha os sete temas e o personalizado com contraste mínimo de 3:1 e fica em uma cor só nos de alto contraste e no Alto Contraste do Windows (ADR 018)

- Endpoints: **clicar numa requisição expande** e mostra método, URL, headers, corpo e o cURL completo (vários itens podem ficar abertos). Na área expandida dá para **editar o cURL** e **Salvar**: a versão editada vale para Copiar cURL, Exportar Postman e Exportar Bruno (collection e ambiente; variáveis novas usadas no cURL, como `{{tenantId}}`, entram no ambiente) e o item ganha a etiqueta **editado**; **Restaurar capturado** volta ao original. O cURL é lido por um parser próprio (`-X`, URL com aspas e escapes de shell, continuações com `\`, `-H`, `--data`/`--data-raw`/`--data-binary`/`-d`, `--form`/`--form-string`, `-u`, `--globoff`, `--compressed`…); cURL inválido mostra o erro e não é aplicado. Valores que parecem credenciais digitados na edição (`Authorization`, `Cookie`, token/senha em query, corpo ou formulário) viram `{{variáveis}}` como na captura, com aviso. As edições ficam só em memória (`chrome.storage.session`) e são apagadas ao exportar ou descartar (ADR 015)

- Editar seletores: botão **Exportar todos os seletores**, que baixa um ZIP (`fakedata-seletores-<site>-<data local>.zip`) com os seletores de todas as páginas salvas do site monitorado, inclusive as criadas pelo mapeamento automático. Um arquivo JSON por mapeamento, com nome legível e seguro derivado do caminho e do nome (ex.: `register-html__cadastro.json`, repetidos ganham `-2`), contendo `selectors` (o mesmo objeto do Copiar JSON, na ordem dos campos) e `meta` (mapeamento, URL, caminho, rótulo e tipo de cada campo, data da exportação e versão da extensão), mais um `index.json` com a lista de páginas e arquivos. Exporta o que está salvo: se o mapeamento aberto tem alterações pendentes, o status avisa. Fica desativado, com dica, quando o site não tem mapeamento salvo. O gerador de ZIP dos exports do Postman e do Bruno foi para `domain/zip.js` e é reaproveitado; nada é enviado para fora

- Mapear campos > **Endpoints**: mapeamento de endpoints da página com exportação de collection para o **Postman** (Collection v2.1) e o **Bruno** (ZIP com a pasta da collection em `.bru`). Clique em Iniciar mapeamento e navegue: as requisições XHR/fetch da origem da página são anotadas (inclusive depois de trocar de página no mesmo site), agrupadas por domínio e sem duplicatas (IDs dinâmicos do path viram `:recursoId`), com botão para copiar o cURL de cada endpoint. Tokens, cookies, `Authorization`, `X-API-Key` e senhas viram variáveis já na captura (padrão) ou podem ser removidos na exportação. Por padrão ignora arquivos estáticos e analytics. As collections trazem `{{baseUrl}}`, testes de status e tempo de resposta e script que guarda o token do login. A captura fica só em memória (`chrome.storage.session`) e é apagada ao exportar; fechar a aba mapeada para a captura e avisa. Sem permissões novas e sem enviar nada para fora (ADR 015)
- Endpoints: a exportação gera também o **ambiente** pronto para importar. **Exportar Postman** passa a baixar um ZIP com a collection (`.postman_collection.json`) e o ambiente (`.postman_environment.json`, importe os dois juntos); **Exportar Bruno** traz `environments/<site>.bru` completo. O ambiente leva o nome do site e tem uma URL base por origem (`baseUrl` para o site, `baseUrl<Host>` para as demais), os IDs do path com o valor capturado (`userId: 42`; a collection passa a usar `{{userId}}`) e as credenciais e o token do login vazios e secretos (Postman `type: "secret"`, Bruno `vars:secret`). No modo Remover, as credenciais capturadas não entram. Toda variável usada na collection existe no ambiente e vice-versa (ADR 015)

- Atributo **`qa-selector`** em todos os elementos interativos e contêineres principais da interface (popup, painel lateral, aba, modais, menus e listas criadas na hora, como campos mapeados, resultado de Gerar dados, histórico, Editar seletores, catálogo de veículos e atalhos) e na página de privacidade, para automação de testes da própria extensão. Valores em kebab-case no formato `<area>-<elemento>-<ação/nome>` (ex.: `generator-button-generate`, `fields-button-fill-all`, `result-field-copy-cpf`); itens repetidos usam um valor base comum mais a chave estável do dado. O atributo é só para testes: não muda comportamento nem visual (ADR 017)

- Aparência: o botão de sol e lua virou o menu **Aparência**, com sete temas (Claro, Escuro, Alto contraste claro, Alto contraste escuro, Sinais para daltonismo, Carbono e Formulário contínuo), cada um com amostra de quatro cores, **Seguir o sistema** (o novo padrão: acompanha claro/escuro e o pedido de mais contraste do sistema), **Tamanho do texto** (Normal, Grande, Maior), **Mais espaço entre linhas e botões** e **Animações** (seguir o sistema ou reduzir). Quem já tinha escolhido Claro ou Escuro continua com a escolha
- Tema **Personalizado**: escolha fundo, texto, ação e marca-texto e veja a prévia ao vivo; o resto é calculado para continuar legível, abaixo de 4,5:1 aparece um aviso com **Ajustar** e abaixo de 3:1 **Salvar tema** fica bloqueado
- Etiquetas **Marcado na página** e **Seletor frágil** com ícone, como Preenchido; em Sinais e no alto contraste os cartões também mudam de forma (faixa listrada, borda tracejada, borda dupla)
- A aparência vale no popup, no painel lateral, na aba, na página de privacidade e na página testada, e é aplicada antes da primeira pintura (sem piscar)

- Mapear campos: **Mapear automaticamente** (menu ⋯). Com a função ativa, o usuário navega pelo site e a extensão salva sozinha os campos e botões de cada tela como mapeamentos comuns (aparecem no select Mapeamento, em Campos e em Editar seletores). Cada caminho da URL tem os seus mapeamentos, com IDs do caminho trocados por `:id` e sem a query string; um caminho pode ter vários estados, criados quando a tela muda bastante (mudanças pequenas entram no estado atual sem duplicar elementos). Uma barra na extensão e uma pílula discreta na página mostram que o mapeamento está ativo, com Pausar/Retomar e Finalizar; a captura continua com o popup fechado e vale só para o site em que foi iniciada. Nada do que é digitado é salvo, nem senhas. Botões guardam só o seletor (tipo "Botão (só seletor)") e nunca são preenchidos, limpos nem clicados. Limites de 100 elementos por estado, 5 estados por caminho e 20 caminhos por site, com aviso. Perfis antigos continuam iguais (ADR 016)

- Gerar dados: campo **Buscar dado** no resultado de Pessoa, Veículo e Empresa. Filtra enquanto você digita os campos cujo nome contém o texto em qualquer posição, sem diferenciar maiúsculas nem acentos ("agencia" encontra Agência). Em Pessoa, abre as seções com resultado e esconde as demais; ao limpar a busca (apagando, no X ou com Esc), as seções voltam como estavam. Sem resultado, mostra "Nenhum dado encontrado para …". O texto continua ao gerar de novo, trocar de tipo ou restaurar do histórico, e o filtro é reaplicado ao novo resultado
- Endereços reais e coerentes em Gerar dados (Pessoa e Empresa) e em Preencher todos: CEP, rua, bairro, cidade, UF e latitude/longitude saem do mesmo lugar. A extensão sorteia um CEP de uma lista local de 84 CEPs conferidos (todas as cidades da lista de UFs) e, ao clicar em Gerar, consulta a BrasilAPI para ter os dados atualizados; sem rede, com a API fora do ar ou com seed, usa os dados guardados na lista. Lotes consultam no máximo 5 CEPs, com 1 s entre chamadas e pausa de 5 min depois de 429/5xx. Enquanto consulta, o botão Gerar mostra que está carregando, sem travar a tela

- Mapear campos > Editar seletores: **lixeira em cada mapeamento** da lista, para excluir sem abrir o cartão. Pede a mesma confirmação do Excluir mapeamento, citando o nome, e remove o mapeamento da lista, do select Mapeamento e da subaba Campos. Não abre nem fecha cartões e leva o foco ao próximo mapeamento; nomes longos (como os do mapeamento automático) terminam em reticências sem empurrar a lixeira

### Security

- Mapeamentos salvos em páginas abertas com usuário e senha na URL (`https://usuario:senha@site`) guardavam essas credenciais no endereço e no identificador, e elas saíam em Exportar mapeamentos, no ZIP de seletores, nos Page Objects e no Copiar como. Agora a URL é salva sem elas, os mapeamentos existentes são limpos ao abrir a extensão (sem perder nenhum) e a importação e as exportações também limpam. Arquivos exportados antes disso podem conter a senha: apague-os e troque a senha se foram compartilhados

### Fixed

- Desfazer preenchimento: select customizado (combobox ARIA, multi-select) ficava com a primeira opção da lista e contava como restaurado. Agora volta à opção de antes; se não havia escolha ou a opção não existe mais, nada é clicado e o campo conta como não restaurado, mantendo a etiqueta Preenchido. O select nativo também deixa de cair em outra opção quando a anterior sumiu, tem texto vazio ou `value` repetido, e a seleção múltipla volta inteira
- Preencher: select de tipo sanguíneo por extenso ou abreviado ("A positivo", "A neg", "A Rh+") ficava com o Rh errado: "A-" virava "A positivo", e os positivos caíam numa opção sorteada. Agora grupo e Rh são comparados juntos, no select nativo e no customizado, e o Rh oposto nunca é escolhido
- Mapear campos: placeholder de formato ou exemplo com letras ("nome@exemplo.com", "dd/mm/aaaa", "AAA-0A00") virava o nome do campo no lugar do `name`, e campos diferentes ficavam com o mesmo nome, inclusive na etiqueta Repete. Agora só o placeholder que descreve o campo ("Digite seu CPF") vem antes do `name`
- Preencher: select nativo podia receber uma opção de um `<optgroup disabled>`. Ela agora fica fora da correspondência e do sorteio; Desfazer continua devolvendo a opção desabilitada que já vinha escolhida pela página
- Editar seletores > **Copiar como**: o aviso dizia "copiado" mesmo quando o navegador recusava a cópia. Agora o texto sai depois do resultado e, na falha, diz "Não foi possível copiar. Tente novamente."
- Mapear campos: com a opção **Valor próprio** na linha, o campo de valor do cartão ficava estreito demais (65 px no popup, 18 px no painel lateral) e, no painel de 361 px com texto Maior, o Preencher saía do cartão. O valor agora tem no mínimo 138 px; quando não cabe tudo em uma linha, Fixar, Valor próprio e Preencher descem para a linha de baixo, conforme a largura do cartão, inclusive nas colunas da aba.
- Exportar tema: o aviso aparecia no clique, mesmo se a pessoa cancelasse o download. Agora o tema é gravado pelo "Salvar como" do navegador: o aviso só aparece depois que o arquivo foi salvo, com o nome escolhido, e cancelar não mostra nada. O aviso anterior some ao exportar ou importar de novo. Sem permissão nova.
- Botões de copiar (campos do resultado, Copiar JSON, Copiar como, Copiar cURL, Conferir documento): dois cliques em menos de 1,2 s deixavam o botão preso no "✓" até recarregar a extensão. Agora cada clique copia, o "✓" fica por 1,2 s a partir do último e o botão volta ao ícone e ao rótulo originais; se a nova cópia falhar, o "✓" anterior some na hora
- Preencher: select de UF só com siglas ficava com a UF errada em parte dos estados ("SP - São Paulo" escolhia PA, porque "pa" está em "paulo"). A opção agora é escolhida em níveis: valor ou texto exato, sigla ou nome de "SP - São Paulo", palavras inteiras e, por último, início de palavra com pelo menos 3 letras. Funciona com opções só com sigla, só com nome, "SP - São Paulo", "São Paulo (SP)" e com `value` numérico (código IBGE), sem confundir Pará, Paraná e Paraíba nem Mato Grosso e Mato Grosso do Sul. A mesma regra vale para o select customizado, e Desfazer volta sempre ao `value` anterior.
- Preencher: o select customizado podia clicar numa opção desabilitada. Opções com `aria-disabled="true"`, `disabled` ou classe de desabilitada (`ui-state-disabled`, `Mui-disabled`…) agora ficam fora da correspondência e do sorteio, como no select nativo; se todas estiverem desabilitadas, nada é clicado e o preenchimento do campo falha.
- Mapear campos: "E-mail secundário" (com hífen) era reconhecido como E-mail e recebia o mesmo endereço do principal no Preencher todos. Agora secundário, alternativo, segundo, adicional e de recuperação (e, em inglês, secondary, second, alternate, alternative, additional, backup e recovery) viram Segundo e-mail, com ou sem hífen no rótulo e no `name`. "Confirme o e-mail" continua sendo a confirmação do principal. Mapeamentos já salvos mantêm o tipo salvo: troque o tipo do campo para corrigir.
- Mapear campos: campo identificado só por `aria-label` aparecia como "input 2" e a confirmação ("Confirme o e-mail") não era reconhecida: ficava sem a etiqueta Repete e recebia outro valor com a opção de mesmo valor desligada. O nome do campo agora segue rótulo visível, `aria-labelledby`, `aria-label`, placeholder e `name` (placeholder só de máscara, como "000.000.000-00", fica depois do `name`), também ao capturar por clique. Seletores e nomes de locator de campos com rótulo, `name` ou placeholder não mudam; o locator genérico `input-2` passa a usar o `aria-label`. Mapeamentos já salvos mantêm o nome salvo.
- Com o tamanho de texto Grande ou Maior, o botão "Preencher todos" não estica mais pela barra inteira na aba e no painel largo: só ocupa a linha nas larguras de até 360 px, onde a barra quebra.
- Preencher: select (nativo ou customizado) sem opção correspondente ao valor gerado era escolhido com `Math.random` no content script, então a opção mudava a cada preenchimento. Agora o popup tira a escolha (`optionPick`, número em [0, 1)) do `random()` do domínio e a envia em `FILL_FIELD` e em cada item de `FILL_ALL` (campo novo e opcional; sem ele, a primeira opção válida).
- Editar seletores: os cartões recolhidos anunciavam `aria-expanded="null"` quando nenhum estava aberto; agora anunciam `false`
- Sete pares de contraste abaixo do mínimo da WCAG nos temas Claro e Escuro: borda do campo marcado e etiqueta Preenchido no Claro, etiqueta Seletor frágil, Excluir no menu e texto de ação no Escuro, e o contorno dos campos de texto nos dois

- A política de privacidade dizia que a extensão não usava APIs externas; agora descreve a consulta de CEP e de municípios na BrasilAPI

- Localizar não destacava campos de páginas que zeram o contorno com `outline: none !important` (ex.: First Name em demo.automationtesting.in)
- Clicar em Localizar duas vezes seguidas deixava o campo marcado para sempre; agora cada clique reinicia o tempo
- A etiqueta "Preenchido" não aparecia nos campos depois de Preencher ou Preencher todos
- O menu Mais ações não tinha Aplicar template e Atalhos de teclado; menus e Selector Edition sem ícones
- Não era possível excluir gerações do histórico em Gerar dados; agora há o botão Excluir ao lado de Restaurar, e excluir a geração que está na tela limpa também o resultado. O histórico guarda só o que for gerado pelo botão Gerar: as gerações automáticas (ao abrir a extensão e ao trocar tipo, UF ou catálogo) não entram mais nele
- Os modais (nome do mapeamento, catálogo de veículos) ficavam por baixo da barra fixa Limpar/Salvar/Preencher todos
- A etiqueta "Preenchido" sumia quando a extensão relia os campos (ao voltar para a aba ou quando a página mudava) e não aparecia ao preencher pelos botões flutuantes
- Gerar dados > Veículo: cadastrar uma marca x modelo fazia a geração sortear só os veículos personalizados; agora sorteia entre as marcas e modelos padrão e os cadastrados, sem repetir modelo, e um modelo cadastrado numa marca padrão (ex.: Toyota Etios) entra junto dos modelos padrão dela. Com seed, a saída muda para quem tem catálogo personalizado (continua a mesma para o mesmo catálogo e seed)
- Limpar durante o Preencher todos não apagava tudo: os campos seguintes eram preenchidos depois da limpeza e a etiqueta "Preenchido" voltava em todos; agora Limpar interrompe o preenchimento e o status diz quais campos não puderam ser limpos

### Changed
- Preencher todos: `generateMappedValue` passou a ser fachada de `buildMappedRecord` + `pickMappedValue`. Campos de texto genérico, checkbox e radio continuam sorteados por campo; a chave Pix gerada pelo Preencher deixou de ser independente do CPF/e-mail/telefone do formulário
- Excluir mapeamento (lixeira e rodapé do Editar seletores e menu ⋯ da subaba Campos) e Excluir seletor pedem confirmação num modal da própria extensão, no lugar do alerta do navegador: título curto, mensagem com o nome, Cancelar (com o foco) e Excluir em vermelho; Esc ou clique fora cancelam e o foco volta para onde estava. Segue o tema e a animação reduzida e cabe no popup, no painel lateral e na aba
- Endpoints: **Exportar Postman**, **Exportar Bruno** e **Descartar** foram para o topo, ao lado de Iniciar mapeamento (mesmos ids e `qa-selector`); no painel estreito a barra quebra linha
- Marcar e Localizar na página testada usam contorno amarelo (marca-texto) com anel escuro no lugar do vermelho, e o botão flutuante de preencher usa a cor de ação do tema escolhido
- Mapear campos: **Mapear automaticamente** saiu do menu ⋯ e virou o botão **Mapear automaticamente** na barra de Campos, ao lado de Escanear, para ficar mais visível. Ao passar o mouse (ou focar com o teclado) aparece um balão explicando o que a função faz; Esc o fecha. Abaixo de 440 px o botão Campo fica só com o ícone e os botões quebram linha quando falta espaço
- A página de privacidade não tem mais botão de tema: segue a aparência escolhida na extensão
- O campo "Endereço", que mostrava só o logradouro, passa a se chamar **Rua** no resultado de Gerar dados (Pessoa e Empresa) e no menu de tipos do mapeamento (Mapear campos > Campos e Editar seletores). Buscar "endereço" ou "logradouro" também encontra a Rua. O formato exportado não muda: JSON, CSV, SQL, XML e o histórico continuam com a chave `Endereço`, e mapeamentos salvos (que guardam o tipo `address`) abrem e preenchem como antes. A seção "Endereço" de Pessoa, "Endereço IP" e "Endereço MAC" continuam com o mesmo nome (ADR 013)
- Gerar dados > Veículo: o modal Cadastrar Marca x Modelo mostra todas as marcas, as padrão da extensão e as personalizadas, em ordem alfabética, recolhidas e com a etiqueta "Padrão" ou "Personalizada"; marcas e modelos padrão são só leitura, e os modelos que o usuário cadastrar numa marca padrão aparecem junto dela e podem ser editados ou excluídos
- Novo atalho padrão de **Marcar todos**: `Alt+Shift+H` no lugar de `Alt+Shift+M`, que abria a MetaMask. Quem nunca mexeu nos atalhos (ou deixou Marcar todos no padrão) passa ao novo automaticamente; quem escolheu outro atalho para Marcar todos no modal continua com ele. `Alt+Shift+D` foi descartado por ser o liga/desliga do Dark Reader. Os demais padrões (S, P, F, L, C) foram conferidos com as listas oficiais do Chrome e do Edge e com extensões populares e mantidos; só o Loom usa `Alt+Shift+L`/`S`/`C` (detalhes em `docs/05-interface-usuario.md`)
- Gerar dados > Pessoa: a seção Identificação agora começa fechada, como as demais; as seções que o usuário abrir continuam abertas
- Textos da interface padronizados em português: subaba "Selector Edition" virou "Editar seletores"; tipos Caixa de seleção, Botão de opção, Chave de API, Agente de usuário (User-Agent) e Endereço MAC; no resultado de Gerar dados, "API key" e "User agent" aparecem como "Chave de API" e "User-Agent" (as chaves do JSON/CSV/SQL/XML exportado não mudam)
- Aba Mapear campos reorganizada: Página e Mapeamento num cartão compacto, com Renomear, Exportar, Importar e Excluir num menu ⋯; barra da lista com a contagem de campos, Escanear, + Campo e um menu ⋯ com as ações raras (Marcar todos, Remapear todos, Desfazer preenchimento, Copiar JSON dos seletores, Opções de preenchimento); Limpar, Salvar e Preencher todos numa barra fixa no rodapé, sempre visível ao rolar a lista
- Identidade visual "Ficha" em toda a extensão (popup, painel, aba, modais e página de privacidade): caneta azul para a ação principal, marca-texto amarelo para campo marcado, vermelho só para excluir e erros, fontes Atkinson Hyperlegible e JetBrains Mono empacotadas (sem rede), cabeçalho compacto, abas sublinhadas, subabas e tipos de dado em controle segmentado e ícones SVG no lugar de emojis
- Na subaba Campos, os créditos e o link de Privacidade ficam dentro da barra fixa, abaixo dos botões, e a barra fica sempre colada no fim da tela (não sobe mais ao chegar no fim da rolagem nem flutua quando há poucos campos)
- Subabas renomeadas: Automático → Campos e Playground → Testar seletor
- Cartões de campo sem botões só de ícone (Marcar, Localizar, Capturar e Preencher com texto), Preencher ao lado do valor e etiquetas de estado (Marcado na página, Seletor frágil)
- Selector Edition: Descartar vira Excluir mapeamento e vai para o rodapé do cartão aberto, longe do Salvar
- Gerar dados: Quantidade e Seed antes do botão Gerar; os quatro downloads num único menu Baixar; resultados de Pessoa agrupados por assunto em blocos recolhíveis
- Mutation testing no CI passa a rodar uma vez por semana (domingo 06:00 UTC) ou manualmente, e não mais a cada push para `main`

### Removed
- Templates de formulário: saem o item "Aplicar template de formulário…" do menu Mais ações, a lista "Template de formulário" e o botão Aplicar do painel Opções de preenchimento e a etiqueta "Seletor do template". Mapeamentos salvos com campos vindos de um template continuam abrindo e preenchendo normalmente; se o campo tiver seletor, ele aparece com a etiqueta "Seletor frágil"

### Added
- Atalhos de teclado com o foco na página testada: o content script reconhece as combinações configuradas no modal (também dentro dos campos da página), impede que cheguem ao site e pede ao FakeData aberto no painel lateral ou numa aba que execute a ação, só se ele estiver monitorando aquela aba. Sem nenhuma janela do FakeData aberta, aparece um aviso curto na página. Nova mensagem `PAGE_SHORTCUT_PRESSED`; `domain/keyboard-shortcuts.js` entra em `web_accessible_resources` para o content script reaproveitar as regras (ADR 011)
- Editar seletores: botão Adicionar seletor, à direita de Copiar JSON, abre um formulário com Nome do campo, Seletor (CSS ou XPath) e Tipo de dado; Inserir só habilita com os três preenchidos, recusa seletor inválido ou já existente no mapeamento e grava o novo campo no mesmo mapeamento, que passa a aparecer na lista do editor e na subaba Campos
- Editar seletores: botão Excluir em cada linha de seletor apaga só aquele campo do mapeamento salvo, após confirmação que cita o campo e o seletor. O campo some da lista do editor, do Copiar JSON e da subaba Campos (se o mapeamento estiver carregado lá) e é desmarcado na página se estava marcado; as edições não salvas das outras linhas continuam na tela. Excluir o último seletor deixa o mapeamento vazio, pronto para Adicionar seletor
- O content script também encontra campos por XPath (seletor que começa com `/` ou `(`) ao preencher, marcar, localizar e limpar
- Modal **Atalhos de teclado** (menu ⋯ da subaba Campos) com atalhos editáveis: clique no atalho e pressione a nova combinação. Exige ao menos Alt, Ctrl ou Shift, recusa atalho já usado por outra ação (avisando qual), Esc cancela e **Restaurar padrões** volta aos originais. A escolha fica em `chrome.storage.local` e vale no popup, no painel lateral e na aba; as dicas dos botões e o atalho ao lado de Marcar todos mostram o atalho escolhido. A lista de atalhos saiu do painel Opções de preenchimento
- Geração de lotes de até 100 registros para Pessoa, Veículo e Empresa, com exportação em JSON e CSV
- Agentic development team structure with specialized agents
- OpenCode configuration with hooks, skills, workflows
- Shared context files (architecture decisions, API contracts, coding standards, testing strategy)
- Memory system for agent persistence
- Comprehensive test setup with Chrome API mocking
- GitHub Actions CI pipeline with coverage validation
- Mutation testing with Stryker (`npm run test:mutation`, score mínimo de 60%) em `selector-engine.js`, `generators.js` e `vehicle-catalog.js`
- Fixtures e helpers compartilhados para testes do popup (`tests/fixtures/` e `tests/helpers/`)
- CI job de mutation testing em pushes para `main` e execução manual

### Removed
- Preenchimento condicional (regras em JSON): saem o item "Preenchimento condicional (JSON)…" do menu Mais ações, o bloco recolhível no painel Opções de preenchimento e a aplicação das regras no Preencher todos, que passa a enviar só os valores gerados ou fixados

### Changed
- Updated vitest.config.js with stricter coverage thresholds (90% lines/functions/statements)
- Improved test setup with comprehensive DOM and Chrome API mocks
- Suíte de testes refatorada: `app.test.js` (83 testes) dividido em 9 arquivos por feature (`app-*.test.js`), totalizando 203 testes em 14 arquivos
- `tests/setup.js` reduzido a ajustes de ambiente jsdom; mocks de Chrome API agora são explícitos por teste
- Testes frágeis/viciados removidos ou reescritos para validar comportamento observável (DOM, storage e payload exato das mensagens)
- Documentação de testes atualizada (`docs/09-estrategia-testes.md`, README, CONTRIBUTING e contextos dos agentes)

### Fixed
- Falsos positivos causados por mocks globais permissivos e por estado de módulo vazando entre testes (ex.: `runtimeContextInvalidated` no `selector-engine`)
- Painel de campos: o bloco de empty state (`#empty-state`) permanecia visível após o escaneamento detectar campos, pois `display: flex` vencia o atributo `hidden`; a regra `.empty-state[hidden]` restaura o comportamento e o bloco agora só aparece quando não há campos mapeados

## [1.0.1] - 2026-01-15

### Added
- Side panel support via Manifest V3 `side_panel` API
- Dedicated tab mode via maximize button
- Vehicle catalog customization (add/edit/remove brands and models)
- Floating fill buttons on page fields
- Keyboard shortcuts (Alt+Shift+S/P/F/L/M)
- Playground sub-tab for CSS selector testing
- Profile system with fixed values
- Legacy profile migration
- Theme support (light/dark) with persistence
- Base URL grouping for multi-subdomain apps

### Changed
- Refactored messaging to use frozen ACTIONS enum
- Improved selector engine with priority-based stable selectors
- Enhanced content script with Select2 and custom select support
- Updated storage schema to group profiles by base URL

### Fixed
- Content script injection race condition
- Floating button positioning on scroll
- Profile loading with fixed values
- SPA navigation detection

## [1.0.0] - 2026-01-10

### Added
- Initial release
- Person, Vehicle, Company data generation
- CPF, CNPJ, VIN validation with check digits
- Field mapping with automatic scan
- Profile save/load/delete/rename
- Fill all / fill individual fields
- Chrome Web Store ready Manifest V3