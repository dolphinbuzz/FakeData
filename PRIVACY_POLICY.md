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

## Permissões

A permissão `sidePanel` é utilizada para exibir o gerador no painel lateral. As permissões de armazenamento e acesso à página ativa permitem salvar os mapeamentos escolhidos e ler metadados de campos para preenchê-los sob comando do usuário. A permissão `scripting` também injeta, só durante o mapeamento de endpoints, o script que observa as requisições da página. A extensão não acessa histórico de navegação, cookies do navegador ou arquivos; cabeçalhos de autenticação vistos no mapeamento de endpoints são mascarados antes de qualquer gravação.

## Serviços de terceiros

A extensão usa um único serviço externo, a [BrasilAPI](https://brasilapi.com.br) (projeto aberto e gratuito), para obter endereços reais e coerentes:

- **Consulta de CEP** (`/api/cep/v2/{cep}`): ao clicar em Gerar (Pessoa ou Empresa) ou em Preencher todos com campos de endereço mapeados, a extensão envia um CEP sorteado de uma lista de CEPs públicos de logradouros embutida na extensão; quando o usuário digita um CEP, é esse CEP que é enviado. Num lote, no máximo 5 CEPs são consultados.
- **Lista de municípios** (`/api/ibge/municipios/v1/{uf}`): ao escolher uma UF, a extensão envia apenas a sigla da UF para sugerir cidades.

Nada além do CEP ou da sigla da UF vai na requisição: nenhum dado gerado, dado de formulário, URL visitada ou identificador do usuário. Como em qualquer requisição pela internet, a BrasilAPI recebe o endereço IP e o cabeçalho padrão do navegador. As respostas ficam guardadas só em memória enquanto a extensão está aberta, e não são gravadas no armazenamento do navegador. Com seed preenchida, a extensão não faz consultas. Se a BrasilAPI estiver fora do ar ou limitar as consultas, a extensão usa os dados guardados na própria lista.

A extensão não utiliza analytics, anúncios, rastreadores ou outros serviços de terceiros. Os domínios de e-mail exibidos são apenas valores fictícios para testes.

## Alterações e contato

Esta política pode ser atualizada para refletir mudanças na extensão ou na legislação aplicável. Dúvidas podem ser encaminhadas pelo [repositório do projeto no GitHub](https://github.com/dolphinbuzz/FakeData).
