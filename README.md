<img src="src/icons/qatools.svg" alt="" width="64" height="64">

# QATools

Kit de ferramentas de QA para Chrome e Microsoft Edge (antes chamado FakeData):

- **Dados de teste**: gera dados fictícios brasileiros de pessoa, empresa e veículo.
- **Formulários**: mapeia e preenche os campos da página e exporta os seletores e Page Objects.
- **Acessibilidade e desempenho**: confere a página nas regras WCAG, mostra o que o leitor de tela diz e mede o carregamento.
- **APIs**: mapeia os endpoints que a página chama e exporta para Postman, Bruno e Swagger.

## Pré-requisitos

- Google Chrome ou Microsoft Edge com suporte a Manifest V3.
- Node.js 22.x e npm para executar os testes locais. As dependências exigem Node.js 18 ou superior.
- Uma página HTTP(S) com um formulário acessível. Páginas internas do navegador, como `chrome://` e `edge://`, não permitem acesso ao content script.

## Instalação da extensão

1. Baixe ou clone este repositório.
2. Abra `chrome://extensions` no Chrome ou `edge://extensions` no Edge.
3. Ative o **Modo do desenvolvedor**.
4. Clique em **Carregar sem compactação**.
5. Selecione a pasta raiz deste projeto, a que contém `manifest.json`.
6. Clique no ícone do QATools para abrir o popup.

A extensão solicita `activeTab`, `scripting`, `storage`, `sidePanel` e `debugger`. Essas permissões permitem ler a aba escolhida, injetar o content script quando necessário, salvar perfis localmente, abrir o painel lateral e, na aba Acessibilidade, ler a árvore de acessibilidade do Chrome (o aviso de instalação diz "Acessar o back-end do depurador de páginas"); na aba Performance, `debugger` só simula rede ou processador lento, quando escolhido. Nenhum dado é enviado para um servidor.

## Modos de abertura

- **Popup:** abre pelo ícone da extensão. Começa em **Mapear campos** e mostra somente a página, os mapeamentos, os campos encontrados, **Escanear** e a barra fixa com **Limpar** e **Preencher todos**.
- **Painel lateral:** use **↗ Lateral** para abrir a extensão ao lado da página. O painel permanece disponível enquanto você navega entre abas.
- **Aba dedicada:** use o botão de expandir no cabeçalho para abrir a interface completa em uma nova aba. Nesse modo ficam disponíveis tanto **Gerar dados** quanto **Mapear campos**.

## Aparência e temas

O botão **Aparência** (meio círculo, no cabeçalho) abre um menu com:

- **Tema**: Seguir o sistema (padrão para quem instala), Claro, Escuro, Alto contraste claro, Alto contraste escuro, Sinais (para daltonismo), Carbono, Formulário contínuo e Personalizado. Cada tema tem uma amostra de quatro cores (fundo, texto, ação e marca-texto). Quem já tinha escolhido Claro ou Escuro no antigo botão de sol e lua continua com a escolha.
- **Seguir o sistema** acompanha o modo claro/escuro do sistema e, quando o sistema pede mais contraste, usa o alto contraste correspondente. O Alto Contraste do Windows (cores forçadas) sempre vence.
- **Tamanho do texto** (Normal, Grande, Maior), **Mais espaço entre linhas e botões** e **Animações** (seguir o sistema ou reduzir).
- **Editar tema personalizado**: escolha fundo, texto, ação e marca-texto; o resto é calculado e ajustado para continuar legível. Abaixo de 4,5:1 o editor avisa e oferece **Ajustar**; abaixo de 3:1 **Salvar tema** fica bloqueado. **Restaurar padrão** volta às cores do tema de base. O editor fica no tema de base e só a prévia muda. O tema pode ter um nome.
- **Compartilhar tema**: **Exportar tema** salva, onde você escolher, um `.json` pequeno (`qatools-tema-<nome>.json`) com o tema que está na tela, para mandar a outra pessoa; um tema pronto sai como personalizado com as cores dele. **Importar tema** lê o arquivo, recusa com mensagem clara o que não for um tema válido (JSON malformado, outra versão do formato, cor inválida, mais de 4 KB) e mostra a prévia antes de aplicar, com as mesmas regras de contraste do personalizado. É separado da exportação de mapeamentos e nada sai da máquina.

Em todos os temas as etiquetas de estado têm ícone e texto (Preenchido, Marcado na página, Seletor frágil). Em Sinais e nos de alto contraste os cartões também mudam de forma: faixa listrada no campo marcado, borda tracejada no seletor frágil e borda dupla no preenchido. A escolha fica em `chrome.storage.local` e vale no popup, no painel lateral, na aba, na página de privacidade e na página testada: a marcação vira um contorno amarelo com anel escuro (4 px no alto contraste) e o botão flutuante usa a cor de ação do tema.

## Gerar dados

1. Abra a aba **Gerar dados** (não necessário no popup compacto).
2. Escolha **Pessoa**, **Veículo** ou **Empresa**.
3. Opcionalmente selecione a UF. A preferência fica salva localmente.
4. Informe a **Quantidade** (de 1 a 100; o padrão é 1) e, se quiser repetir os mesmos dados depois, uma **Seed**. Os dois ficam antes do botão.
5. Clique em **Gerar Pessoa**, **Gerar Veículo** ou **Gerar Empresa**.
6. Copie um campo individualmente. Para lotes, **Copiar JSON** copia todos os registros e o menu **Baixar** exporta o lote completo em JSON, CSV, SQL ou XML.

Pessoa e Empresa usam endereços reais: CEP, rua, bairro, cidade, UF e coordenadas do mesmo lugar, sorteados de uma lista de CEPs conferidos e atualizados pela [BrasilAPI](https://brasilapi.com.br) ao clicar em Gerar (no máximo 5 consultas por lote). Sem rede ou com seed, a extensão usa os dados da própria lista. Um CEP digitado nas opções de Pessoa tem prioridade.

O painel mostra os campos do primeiro registro como amostra. O logradouro aparece como **Rua** (em Pessoa, dentro da seção Endereço, junto de CEP, número, bairro, cidade e estado); nos arquivos exportados e no histórico a coluna continua se chamando `Endereço`. Em Pessoa, os campos ficam agrupados por assunto (Identificação, Contato, Endereço, Documentos, Financeiro, Digital e técnico): todos começam fechados, e um grupo que você abrir continua aberto nas próximas gerações. O campo **Buscar dado**, acima dos campos, filtra pelo nome enquanto você digita (sem diferenciar maiúsculas nem acentos; "ome" mostra Nome, Nome fantasia etc.; "endereço" e "logradouro" também encontram a Rua). Em Pessoa, as seções com resultado abrem e as demais somem; limpar a busca (no X, com Esc ou apagando o texto) devolve as seções como estavam. O texto continua ao gerar de novo ou trocar de tipo, e o filtro vale para o novo resultado. Os arquivos CSV usam UTF-8, cabeçalho e proteção contra fórmulas de planilha.

### Conferir documento

Abaixo do botão Gerar, o recolhível **Conferir documento** valida um documento que você recebeu num bug ou numa planilha, sem recorrer a sites de terceiros. Cole o valor (com ou sem pontuação) e o resultado aparece na hora: "Válido como CPF" ou o motivo, como "Inválido como CPF: dígito verificador esperado 5". O tipo é detectado sozinho (CPF, CNPJ inclusive alfanumérico, CNH, PIS, título de eleitor, Renavam, chassi, placa e cartão); se o dígito fechar em mais de um, todos aparecem, e **Conferir como** escolhe o tipo. RG e inscrição estadual não têm dígito verificador nacional e aparecem como "sem validação de dígito". **Copiar com máscara** e **Copiar sem máscara** usam o tipo conferido. O documento é conferido só no navegador: não é enviado, não vai para o histórico nem para o armazenamento, e o campo é limpo ao trocar de painel.

### Pessoa

Gera nome simples ou composto com dois sobrenomes distintos, CPF, RG, sexo, e-mail, telefone, data de nascimento, filiação, profissão, renda e endereço completo. O CPF pode ser exibido com ou sem pontuação.

### Empresa

Gera razão social, CNPJ, inscrição estadual, data de abertura, e-mail, site, telefone, segmento e endereço. O CNPJ pode ser numérico ou alfanumérico e pode ser exibido com ou sem pontuação.

### Veículo e catálogo personalizado

O resultado inclui marca, modelo, ano, placa, cor, chassi VIN de 17 caracteres com dígito verificador ISO 3779 e UF.

Para cadastrar veículos:

1. Selecione **Veículo**.
2. Clique em **Cadastrar Marca x Modelo**, ao lado do seletor de UF.
3. Informe a marca e o modelo e clique em **Adicionar**.
4. Repita a operação para cadastrar vários modelos da mesma marca.
5. Edite ou exclua marcas e modelos diretamente no modal.

O catálogo é salvo em `chrome.storage.local`. Ao gerar um veículo, a extensão escolhe uma marca e somente um modelo vinculado a ela. O sorteio considera o catálogo padrão e o personalizado juntos: um modelo cadastrado numa marca padrão (ex.: Toyota Etios) entra junto dos modelos padrão dela.

## Mapear e preencher campos

1. Abra **Mapear campos**.
2. Se houver várias páginas HTTP(S) abertas, escolha a **URL completa monitorada** para selecionar a guia específica. O endereço exibido inclui caminho, query string e fragmento; os perfis continuam associados ao host e caminho.
3. Na subaba **Campos**, clique em **Escanear**. A barra da lista mostra quantos campos a página tem.
4. Revise cada campo encontrado, seu tipo e seu seletor CSS.
5. Em cada campo, use **Marcar** para destacar o elemento na página, **Localizar** para rolar a página até ele, **Capturar** para usar o seletor do próximo elemento clicado e **Preencher** para preencher só aquele campo. Um campo marcado ganha a etiqueta amarela *Marcado na página*; um seletor frágil ganha a etiqueta vermelha *Seletor frágil*.
6. Clique em **Preencher todos**, na barra fixa no rodapé. A barra fica sempre visível, mesmo com muitos campos, e também tem **Limpar** e **Salvar**.
7. Clique em **Salvar** para criar um mapeamento ou atualizar o mapeamento selecionado.

Ações menos frequentes ficam no menu **⋯** ao lado de **+ Campo**: **Marcar todos**, **Remapear todos**, **Desfazer preenchimento**, **Copiar JSON dos seletores**, **Opções de preenchimento…** e **Atalhos de teclado**. O painel de opções reúne o intervalo entre campos e o checkbox **Botões flutuantes na página** (marcado por padrão; a escolha fica salva).

O menu **⋯** ao lado do mapeamento tem **Renomear**, **Exportar**, **Importar** e **Excluir mapeamento**.

### Atalhos de teclado

Na interface da extensão, use os atalhos abaixo para executar ações frequentes. Estes são os padrões:

| Atalho | Ação |
| --- | --- |
| `Alt+Shift+S` | Escanear |
| `Alt+Shift+P` | Preencher todos |
| `Alt+Shift+F` | Mostrar ou ocultar botões flutuantes |
| `Alt+Shift+L` | Salvar mapeamento |
| `Alt+Shift+H` | Marcar todos |
| `Alt+Shift+C` | Limpar preenchimentos |

O padrão de **Marcar todos** era `Alt+Shift+M`, que a extensão MetaMask usa para abrir o próprio popup; quem nunca mexeu nos atalhos passa a usar `Alt+Shift+H` automaticamente, e quem já tinha escolhido outro atalho para Marcar todos continua com ele.

Para trocar um atalho (por exemplo, quando ele conflita com o sistema, o navegador ou a página testada), abra **⋯ > Atalhos de teclado** na subaba **Campos**, clique no atalho da ação e pressione a nova combinação. A combinação precisa ter ao menos um modificador (`Alt`, `Ctrl` ou `Shift`) e não pode repetir o atalho de outra ação (o modal avisa qual ação já usa); `Esc` cancela a edição e **Restaurar padrões** volta à tabela acima. A escolha fica salva em `chrome.storage.local` e vale no popup, no painel lateral e na aba; as dicas dos botões passam a mostrar o atalho escolhido.

Os atalhos funcionam com o foco na interface da extensão (exceto dentro de campos de texto, seletores e modais) e também com o foco na página testada, inclusive dentro dos campos dela, desde que o QATools esteja aberto no **painel lateral** ou numa **aba** monitorando aquela página. Na página, só as combinações do QATools são interceptadas; as demais continuam com o site. Se nenhuma janela do QATools estiver aberta, aparece por alguns segundos o aviso "Abra o QATools no painel lateral para usar os atalhos." (o popup fecha sozinho ao clicar na página, por isso não atende). Na página, os atalhos passam a valer depois que a extensão leu a aba pela primeira vez e não funcionam com o foco dentro de iframes.

O scan inclui inputs, selects, textareas e componentes customizados como `multi-select` e `role="combobox"`. Botões e links podem ser capturados na subaba **Testar seletor**, mas não entram no scan geral de preenchimento.

O preenchimento dispara eventos `input` e `change`, processa campos sequencialmente e suporta:

- inputs de texto, número, data e mês;
- selects nativos e Select2;
- radios e checkboxes;
- menus customizados e componentes com opções visíveis.

Cada campo possui um botão de preenchimento no painel. Enquanto o mapeamento está aberto, a página também recebe um botão flutuante junto ao campo correspondente.

### Perfis e valores fixos

Os perfis são agrupados por origem (protocolo, domínio e porta) e identificados por uma URL de página normalizada, sem query string ou fragmento. Uma mesma aplicação pode ter vários perfis nomeados para páginas diferentes.

- Informe um nome ao salvar um novo perfil.
- Com um perfil selecionado, **Salvar** atualiza esse perfil sem criar outro.
- No menu **⋯** do mapeamento, **Renomear mapeamento** altera o nome do perfil e **Excluir mapeamento** remove somente o perfil selecionado.
- Edite o nome, o tipo e o seletor de cada campo antes de salvar.
- O campo **Valor** mostra o último valor enviado.
- Marque **Fixar** para reutilizar um valor literal nos próximos preenchimentos daquele perfil.
- Valores preenchidos são persistidos no perfil mesmo quando não estão fixados.

Na mesma URL, alterações relevantes do DOM atualizam a lista e preservam as edições existentes. Ao mudar de rota, query, fragmento ou página, o estado visual é limpo e um novo scan pode ser executado. Os dados salvos não são apagados automaticamente.

### Mapeamento automático

Para não mapear tela por tela, use o botão **Mapear automaticamente**, ao lado de Escanear, com a página do site aberta e navegue normalmente. A cada tela, a extensão salva os campos e os botões visíveis como mapeamentos comuns, que aparecem no select **Mapeamento**, na subaba Campos e em **Editar seletores**.

- Cada caminho da URL tem os seus mapeamentos. IDs no caminho (números, UUID etc.) viram `:id` e a query string é ignorada, então `/clientes/42` e `/clientes/7?aba=2` são o mesmo caminho.
- Um caminho pode ter vários estados ("estado 1", "estado 2"...): quando a tela muda bastante (por exemplo, a próxima etapa de um formulário), nasce um novo estado; mudanças pequenas entram no estado atual sem duplicar o que já foi salvo.
- Uma barra na extensão e uma pílula discreta no canto inferior esquerdo da página mostram que o mapeamento está ativo, com **Pausar/Retomar** e **Finalizar**. A captura continua com o popup fechado e vale só para o site em que foi iniciada.
- **Nada do que é digitado é salvo** (nem senhas): só seletores e metadados. Botões guardam só o seletor e nunca são preenchidos nem clicados.
- Limites: 100 elementos por estado, 5 estados por caminho e 20 caminhos por site; ao chegar neles, o indicador avisa.

### Subaba Testar seletor

Na subaba **Testar seletor** (antes chamada Playground):

1. Digite um seletor CSS no campo **Verificar seletor CSS**.
2. Consulte inline a quantidade de correspondências.
3. Use o botão de captura para pegar o seletor de um elemento da página.
4. Clique em **Marcar encontrados** ou **Desmarcar encontrados**.

### Subaba Editar seletores

Na subaba **Editar seletores** (antes chamada Selector Edition, ao lado de Testar seletor):

1. Veja todos os mapeamentos salvos, de todos os sites, agrupados por site.
2. Clique em um mapeamento para abrir: no topo ficam **Salvar alterações** e **Copiar como**, depois o **nome do mapeamento** e os campos, cada um com o **seletor CSS** e, ao lado, o **tipo de dado** que será preenchido.
3. Edite o nome, o seletor e/ou o tipo. **Salvar alterações** só habilita quando algo muda.
4. **Excluir mapeamento**, no fim do cartão aberto e longe do Salvar, apaga o mapeamento inteiro depois de confirmar (não precisa ter alterações).
5. **Copiar como ▾** copia o mapeamento salvo como **JSON de seletores** (o mesmo que **Copiar JSON dos seletores** da subaba Campos: `{ "locator": "seletor" }`) ou como Page Object **Playwright (TS)**, **Cypress (TS)** ou **Selenium (Java)** (a classe pronta para colar no projeto de testes). Edições ainda não salvas não entram, e campos sem locator ficam de fora.
6. Use **Marcar**/**Desmarcar**, ao lado do tipo de cada campo, para destacar o elemento na página monitorada, como na subaba Campos. O botão usa o seletor digitado, mesmo antes de salvar, e fica desativado em mapeamentos de outro site.
7. **Exportar como ▾**, no topo da subaba, baixa os mapeamentos salvos do site monitorado. **Seletores em JSON** baixa um ZIP (`qatools-seletores-<site>-<data>.zip`) com os seletores de todas as páginas salvas do site monitorado, inclusive as do mapeamento automático: um JSON por mapeamento (ex.: `register-html__cadastro.json`, com `selectors` igual ao Copiar JSON e `meta` com URL, caminho, tipo de cada campo, data e versão) e um `index.json` listando páginas e arquivos. Vai o que está salvo: edições pendentes não entram, e o status avisa. Sem mapeamento salvo do site, o botão fica desativado. **Page Objects Playwright (TS)**, **Cypress (TS)** e **Selenium (Java)** baixam `qatools-<framework>-<site>-<data>.zip` com uma classe por mapeamento (Playwright em `pages/`, Cypress em `cypress/support/pages/`, Selenium em `src/test/java/pages/`) (cada estado do mapeamento automático vira uma classe), com um `Locator` por campo e o método `preencher(dados)`, e um `fixture.json` com os valores fixados e um registro gerado com a seed de **Gerar dados** (sem seed, a extensão cria uma e a escreve no fixture). Senhas e cartões saem mascarados, a menos que você marque **Incluir senhas e cartões no fixture** no menu. O menu lembra o último formato usado. O próximo framework é o Robot Framework. Formatos completos em `docs/02-mapeamento-campos.md`.

Seletores vazios ou com sintaxe CSS inválida não são salvos. Um seletor editado à mão passa a ter a regra `manual`. Se o mapeamento editado estiver carregado na subaba Campos, ele é atualizado na hora. Como a edição não depende da página aberta, a validação é só de sintaxe: use a subaba Testar seletor para conferir se o seletor encontra o elemento.

### Subaba Endpoints (mapeamento de endpoints)

Na subaba **Endpoints** (painel lateral e aba; o popup fecha ao clicar na página):

1. Escolha a página em **Página** e clique em **Iniciar mapeamento**. Navegue normalmente: as requisições XHR/fetch da origem da página entram na lista, mesmo trocando de página dentro do mesmo site.
2. A lista agrupa por domínio e evita duplicatas: a mesma chamada com IDs diferentes (`/api/users/42` e `/api/users/7`) vira `GET /api/users/:userId ×2`. **cURL** copia o cURL daquele endpoint e **×** tira o endpoint da collection. "corpo cortado" indica corpo acima de 16 KB. **Exportar Postman**, **Exportar Bruno**, **Swagger e HTML ▾** e **Descartar** ficam no topo, ao lado de Iniciar mapeamento.
   - **Clique numa requisição** para expandi-la: aparecem método, URL, headers, corpo e o cURL completo (dá para deixar várias abertas).
   - **Nome e descrição**: preencha e clique em **Salvar**. O mesmo texto vai para o Swagger, as collections e o HTML, e o item ganha a etiqueta **documentado**. O que parece credencial é retirado do texto, mas o reconhecimento não é completo: não escreva segredos nesses campos.
   - **Editar o cURL antes de exportar**: altere o texto e clique em **Salvar**. A versão editada vale para o **cURL** copiado e para as exportações do Postman e do Bruno (inclusive o ambiente: uma variável nova como `{{tenantId}}` entra vazia) e o item ganha a etiqueta **editado**. A edição vale para o endpoint inteiro (todas as chamadas agrupadas nele). **Restaurar capturado** desfaz. Um cURL inválido (sem URL, aspas sem fechar, opção que o QATools não entende, `$VAR`, `@arquivo`) mostra o erro e não é aplicado. Se você digitar um valor que parece credencial (`Authorization: Bearer …`, `Cookie`, token ou senha na query, no corpo ou no formulário), ele vira `{{variável}}` como na captura e um aviso diz qual; escreva `{{nome}}` para usar a sua própria variável. As edições ficam só em memória e são apagadas ao exportar ou descartar.
3. Em **Filtros e credenciais**: por padrão ficam de fora arquivos estáticos (JS, CSS, imagens, fontes) e serviços de métricas/anúncios; marque para incluí-los ou para ver só o domínio da página. Tokens, cookies e senhas são trocados por variáveis (`Bearer {{authToken}}`, `{{cookie}}`, `{{apiKey}}`…) já na captura; ao exportar, escolha mantê-los como variáveis ou removê-los.
4. Clique em **Finalizar** e escolha o formato. **Exportar Postman** e **Exportar Bruno** baixam um ZIP já com o **ambiente** pronto para importar:
   - **Postman**: `.postman_collection.json` (Collection v2.1) e `.postman_environment.json`. Descompacte e, no Postman, use **Import** e selecione (ou arraste) os dois arquivos juntos; depois escolha o ambiente com o nome do site no seletor de ambientes.
   - **Bruno**: a pasta da collection em `.bru`, com `environments/<site>.bru`. Descompacte e use **Open Collection**; o ambiente aparece com o nome do site.

   O ambiente tem uma URL base por origem (`{{baseUrl}}` para o site mapeado e `{{baseUrl<Host>}}` para as outras, ex.: `{{baseUrlApiExemploCom}}`), os IDs do path com o valor capturado (`{{userId}}` = `42`) e, **vazias e marcadas como secretas**, as credenciais (`authToken`, `cookie`, `apiKey`…). Preencha os segredos no Postman/Bruno; o token do login é preenchido sozinho pelo script de pós-resposta. No modo **Remover da collection**, as credenciais capturadas não entram no ambiente. As collections também trazem testes de status e tempo de resposta e, sempre, a documentação: visão geral, pastas e cada endpoint com parâmetros, campos, respostas e autenticação.

   O menu **Swagger e HTML ▾** baixa:
   - **Swagger em YAML** ou **em JSON** (OpenAPI 3.0.3), que o Postman, o Bruno e o Swagger UI importam.
   - **Documentação em HTML**: uma página única, sem script, para abrir no navegador.
   - **Tudo num ZIP**: Postman, Bruno, os dois Swagger e o HTML. Use se quiser mais de um formato, porque exportar apaga a captura.

   Esses documentos são deduzidos do que a página chamou e podem estar incompletos. Das respostas a extensão guarda só os nomes e os tipos dos campos; os exemplos são dados falsos gerados por ela.
5. Depois de exportar (ou em **Descartar**), a captura é apagada da extensão. Fechar a aba mapeada para a captura e mantém a lista para exportar; fechar o navegador apaga tudo.

Limites: 200 requisições por página carregada e 500 por mapeamento. Requisições feitas antes de iniciar, imagens, scripts e cookies que o navegador envia sozinho não aparecem. Detalhes em `docs/11-registro-decisoes.md` (ADR 015 e 021).

Seletores inválidos são sinalizados no próprio campo. O gerador prioriza `id` único, atributos de teste, ARIA/semânticos, `value`, `ng-model`, `name` e `type`; classes e estilos não são usados. Fallbacks estruturais ficam marcados como frágeis. **Copiar JSON dos seletores**, no menu **⋯** da subaba Campos, copia somente os pares `locatorName: selector`.

## Acessibilidade

A aba **Acessibilidade** confere a página aberta com o [axe-core](https://github.com/dequelabs/axe-core) (empacotado na extensão, MPL 2.0) e mostra o que o leitor de tela diz, pela árvore de acessibilidade do Chrome.

- Escolha a página e as **regras**: WCAG 2.0, 2.1 ou 2.2, nível A, AA ou AAA (padrão 2.1 AA). As boas práticas do axe aparecem marcadas como "Boa prática" e podem ser filtradas.
- **Analisar página** só roda no clique. Enquanto lê a árvore, o Chrome mostra a faixa "“QATools” começou a depurar este navegador"; ao terminar a extensão desconecta e a faixa some. **Parar análise** ou **Cancelar** na faixa encerram antes. **Só as regras WCAG, sem o leitor** não usa o depurador.
- Cada problema traz gravidade (ícone e palavra), critério WCAG ou "Boa prática", como corrigir, **Localizar** na página e **Copiar seletor**. Além das regras do axe, o QATools aponta rótulo só no placeholder, mensagem de erro solta do campo, campo inválido sem explicação, clicável fora do teclado e, para conferir, cursor de mão sem foco e foco possivelmente invisível.
- **O que o leitor diz**: ordem de leitura e ordem do Tab, com nome, papel e estado.
- Exporte em Markdown, CSV, JSON ou HTML, copie um resumo ou **salve o relatório** (até 20, só no navegador) para abrir, exportar ou excluir depois.
- Antes de mostrar, salvar, exportar ou copiar, o relatório inteiro é limpo com os valores atuais dos campos da página: cada ocorrência vira `***`. O texto que a página mostra entra, mesmo quando repete o que foi digitado; confira o relatório antes de compartilhar (detalhes em `PRIVACY_POLICY.md`).
- No popup a aba leva ao painel lateral, porque o popup fecha ao clicar na página.

## Performance

A aba **Performance** mede a página aberta com o que o próprio navegador registra, sem biblioteca nem requisição extra.

- **Recarregar e medir** (1, 3, 5 ou 10 vezes, com mediana) recarrega sem usar o cache. **Analisar sem recarregar** usa o carregamento que já aconteceu. Se há algo digitado, a extensão pergunta antes de recarregar.
- Mostra LCP, CLS, INP, FCP e TTFB com as faixas do web.dev, carregamento, tarefas longas, elementos e peso. O INP só aparece depois que você interage com a página.
- **O que mais pesa e o que fazer**: imagem maior que o espaço, CSS e scripts que seguram a tela, scripts pesados ou que travam, saltos de layout, servidor lento e excesso de elementos, com **Localizar na página** e **Copiar seletor**.
- **Simular rede ou celular lento** é opcional e usa o depurador do Chrome só durante a medição. **Parar** devolve a página ao normal a qualquer momento.
- Exporte em Markdown, CSV, JSON ou HTML, copie o resumo, salve até 20 medições e compare duas. Diferença menor que 10% aparece como "quase igual".
- Os números são desta máquina e desta rede. Medição com a página em segundo plano é descartada, e arquivo de outra origem que não informa o tamanho fica fora da soma.

## Armazenamento e privacidade

Perfis, valores fixos, valores usados, catálogo de veículos, preferência de UF e aparência são salvos apenas no armazenamento local do navegador. Documentos colados em **Conferir documento** não são guardados nem enviados. O mapeamento de endpoints fica só em memória (`chrome.storage.session`), com credenciais já mascaradas, e é apagado ao exportar, descartar ou fechar o navegador. A extensão não possui backend nem envia os dados para a internet. Consulte `PRIVACY_POLICY.md` ou o link **Privacidade** no rodapé para detalhes.

## Segurança

- **Zero rede**: a única requisição externa é a consulta de CEP/municípios na BrasilAPI. O mapeamento de endpoints só observa as requisições que a própria página faz e nunca envia nada; a collection sai apenas como arquivo baixado ou cURL copiado.
- **CSP restrita**: `script-src 'self'; object-src 'self'` — sem `unsafe-eval`, sem `unsafe-inline`.
- **Permissões mínimas**: apenas `storage`, `activeTab`, `scripting`, `sidePanel` e `debugger` (este só conecta durante a análise de acessibilidade ou a simulação de rede e celular lento da aba Performance, e desconecta ao terminar).
- **Sanitização de saída**: todo conteúdo do usuário é escapado via `escapeHtml()` antes de ser injetado no DOM (previne XSS).
- **Sem dependências de runtime**: a extensão usa código vanilla JavaScript; todas as dependências npm são apenas de desenvolvimento (vitest, jsdom, ajv, Stryker).
- **Sem segredos hardcoded**: não há chaves, tokens ou credenciais no código-fonte.

Para detalhes sobre dados processados e permissões, consulte `PRIVACY_POLICY.md`.

## Testes e cobertura

Instale as dependências e execute:

```bash
npm ci
npm test
npm run test:coverage
npm run test:mutation
```

`npm test` executa a suíte Vitest (536 testes em 39 arquivos); `npm run lint` roda o ESLint. `npm run test:coverage` gera os relatórios texto e HTML e exige pelo menos 90% de Lines globalmente e nos principais módulos de produção. `npm run test:mutation` executa o Stryker nos módulos puros (`selector-engine.js`, `generators.js` e `vehicle-catalog.js`) e falha se o mutation score ficar abaixo de 60%; o relatório HTML fica em `reports/mutation/`.

Os testes de interface usam o `src/popup.html` real e mocks explícitos das Chrome APIs em `tests/fixtures/`. O CI usa Node.js 22.x, executa `npm ci` e `npm run test:coverage` em cada push e pull request para `main`; em pushes para `main`, também executa o mutation testing. Os relatórios são publicados como artefatos do workflow.

### Automatizar testes da extensão (`qa-selector`)

Botões, campos, abas, menus, modais e listas da interface têm o atributo `qa-selector`, estável e independente de visual e textos. Use-o nos seus testes em vez de classes ou textos:

```js
await page.click("[qa-selector='generator-button-generate']");
const cpf = await page.textContent("[qa-selector='result-field-value-cpf']");
const linhas = page.locator("[qa-selector='fields-item-row']");
await linhas.first().locator("[qa-selector='fields-item-button-fill']").click();
```

Formato `<area>-<elemento>-<ação/nome>` em kebab-case. Itens repetidos têm um valor base comum (`fields-item-row`, `result-field-row`) e, quando há chave estável, controles com a chave (`result-field-copy-cpf`, `shortcuts-modal-button-key-scan`). Convenção completa e tabela das listas em `docs/05-interface-usuario.md` (ADR 017).

## Solução de problemas

### Nenhum campo foi encontrado

Confirme que a aba ativa é uma página `http://` ou `https://`, que o formulário já foi carregado e que você selecionou a URL base correta. Clique em **Escanear** após a aplicação terminar a navegação. Páginas `chrome://`, `edge://`, lojas de extensões, arquivos locais e outras páginas protegidas não podem ser escaneadas.

### A extensão foi recarregada e o preenchimento parou

Recarregue a extensão em `chrome://extensions` ou `edge://extensions` e abra novamente o popup/painel. O próximo scan injeta o content script atualizado quando o navegador permitir. Os perfis salvos permanecem no armazenamento local.

### Um seletor não marca ou não preenche o campo

Use **Localizar** para confirmar se o elemento existe na página atual. Verifique se o seletor é válido e único na subaba Testar seletor. Em aplicações dinâmicas, use **Capturar** ou **Remapear todos** (menu **⋯**) depois que os campos forem renderizados.

### A cobertura falha no CI

Use Node.js 22.x e execute `npm ci` antes dos testes. Rode `npm run test:coverage` localmente e confira o arquivo que ficou abaixo de 90% em Lines. O limiar está configurado em `vitest.config.js`.

## Estrutura do projeto

```text
QATools/
├── .github/
│   └── workflows/ci.yml
├── manifest.json
├── package.json
├── package-lock.json
├── vitest.config.js
├── stryker.config.json
├── PRIVACY_POLICY.md
├── src/
│   ├── popup.html
│   ├── privacy.html
│   ├── scripts/
│   │   ├── app.js
│   │   ├── content.js
│   │   ├── endpoint-recorder.js # captura fetch/XHR no mundo MAIN (mapeamento de endpoints)
│   │   ├── endpoint-collector.js # content script que valida e grava a captura
│   │   ├── generators.js        # barrel da API pública
│   │   ├── generators/          # implementação por domínio
│   │   ├── messages.js
│   │   ├── privacy.js
│   │   ├── theme-boot.js       # aplica a aparência antes da pintura
│   │   ├── selector-engine.js
│   │   ├── data/
│   │   │   ├── estados.js
│   │   │   ├── mapping-types.js
│   │   │   └── vehicle-catalog.js
│   │   ├── domain/
│   │   │   ├── endpoint-capture.js  # mascaramento, filtro, agrupamento e cURL
│   │   │   ├── endpoint-edit.js     # cURL editado: mascaramento e aplicação aos grupos
│   │   │   ├── curl-parser.js       # interpreta o cURL (parseCurl)
│   │   │   ├── endpoint-export.js   # Postman v2.1, Bruno (.bru), ambientes e ZIP
│   │   │   ├── endpoint-shape.js    # estrutura das respostas (nomes e tipos, sem valores)
│   │   │   ├── endpoint-docs.js     # modelo único da documentação dos endpoints
│   │   │   ├── endpoint-parts.js    # partes da URL e pastas por recurso
│   │   │   ├── endpoint-examples.js # exemplos com dados falsos
│   │   │   ├── endpoint-openapi.js  # Swagger (OpenAPI 3.0.3)
│   │   │   ├── endpoint-markdown.js # documentação dentro das collections
│   │   │   ├── endpoint-html.js     # documentação em HTML
│   │   │   ├── yaml.js              # serializador YAML
│   │   │   ├── appearance.js    # aparência salva, migração e Seguir o sistema
│   │   │   ├── contrast.js      # contraste WCAG
│   │   │   ├── custom-theme.js  # tema personalizado
│   │   │   ├── theme-file.js    # arquivo de tema (exportar/importar)
│   │   │   ├── themes.js        # os sete temas e os pares conferidos
│   │   │   ├── field-merge.js
│   │   │   ├── field-value.js
│   │   │   ├── html-utils.js
│   │   │   ├── mapping-audit.js
│   │   │   ├── url-utils.js
│   │   │   ├── vehicle-context.js
│   │   │   └── batch-export.js
│   │   ├── services/
│   │   │   ├── endpoint-mapping-service.js
│   │   │   ├── appearance-repository.js
│   │   │   ├── profiles-repository.js
│   │   │   └── tabs-service.js
│   │   ├── state/
│   │   │   └── app-store.js
│   │   └── ui/
│   │       ├── endpoint-mapping-panel.js
│   │       ├── endpoint-exports.js
│   │       ├── appearance-controller.js
│   │       ├── appearance-menu.js
│   │       ├── custom-theme-editor.js
│   │       ├── theme-transfer.js
│   │       ├── generator-panel.js
│   │       ├── navigation-controls.js
│   │       ├── page-fields-panel.js
│   │       ├── profile-controls.js
│   │       ├── selector-playground.js
│   │       └── vehicle-catalog-panel.js
│   └── styles/
│       ├── themes.css           # única folha com cores fixas
│       ├── popup.css
│       └── privacy.css
└── tests/
    ├── setup.js
    ├── fixtures/
    │   ├── chrome-mock.js
    │   └── dom-factory.js
    ├── helpers/
    │   ├── app-loader.js
    │   └── interaction.js
    ├── app-escaping.test.js
    ├── app-field-actions.test.js
    ├── app-floating-controls.test.js
    ├── app-generator.test.js
    ├── app-store.test.js
    ├── app-empty-state.test.js
    ├── app-lifecycle.test.js
    ├── app-mapping.test.js
    ├── app-panel.test.js
    ├── app-playground.test.js
    ├── app-theme-tabs.test.js
    ├── app-vehicle-catalog.test.js
    ├── app-vehicle-context.test.js
    ├── content.test.js
    ├── field-merge.test.js
    ├── field-value.test.js
    ├── generators.test.js
    ├── html-utils.test.js
    ├── mapping-audit.test.js
    ├── messages.test.js
    ├── profiles-repository.test.js
    ├── selector-engine.test.js
    ├── tabs-service.test.js
    ├── url-utils.test.js
    ├── vehicle-catalog.test.js
    ├── batch-export.test.js
    └── vehicle-context.test.js
```
