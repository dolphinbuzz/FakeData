# Política de Privacidade — FakeData

**Última atualização:** 23 de dezembro de 2026

## Resumo

O FakeData é uma extensão para Google Chrome e Microsoft Edge que gera dados fictícios para testes de QA. A extensão funciona localmente no navegador. A única comunicação externa é a consulta de endereços na BrasilAPI, descrita abaixo; nenhum dado pessoal, dado de formulário ou dado de navegação é enviado.

## Dados processados

Nomes, documentos, e-mails, telefones e informações de empresas ou veículos são gerados aleatoriamente no dispositivo do usuário. Esses dados são fictícios, não representam pessoas ou organizações reais e não são enviados para servidores externos.

Documentos informados em **Conferir documento** (aba Gerar dados) para validação ou para pôr e tirar a máscara, que podem ser documentos reais, são processados só no dispositivo do usuário: não são armazenados (nem em `chrome.storage`, nem no histórico de gerações), não são enviados para nenhum servidor e não são registrados no console. O campo é limpo ao trocar de painel e ao fechar a extensão; o valor só sai da extensão quando o usuário clica em copiar, para a área de transferência.

Quando o usuário solicita o mapeamento de um formulário, a extensão lê apenas os metadados dos campos editáveis da página ativa (como label, `name`, placeholder e seletor CSS). O recurso de captura por alvo observa apenas o próximo clique solicitado pelo usuário para identificar o elemento escolhido. O painel lateral pode observar alterações de navegação e estrutura da página para limpar a lista exibida quando a aplicação muda de aba; essa observação não armazena o conteúdo da página. Os seletores, tipos, nomes de páginas e valores fixados escolhidos pelo usuário podem ser salvos em `chrome.storage.local`, agrupados pela origem da aplicação e associados às URLs das páginas, para reutilização posterior. A aparência escolhida (tema, nome e cores do tema personalizado, tamanho do texto, espaçamento e animações) também fica em `chrome.storage.local`, com uma cópia no armazenamento local da própria extensão para aplicar o tema sem atraso; o content script lê essa escolha para pintar a marcação e o botão flutuante na página, sem enviá-la a lugar nenhum. Valores já preenchidos nos formulários não são coletados nem armazenados automaticamente; apenas valores literais explicitamente informados como fixos são armazenados.
O **mapeamento automático** só funciona quando o usuário o inicia e vale apenas para a origem (site) em que foi iniciado. Enquanto ativo e não pausado, a extensão observa as mudanças na estrutura das páginas desse site e salva em `chrome.storage.local`, do mesmo jeito que o mapeamento manual, os seletores e metadados dos campos e botões visíveis (rótulo, tipo, `name`, regra do seletor) e o caminho da URL, com IDs trocados por `:id` e sem a query string. Nada do que é digitado é lido ou salvo (nem senhas), e o atributo `value` de campos de texto não é usado nos seletores. Um indicador fica visível na página durante todo o mapeamento, com botões para pausar e finalizar; o estado da sessão (ativo, pausado, origem e horário de início) também fica em `chrome.storage.local`. Nada disso é enviado para fora do navegador.
O verificador de seletor CSS consulta apenas a quantidade de elementos correspondentes na página ativa quando solicitado pelo usuário; essa contagem não é armazenada.
O relatório de auditoria contém apenas metadados dos elementos interativos, seletores e sugestões de atributos estáveis. Ele pode ser copiado/baixado pelo usuário e salvo localmente junto ao perfil, sem enviar dados para servidores externos.

### Mapeamento de endpoints

Somente quando o usuário clica em **Iniciar mapeamento**, a extensão observa as requisições XHR/fetch que a própria página faz na origem escolhida (inclusive ao navegar entre páginas do mesmo site), até o usuário finalizar, exportar, descartar ou fechar a aba. São anotados método, URL, cabeçalhos definidos pela página, corpo da requisição (até 16 KB), status, tempo de resposta e a **estrutura** da resposta em JSON (nomes e tipos dos campos), nunca os valores. Nomes de campo que parecem um dado, como CPF, e-mail ou identificador, não são guardados; um nome próprio, apelido ou código curto usado como nome de campo pode não ser reconhecido. Antes de gravar, os valores de `Authorization`, `Cookie`, `Set-Cookie`, `X-API-Key`, demais cabeçalhos de autenticação e campos de senha/token na URL ou no corpo são trocados por variáveis como `{{authToken}}`: o valor real não é guardado. A captura fica só na memória do navegador (`chrome.storage.session`, apagado ao fechar o navegador), nunca em `chrome.storage.local`, e é apagada ao exportar ou descartar. O mesmo vale para as edições de cURL, o nome e a descrição feitos pelo usuário antes de exportar: ficam só nessa memória, já com credenciais digitadas trocadas por variáveis, e são apagadas junto com a captura. No nome e na descrição, o que parece credencial é retirado do texto; o reconhecimento não é completo, então não escreva segredos nesses campos. Uma credencial reconhecida no caminho da URL (por exemplo, um link de redefinição de senha) vira variável; identificadores e códigos que não parecem credencial ficam no caminho e no ambiente da collection como a página enviou. Nada é enviado para servidores: a collection sai apenas como arquivo baixado pelo usuário (Postman, Bruno, Swagger ou HTML) ou como cURL copiado para a área de transferência. Corpos de requisição podem conter dados que a página enviou (por exemplo, dados digitados em formulários); confira o arquivo antes de compartilhá-lo.

### Análise de acessibilidade

Somente quando o usuário clica em analisar na aba Acessibilidade, a extensão injeta o axe-core (empacotado na própria extensão) na página escolhida e lê a estrutura dela (o DOM): textos, nomes de botões e campos, atributos de acessibilidade, títulos, imagens, cores e a ordem do Tab. Na análise com o leitor, a extensão usa o depurador do Chrome (permissão `debugger`) só nessa aba e só enquanto lê a árvore de acessibilidade e o DOM; ao terminar, em erro, ao parar ou quando o usuário clica em Cancelar na faixa do Chrome, desconecta.

**O que entra no relatório**, exatamente:

- título da página e URL sem query string, fragmento nem usuário e senha;
- o texto que a página mostra, como ela mostra, inclusive quando ele repete o que foi digitado, em qualquer formato (por exemplo, "Olá, Maria", um resumo do pedido ou um CPF reformatado pela página); o texto de áreas de texto livre (`contenteditable`); o valor que componentes próprios da página mostram como texto; e o texto das opções de listas;
- o que o leitor de tela anuncia: nome, papel e estados, como marcado, selecionado, obrigatório, inválido e expandido;
- seletores, regra, gravidade e trechos de HTML dos elementos com problema (até 400 caracteres cada);
- a ordem de leitura e a ordem do Tab.

**O que é mascarado**: no começo e de novo no fim da análise, a extensão lê o valor atual dos campos da página: `input` (inclusive ocultos, como tokens, e os escondidos com `display:none`, `hidden` ou `aria-hidden`; não botões, caixas de seleção e botões de opção, cujo valor é definido pelo site), `textarea`, o texto e o valor das opções escolhidas em `select`, `aria-valuetext` e `aria-valuenow`, `meter` e `progress`, e campos dentro de shadow DOM aberto. Antes de mostrar, salvar, exportar ou copiar, procura esses valores no relatório inteiro e troca cada ocorrência por `***`, sem diferenciar maiúsculas, com qualquer sequência de espaços e também nas formas em que costumam aparecer: número como digitado, arredondado ou em notação científica, com separadores de milhar e decimais; CPF, CNPJ, telefone e CEP com e sem pontuação; datas e horas no formato do navegador; Unicode composto e decomposto; codificado em URL; escapado no HTML. Trechos e rótulos são limpos antes de serem cortados no tamanho máximo. Valores de até 3 caracteres só são trocados quando aparecem como palavra inteira. Quando o nome anunciado viria de um rótulo ou referência com um campo dentro, ele é refeito sem o campo. Um seletor com atributo igual a um valor é recalculado sem esse atributo (o seletor em si não é mascarado, para o Localizar continuar funcionando). Nos trechos de HTML, o atributo `value` vira `***`, o conteúdo de `textarea` é apagado, os atributos que costumam espelhar o valor (`data-value`, `aria-valuetext`, `aria-valuenow`, `ng-reflect-*`) viram `***`, campos só mantêm atributos de uma lista fixa, `selected`, `checked` e atributos de evento (`on…`) saem, links `javascript:` perdem o código, links, imagens e formulários ficam sem query string nem fragmento e `srcdoc` fica vazio. A senha não revela nem o tamanho. A lista de valores lidos fica só na memória durante a análise (vai do script da página para a extensão numa mensagem interna do navegador) e é descartada assim que o relatório é limpo: não vai para o relatório, para o armazenamento nem para log. As mensagens geradas pelo axe-core não são usadas.

**Limites**: a procura compara textos. Um valor que a página transforma de um jeito que a extensão não prevê (abreviado, traduzido, com outra máscara ou só em parte) pode continuar no relatório, e uma palavra igual a um valor digitado também vira *** onde aparecer. Campos dentro de iframes e de shadow DOM fechado não são lidos: se o leitor anunciar o valor deles, ele aparece no relatório. Há um teto de campos e de tamanho dos valores (20.000 campos, 20.000 caracteres por valor): numa página que passa dele, a limpeza fica incompleta e a extensão avisa na tela, ao salvar, ao exportar e no próprio relatório. **Confira o relatório antes de compartilhar.**

O resultado fica só na tela até o usuário exportar ou **salvar o relatório**; ao salvar, a extensão avisa na tela o que o relatório guarda. Um relatório salvo fica em `chrome.storage.local`, só neste navegador. São no máximo 20 relatórios (até 4 MB somados), que o usuário pode excluir a qualquer momento. Nada disso é enviado para servidores; as exportações (Markdown, CSV, JSON, HTML) saem apenas como arquivo baixado ou texto copiado pelo usuário, e podem conter textos da página analisada.

### Medição de performance

Somente quando o usuário clica em **Recarregar e medir** ou em **Analisar sem recarregar** na aba Performance, a extensão lê, na página escolhida, os tempos que o próprio navegador registra: quando o conteúdo apareceu, quanto a tela pulou, a demora para reagir a cliques, tarefas longas e a lista de arquivos carregados. A coleta roda separada dos scripts da página e é retirada no fim, em erro, ao parar e ao fechar o painel; enquanto o resultado está na tela, continua só a leitura da duração dos cliques e teclas (nunca qual tecla nem em que campo). Recarregar é a única ação feita na página, e a extensão avisa antes quando há algo digitado: para isso confere, dentro da página, se algum campo mudou, e recebe só sim ou não. Nenhuma requisição é feita além da recarga da própria página.

**O que entra na medição**, exatamente:

- números: tempos, tamanhos, quantidades, tamanho da janela e dimensões das imagens;
- o endereço da página e dos arquivos, sem query string, fragmento, usuário e senha; `data:` e `blob:` ficam só com o tipo;
- o tipo (tag) e o seletor do maior conteúdo, da imagem, do elemento que se moveu e do bloco com mais elementos.

**O que não entra**: título, textos e trechos de HTML da página, nem o que foi digitado.

**O que é trocado nos endereços**: pedaços do caminho e subdomínios que parecem dado (e-mail, CPF, CNPJ, telefone, números, UUID, id longo, token) e o que vem depois de pastas como `clientes` ou `token` viram `:id` ou `*`. A extensão também lê, só na memória da página, o valor atual dos campos, para trocar trechos do endereço e descartar seletores que repitam esses valores; esses valores não saem da página. Um seletor só usa `id` ou atributo de teste com cara de nome escrito pela equipe; na dúvida, usa o caminho por tags.

**Limites**: um nome de pessoa escrito no endereço, num nome de arquivo ou num `id`, fora desses padrões e que não esteja em nenhum campo, não é reconhecido e continua. **Confira antes de compartilhar.**

A **simulação de rede ou processador lento** só liga quando o usuário a escolhe. Ela usa o depurador do Chrome (permissão `debugger`) só nessa aba e só durante a medição; o Chrome mostra a faixa de aviso, e a simulação é desfeita no fim, em erro, ao parar, ao fechar o painel e quando o usuário clica em Cancelar na faixa.

O resultado fica só na tela até o usuário exportar ou **salvar**. Uma medição salva fica em `chrome.storage.local`, só neste navegador, no máximo 20 (até 1 MB somado), que o usuário pode apagar a qualquer momento. Nada é enviado para servidores: as exportações (Markdown, CSV, JSON, HTML) saem como arquivo baixado, e o resumo como texto copiado.

## Permissões

A permissão `sidePanel` é utilizada para exibir o gerador no painel lateral. As permissões de armazenamento e acesso à página ativa permitem salvar os mapeamentos escolhidos e ler metadados de campos para preenchê-los sob comando do usuário. A permissão `scripting` também injeta, só durante o mapeamento de endpoints, o script que observa as requisições da página, e, só na análise de acessibilidade, o axe-core, e, só durante a medição de performance, a coleta dos tempos. A permissão `debugger` lê a árvore de acessibilidade da aba escolhida durante a análise com o leitor e é desconectada logo em seguida; na aba Performance, só simula rede ou processador lento, quando o usuário escolhe; enquanto está conectada, o Chrome mostra uma faixa de aviso no topo da página. A extensão não acessa histórico de navegação, cookies do navegador ou arquivos; cabeçalhos de autenticação vistos no mapeamento de endpoints são mascarados antes de qualquer gravação.

## Serviços de terceiros

A extensão usa um único serviço externo, a [BrasilAPI](https://brasilapi.com.br) (projeto aberto e gratuito), para obter endereços reais e coerentes:

- **Consulta de CEP** (`/api/cep/v2/{cep}`): ao clicar em Gerar (Pessoa ou Empresa) ou em Preencher todos com campos de endereço mapeados, a extensão envia um CEP sorteado de uma lista de CEPs públicos de logradouros embutida na extensão; quando o usuário digita um CEP, é esse CEP que é enviado. Num lote, no máximo 5 CEPs são consultados.
- **Lista de municípios** (`/api/ibge/municipios/v1/{uf}`): ao escolher uma UF, a extensão envia apenas a sigla da UF para sugerir cidades.

Nada além do CEP ou da sigla da UF vai na requisição: nenhum dado gerado, dado de formulário, URL visitada ou identificador do usuário. Como em qualquer requisição pela internet, a BrasilAPI recebe o endereço IP e o cabeçalho padrão do navegador. As respostas ficam guardadas só em memória enquanto a extensão está aberta, e não são gravadas no armazenamento do navegador. Com seed preenchida, a extensão não faz consultas. Se a BrasilAPI estiver fora do ar ou limitar as consultas, a extensão usa os dados guardados na própria lista.

A extensão não utiliza analytics, anúncios, rastreadores ou outros serviços de terceiros. Os domínios de e-mail exibidos são apenas valores fictícios para testes.

## Alterações e contato

Esta política pode ser atualizada para refletir mudanças na extensão ou na legislação aplicável. Dúvidas podem ser encaminhadas pelo [repositório do projeto no GitHub](https://github.com/dolphinbuzz/FakeData).
