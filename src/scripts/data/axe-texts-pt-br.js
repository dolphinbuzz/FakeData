// Textos pt-BR fixos do axe v4.14.1, tirados de axe-core/locales/pt_BR.json.
// Derivado do axe-core e distribuído sob a MPL 2.0 (src/vendor/axe-core/LICENSE).
// Só entram textos sem template: nada aqui é compilado. Não edite: rode npm run vendor:axe.
export const AXE_RULE_TEXTS_PT = Object.freeze({
  "accesskeys": {
    "help": "O valor do atributo 'accesskey' deve ser único",
    "description": "Certifique-se de que cada valor do atributo 'acesskey' é único"
  },
  "area-alt": {
    "help": "Elementos <area> ativos devem ter um texto alternativo",
    "description": "Certifique-se de que elementos <area> de mapas de imagem tenham um texto alternativo"
  },
  "aria-allowed-attr": {
    "help": "Os elementos devem usar apenas atributos ARIA permitidos",
    "description": "Certifique-se de que os atributos ARIA são permitidos para a função de um elemento"
  },
  "aria-allowed-role": {
    "help": "A função ARIA deve ser apropriada para o elemento",
    "description": "Certifique-se de que o atributo 'role' tem um valor apropriado para o elemento"
  },
  "aria-command-name": {
    "help": "Comandos ARIA devem ter um nome acessível",
    "description": "Certifique-se de que cada botão, link e item de menu ARIA tenha um nome acessível"
  },
  "aria-dialog-name": {
    "help": "Nós de diálogo e diálogo de alerta ARIA devem ter um nome acessível",
    "description": "Certifique-se de que cada nó de diálogo e diálogo de alerta ARIA tenha um nome acessível"
  },
  "aria-hidden-body": {
    "help": "aria-hidden='true' não deve estar presente no elemento <body>",
    "description": "Certifique-se de que aria-hidden='true' não está presente no elemento <body>."
  },
  "aria-hidden-focus": {
    "help": "Elementos ocultados através de ARIA não devem conter elementos focalizáveis",
    "description": "Certifique-se de que elementos com aria-hidden não contenham elementos focalizáveis"
  },
  "aria-input-field-name": {
    "help": "Campos de entrada ARIA tenham um nome acessível",
    "description": "Certifique-se de que cada campo de entrada ARIA tenha um nome acessível"
  },
  "aria-meter-name": {
    "help": "Nós de medição ARIA devem ter um nome acessível",
    "description": "Certifique-se de que cada nó de medição ARIA tenha um nome acessível"
  },
  "aria-progressbar-name": {
    "help": "Nós de barra de progresso ARIA devem ter um nome acessível",
    "description": "Certifique-se de que cada nó de barra de progresso ARIA tenha um nome acessível"
  },
  "aria-required-attr": {
    "help": "Os atributos ARIA necessários devem ser fornecidos",
    "description": "Certifique-se de que elementos com funções ARIA tenham todos os atributos ARIA necessários"
  },
  "aria-required-children": {
    "help": "Certas funções ARIA devem conter filhos específicos",
    "description": "Certifique-se de que elementos com uma função ARIA que requer funções filhas as contenham"
  },
  "aria-required-parent": {
    "help": "Certas funções ARIA devem estar contidas em pais específicos",
    "description": "Certifique-se de que elementos com uma função ARIA que requer funções pais estejam contidas nestas"
  },
  "aria-roledescription": {
    "help": "Use 'aria-roledescription' em elementos com função semântica",
    "description": "Certifique-se de que 'aria-roledescription' somente é utilizado em elementos com uma função implícita ou explícita"
  },
  "aria-roles": {
    "help": "Os ARIA 'roles' utilizados devem ter valores válidos",
    "description": "Certifique-se de que todos os elementos com um atributo 'role' utilizem um valor válido"
  },
  "aria-text": {
    "help": "\"role=text\" não deve ter descendentes focalizáveis",
    "description": "Certifique-se de que \"role=text\" é usado em elementos sem descendentes focalizáveis"
  },
  "aria-toggle-field-name": {
    "help": "Botões de alternância ARIA tenham um nome acessível",
    "description": "Certifique-se de que cada botão de alternância ARIA tenha um nome acessível"
  },
  "aria-tooltip-name": {
    "help": "Nós de dica de tela ARIA devem ter um nome acessível",
    "description": "Certifique-se de que cada nó de dica de tela ARIA tenha um nome acessível"
  },
  "aria-treeitem-name": {
    "help": "Nós de 'treeitem' ARIA devem ter um nome acessível",
    "description": "Certifique-se de que cada nó de 'treeitem' ARIA deve ter um nome acessível"
  },
  "aria-valid-attr": {
    "help": "Atributos ARIA devem ter nomes válidos",
    "description": "Certifique-se de que atributos que se iniciem com aria- são atributos ARIA válidos"
  },
  "aria-valid-attr-value": {
    "help": "Atributos ARIA devem ter valores válidos",
    "description": "Certifique-se de que cada atributo ARIA tenha um valor válido"
  },
  "audio-caption": {
    "help": "Elementos <audio> devem ter uma trilha de legenda",
    "description": "Certifique-se de que elementos <audio> tenham legendas"
  },
  "autocomplete-valid": {
    "help": "Atributo 'autocomplete' deve ser usado corretamente",
    "description": "Certifique-se de que o atributo 'autocomplete' esteja correto e adequado para o campo de formulário"
  },
  "avoid-inline-spacing": {
    "help": "O espaçamento de texto 'inline' deve ser ajustável com folhas de estilo personalizadas",
    "description": "Certifique-se de que o espaçamento de texto definido via atributos de estilo pode ser ajustado com folhas de estilo personalizadas"
  },
  "blink": {
    "help": "Elementos <blink> foram descontinuados e não devem ser utilizados",
    "description": "Certifique-se de que elementos <blink> não são utilizados"
  },
  "button-name": {
    "help": "Botões devem ter texto discernível",
    "description": "Certifique-se de que botões tenham texto discernível"
  },
  "bypass": {
    "help": "A página deve ter meios para ignorar blocos repetidos",
    "description": "Certifique-se de que cada página tenha ao menos um mecanismo para o usuário ignorar a navegação e ir direto ao conteúdo"
  },
  "color-contrast": {
    "help": "Os elementos devem ter contraste de cor suficiente",
    "description": "Certifique-se de que o contraste entre as cores de primeiro plano e de fundo atenda aos limites de relação de contraste WCAG 2 AA"
  },
  "color-contrast-enhanced": {
    "help": "Os elementos devem ter contraste de cor suficiente",
    "description": "Certifique-se de que o contraste entre as cores de primeiro plano e de fundo atenda aos limites de relação de contraste WCAG 2 AAA"
  },
  "css-orientation-lock": {
    "help": "CSS Media queries não são usadas para bloquear a orientação de tela",
    "description": "Certifique-se de que o conteúdo não está bloqueado para nenhuma orientação de tela específica, e que o mesmo seja operável em todas as orientações de tela"
  },
  "definition-list": {
    "help": "Elementos <dl> devem conter diretamente apenas grupos <dt> e <dd> propriamente ordenados, ou elementos <script> ou <template>",
    "description": "Certifique-se de que elementos <dl> estão estruturados corretamente"
  },
  "dlitem": {
    "help": "Elementos <dt> e <dd> devem estar contidos em um elemento <dl>",
    "description": "Certifique-se de que elementos <dt> e <dd> estão contidos em um elemento <dl>"
  },
  "document-title": {
    "help": "Documentos devem ter um elemento <title> para ajudar na navegação",
    "description": "Certifique-se de que cada documento HTML contenha um elemento <title> não vazio"
  },
  "duplicate-id": {
    "help": "O valor do atributo 'id' deve ser único",
    "description": "Certifique-se de que cada valor do atributo 'id' seja único"
  },
  "duplicate-id-active": {
    "help": "IDs de elementos ativos devem ser únicos",
    "description": "Certifique-se de que cada valor do atributo 'id' de elementos ativos seja único"
  },
  "duplicate-id-aria": {
    "help": "IDs usados no ARIA e em 'labels' devem ser únicos",
    "description": "Certifique-se de que cada valor do atributo 'id' usado no ARIA e em rótulos seja único"
  },
  "empty-heading": {
    "help": "Os títulos não devem ser vazios",
    "description": "Certifique-se de que os títulos tenham texto discernível"
  },
  "empty-table-header": {
    "help": "O texto do cabeçalho de tabela não deve ser vazio",
    "description": "Certifique-se de que cabeçalhos de tabela tenham texto discernível"
  },
  "focus-order-semantics": {
    "help": "Elementos na ordem de foco necessitam de uma função apropriada para conteúdo interativo",
    "description": "Certifique-se de que os elementos na ordem de foco tenham uma função apropriada"
  },
  "form-field-multiple-labels": {
    "help": "Campos de formulário não devem ter múltiplos elementos 'label'",
    "description": "Certifique-se de que campos de formulários não tenham múltiplos elementos 'label'"
  },
  "frame-focusable-content": {
    "help": "Quadros com tabindex=-1 não devem ter conteúdo focalizável",
    "description": "Certifique-se de que elementos <frame> e <iframe> com tabindex=-1 não tenham conteúdo focalizável"
  },
  "frame-tested": {
    "help": "Os 'frames' devem ser testados com o axe-core",
    "description": "Certifique-se de que elementos <iframe> e <frame> contenham o script axe-core"
  },
  "frame-title": {
    "help": "Os 'frames' devem ter um atributo 'title'",
    "description": "Certifique-se de que os elementos <iframe> e <frame> contenham um atributo 'title' não vazio"
  },
  "frame-title-unique": {
    "help": "Os 'frames' devem ter um atributo 'title' único",
    "description": "Certifique-se de que os elementos <iframe> e <frame> contenham um atributo 'title' único"
  },
  "heading-order": {
    "help": "Níveis dos títulos devem aumentar de um em um",
    "description": "Certifique-se de que a hierarquia dos níveis de títulos seja semanticamente correta"
  },
  "hidden-content": {
    "help": "O conteúdo oculto na página não pode ser analisado",
    "description": "Informar aos usuários sobre conteúdo oculto."
  },
  "html-has-lang": {
    "help": "O elemento <html> deve ter um atributo 'lang'",
    "description": "Certifique-se de que cada documento HTML tenha um atributo 'lang'"
  },
  "html-lang-valid": {
    "help": "O elemento <html> deve ter um valor válido para o atributo 'lang'",
    "description": "Certifique-se de que o atributo 'lang' do elemento <html> tenha um valor válido"
  },
  "html-xml-lang-mismatch": {
    "help": "Elementos HTML com 'lang' e 'xml:lang' devem ter o mesmo idioma base",
    "description": "Certifique-se de que elementos HTML com ambos os atributos 'lang' e 'xml:lang' válidos concordem entre si sobre o idioma base da página"
  },
  "identical-links-same-purpose": {
    "help": "Links com o mesmo nome devem ter um propósito similar",
    "description": "Certifique-se de que links com o mesmo nome acessível servem a um propósito similar"
  },
  "image-alt": {
    "help": "Imagens devem ter texto alternativo",
    "description": "Certifique-se de que elementos <img> tenham texto alternativo ou um 'role' igual a 'none' ou 'presentation'"
  },
  "image-redundant-alt": {
    "help": "O texto alternativo de imagens não deve ser repetido como texto",
    "description": "Certifique-se de que a alternativa de imagem não seja repetida como texto"
  },
  "input-button-name": {
    "help": "Botões de controle devem ter um texto discernível",
    "description": "Certifique-se de que botões tenham um texto discernível"
  },
  "input-image-alt": {
    "help": "Botões de imagem devem ter um texto alternativo",
    "description": "Certifique-se de que elementos <input type=\"image\"> tenham um texto alternativo"
  },
  "label": {
    "help": "Elementos de formulário devem ter rótulos",
    "description": "Certifique-se de que cada elemento de formulário tenha um rótulo"
  },
  "label-content-name-mismatch": {
    "help": "Elementos devem ter seu texto visível como parte de seu nome acessível",
    "description": "Certifique-se de que elementos nomeados por meio de seu conteúdo tenham seu texto visível como parte de seu nome acessível"
  },
  "label-title-only": {
    "help": "Elementos de formulário devem ter um rótulo visível",
    "description": "Certifique-se de que cada elemento de formulário não seja rotulado apenas usando os atributos 'title' ou 'aria-describedby'"
  },
  "landmark-banner-is-top-level": {
    "help": "A região 'banner' não deve estar contida em outra região",
    "description": "Certifique-se de que a região 'banner' esteja no nível principal"
  },
  "landmark-complementary-is-top-level": {
    "help": "'Aside' não deve estar contido em outra região",
    "description": "Certifique-se de que a região 'complementary' ou 'aside' estejam no nível principal"
  },
  "landmark-contentinfo-is-top-level": {
    "help": "A região 'contentinfo' não deve estar contida em outra região",
    "description": "Certifique-se de que a região 'contentinfo' esteja no nível principal"
  },
  "landmark-main-is-top-level": {
    "help": "A região 'main' não deve estar contida em outra região",
    "description": "Certifique-se de que a região 'main' esteja no nível principal"
  },
  "landmark-no-duplicate-banner": {
    "help": "O documento não deve ter mais do que uma região 'banner'",
    "description": "Certifique-se de que o documento tenha no máximo uma região 'banner'"
  },
  "landmark-no-duplicate-contentinfo": {
    "help": "O documento não deve ter mais do que uma região 'contentinfo'",
    "description": "Certifique-se de que o documento tenha no máximo uma região 'contentinfo'"
  },
  "landmark-no-duplicate-main": {
    "help": "O documento não deve ter mais de uma região 'main'",
    "description": "Certifique-se de que o documento tenha, no máximo, uma região 'main'"
  },
  "landmark-one-main": {
    "help": "O documento deve ter uma região 'main'",
    "description": "Certifique-se de que o documento tenha apenas uma região 'main' e que cada 'iframe' na página tenha no náximo uma região 'main'"
  },
  "landmark-unique": {
    "help": "Certifique-se de que as regiões são únicas",
    "description": "As regiões devem ter um 'role' ou combinação de 'role'/'label'/'title' (ou seja, um nome acessível) únicos"
  },
  "link-in-text-block": {
    "help": "Links devem ser distinguidos do texto ao redor de uma maneira que não dependa da cor",
    "description": "Links podem ser distinguidos sem depender da cor"
  },
  "link-name": {
    "help": "Links devem ter um texto discernível",
    "description": "Certifique-se de que links tenham um texto discernível"
  },
  "list": {
    "help": "Elementos <ul> e <ol> devem conter diretamente apenas elementos <li>, <script> ou <template>",
    "description": "Certifique-se de que listas sejam estruturadas corretamente"
  },
  "listitem": {
    "help": "Elementos <li> devem estar contidos em um <ul> ou <ol>",
    "description": "Certifique-se de que elementos <li> são usados semanticamente"
  },
  "marquee": {
    "help": "Elementos <marquee> foram descontinuados e não devem ser utilizados",
    "description": "Certifique-se de que elementos <marquee> não são utilizados"
  },
  "meta-refresh": {
    "help": "Atualização temporizada não deve existir",
    "description": "Certifique-se de que <meta http-equiv=\"refresh\"> não é utilizado"
  },
  "meta-viewport": {
    "help": "O zoom e a ampliação de texto não devem ser desabilitados",
    "description": "Certifique-se de que <meta name=\"viewport\"> não desabilite a ampliação de texto e o zoom"
  },
  "meta-viewport-large": {
    "help": "Os usuários devem poder dar zoom e ampliar o texto em até 500%",
    "description": "Certifique-se de que <meta name=\"viewport\"> permite ampliar de maneira significativa"
  },
  "nested-interactive": {
    "help": "Certifique-se de que controles interativos não estejam aninhados",
    "description": "Controles interativos aninhados não são anunciados por leitores de tela"
  },
  "no-autoplay-audio": {
    "help": "Elementos <video> ou <audio> não reproduzam áudio automaticamente",
    "description": "Certifique-se de que elementos <video> ou <audio> não reproduzam áudio automaticamente por mais de 3 segundos sem um mecanismo de controle para parar ou silenciar o áudio"
  },
  "object-alt": {
    "help": "Elementos <object> devem ter um texto alternativo",
    "description": "Certifique-se de que elementos <object> tenham um texto alternativo"
  },
  "p-as-heading": {
    "help": "Negrito, itálico e 'font-size' não sejam utilizados para estilizar elementos <p> como um título",
    "description": "Certifique-se de que elementos <p> não sejam utilizados para estilizar títulos"
  },
  "page-has-heading-one": {
    "help": "A página deve conter um título de primeiro nível",
    "description": "Certifique-se de que a página, ou pelo menos um dos seus 'frames', contenha um título de primeiro nível"
  },
  "presentation-role-conflict": {
    "help": "Elementos com função 'none' ou 'presentation' devem ser sinalizados",
    "description": "Sinaliza elementos cuja função é 'none' ou 'presentation', e que causam o acionamento da resolução de conflito de funções."
  },
  "region": {
    "help": "Todo o conteúdo da página deve estar contido em regiões (landmarks)",
    "description": "Certifique-se de todo o conteúdo da página esteja contido em regiões (landmarks)"
  },
  "role-img-alt": {
    "help": "Elementos com [role='img'] tenham um texto alternativo",
    "description": "Certifique-se de que elementos com [role='img'] tenham texto alternativo"
  },
  "scope-attr-valid": {
    "help": "O atributo 'scope' deve ser utilizado corretamente",
    "description": "Certifique-se de que o atributo 'scope' é utilizado corretamente em tabelas"
  },
  "scrollable-region-focusable": {
    "help": "Certificar-se de que regiões roláveis tenham acesso via teclado",
    "description": "Elementos que tenham conteúdo rolável devem ser acessíveis via teclado"
  },
  "select-name": {
    "help": "O elemento 'select' deve ter um nome acessível",
    "description": "Certifique-se que o elemento 'select' tenha um nome acessível"
  },
  "server-side-image-map": {
    "help": "Mapas de imagem do lado do servidor não devem ser utilizados",
    "description": "Certifique-se de que mapas de imagem do lado do servidor não são utilizados"
  },
  "skip-link": {
    "help": "O destino de um link de escape deve existir e ser focalizável",
    "description": "Certifique-se de que todos os links de escape tenham um destino focalizável"
  },
  "svg-img-alt": {
    "help": "Elementos svg com um 'role' de 'img' tenham um texto alternativo",
    "description": "Certifique-se de que elementos svg com um 'role' de 'img', 'graphics-document' ou 'graphics-symbol' tenham um texto acessível"
  },
  "tabindex": {
    "help": "Elementos não devem ter um 'tabindex' maior do que zero",
    "description": "Certifique-se de que os valores do atributo 'tabindex' não são maiores do que 0"
  },
  "table-duplicate-name": {
    "help": "O elemento <caption> não deve conter o mesmo texto que o atributo 'summary'",
    "description": "Certifique-se de que tabelas não tenham 'summary' e <caption> iguais"
  },
  "table-fake-caption": {
    "help": "Células de dados ou cabeçalhos não devem ser usadas para exibir uma legenda para uma tabela de dados.",
    "description": "Certifique-se de que tabelas com uma legenda usem o elemento <caption>."
  },
  "td-has-header": {
    "help": "Todos os elementos 'td' não vazios em uma tabela maior que 3 por 3 devem ter um cabeçalho associado",
    "description": "Certifique-se de que cada célula de dados não vazia em uma tabela grande tenha um ou mais cabeçalhos"
  },
  "td-headers-attr": {
    "help": "Todas as células em uma tabela que utilizem o atributo 'headers' devem se referir apenas a outras células desta mesma tabela",
    "description": "Certifique-se de que cada célula em uma tabela usando o atributo 'headers' se refira a outra célula nesta tabela"
  },
  "th-has-data-cells": {
    "help": "Todos os elementos 'th' e elementos com role=columnheader/rowheader devem ter células de dados que eles descrevem",
    "description": "Certifique-se de cada cabeçalho em uma tabela de dados se refira a células de dados"
  },
  "valid-lang": {
    "help": "O atributo 'lang' deve ter um valor válido",
    "description": "Certifique-se de que os atributos 'lang' tenham valores válidos"
  },
  "video-caption": {
    "help": "Elementos <video> devem ter legendas",
    "description": "Certifique-se de que elementos <video> tenham legendas"
  }
});

export const AXE_CHECK_TEXTS_PT = Object.freeze({
  "accesskeys": "O documento tem múltiplos elementos com a mesma 'accesskey'",
  "alt-space-value": "O elemento tem um atributo 'alt' contendo apenas um caracter de espaço, o que não é ignorado por todos os leitores de tela",
  "aria-hidden-body": "'aria-hidden=true' não deve estar presente no elemento <body>",
  "aria-label": "O atributo 'aria-label' não existe ou está vazio",
  "aria-labelledby": "O atributo 'aria-labelledby' não existe, referencia elementos que não existem ou são vazios",
  "aria-roledescription": "Dê ao elemento uma função que suporte 'aria-roledescription'",
  "autocomplete-appropriate": "o valor 'autocomplete' está em um elemento inapropriado para este tipo de entrada",
  "autocomplete-valid": "o atributo 'autocomplete' está incorretamente formatado",
  "button-has-visible-text": "O elemento não tem texto interno que seja visível aos leitores de tela",
  "caption-faked": "O primeiro elemento da tabela deve ser um <caption> em vez de uma célula da tabela",
  "css-orientation-lock": "Bloqueio de orientação CSS aplicado, o que torna a tela inoperável",
  "dlitem": "O item da lista de descrição não tem um elemente pai <dl>",
  "doc-has-title": "O documento não tem um elemento <title> não vazio",
  "duplicate-id": "O documento tem múltiplos elementos estáticos com o mesmo atributo 'id'",
  "duplicate-img-label": "O elemento contém o elemento <img> com texto alternativo duplicando um texto existente",
  "explicit-label": "O elemento de formulário não tem um <label> explícito",
  "fallbackrole": "Use apenas um valor de 'role', uma vez que funções 'fallback' não são suportadas em navegadores mais antigos",
  "focusable-content": "O elemento deveria ter conteúdo focalizável",
  "focusable-disabled": "Conteúdo focalizável deve ser desabilitado ou removido do DOM",
  "focusable-element": "O elemento deveria ser focalizável",
  "focusable-no-name": "O elemento está na ordem de tabulação e não tem nome acessível",
  "focusable-not-tabbable": "Conteúdo focalizável deve ter tabindex='-1' ou ser removido do DOM",
  "frame-focusable-content": "O elemento tem descendentes focalizáveis",
  "frame-tested": "O 'iframe' não pôde ser testado com o 'axe-core'",
  "has-alt": "O elemento não tem um atributo 'alt'",
  "has-global-aria-attribute": "O elemento não tem atributo ARIA global",
  "has-lang": {
    "noLang": "O elemento <html> não possui um atributo 'lang'",
    "noXHTML": "O atributo 'xml:lang' não é válido em páginas HTML, use o atributo 'lang'."
  },
  "has-visible-text": "O elemento não tem texto que seja visível aos leitores de tela",
  "has-widget-role": "Elemento não tem um 'role' de 'widget'.",
  "header-present": "A página não tem um cabeçalho (header)",
  "heading-order": "Hierarquia de títulos inválida",
  "help-same-as-label": "O texto de ajuda ('title' ou 'aria-describedby') é o igual ao texto do rótulo",
  "hidden-content": "Houve problemas ao analisar o conteúdo desta página.",
  "hidden-explicit-label": "O elemento de formulário tem um <label> explícito que está oculto",
  "html5-scope": "No HTML 5, os atributos 'scope' só devem ser utilizados em elementos de cabeçalho de tabela (<th>)",
  "implicit-label": "O elemento de formulário não tem <label> implícito (envolvido)",
  "internal-link-present": "Nenhum link de escape válido encontrado",
  "is-element-focusable": "O elemento não é focalizável.",
  "is-on-screen": "O elemento é visível",
  "label-content-name-mismatch": "O texto dentro do elemento não está incluído no nome acessível",
  "landmark": "A página não tem nenhuma região (landmark)",
  "landmark-is-unique": "A região deve ter um 'aria-label', 'aria-labelledby', ou 'title' único para tornar as regiões distinguíveis",
  "link-in-text-block": "Links precisam ser distinguidos do texto ao redor de outra maneira além da cor",
  "listitem": {
    "default": "O item de lista não tem um elemento pai <ul> ou <ol>",
    "roleNotValid": "O item de lista não tem um elemento pai <ul> ou <ol> sem um 'role', ou um role=\"list\""
  },
  "meta-refresh": "A tag <meta> força atualizações temporizadas da página",
  "meta-viewport-large": "A tag <meta> limita o zoom em dispositivos móveis",
  "no-autoplay-audio": "Elementos <video> ou <audio> reproduzem áudio por uma duração maior que a permitida ou não possuem mecanismos de controle",
  "no-focusable-content": "O elemento tem descendentes focalizáveis",
  "non-empty-alt": {
    "emptyAttr": "O elemento tem um atributo 'alt' vazio",
    "noAttr": "O elemento não tem um atributo 'alt'"
  },
  "non-empty-if-present": "O elemento tem um atributo 'value' e ele está vazio",
  "non-empty-placeholder": {
    "emptyAttr": "O elemento tem um atributo 'placeholder' vazio",
    "noAttr": "O elemento não tem um atributo 'placeholder'"
  },
  "non-empty-title": {
    "emptyAttr": "O elemento tem um atributo 'title' vazio",
    "noAttr": "O elemento não tem um atributo 'title'"
  },
  "non-empty-value": {
    "emptyAttr": "O elemento tem um atributo 'value' vazio",
    "noAttr": "O elemento não tem um atributo 'value'"
  },
  "only-dlitems": "O elemento de lista tem filhos diretos que não são permitidos dentro de elementos <dt> ou <dd>",
  "only-listitems": {
    "default": "O elemento de lista tem filhos diretos que não são permitidos dentro de elementos <li>"
  },
  "p-as-heading": "Elementos de título devem ser utilizados no lugar de elementos <p> estilizados",
  "page-has-heading-one": "A página deve ter pelo menos um título de primeiro nível",
  "page-has-main": "O documento não tem uma região 'main'",
  "page-no-duplicate-banner": "O documento tem mais de uma região 'banner'",
  "page-no-duplicate-contentinfo": "O documento tem mais de uma região 'contenteinfo'",
  "page-no-duplicate-main": "O documento tem mais de uma região 'main'",
  "presentational-role": {
    "both": "A função do elemento não é de apresentação pois ele tem um atributo ARIA global e é focalizável",
    "default": "A semântica padrão do elemento não foi sobrescrita com role=\"none\" or role=\"presentation\"",
    "focusable": "A função do elemento não é de apresentação pois ele é focalizável",
    "globalAria": "A função do elemento não é de apresentação pois ele tem um atributo ARIA global"
  },
  "region": "Algum conteúdo da página não está contido em regiões (landmarks)",
  "role-none": "A semântica padrão do elemento não foi sobrescrita com role=\"none\"",
  "role-presentation": "A semântica padrão do elemento não foi sobrescrita com role=\"presentation\"",
  "same-caption-summary": "O conteúdo do atributo 'summary' e <caption> são idênticos",
  "scope-value": "O valor do atributo 'scope' pode ser apenas 'row' ou 'col'",
  "skip-link": "Nenhum destino para o link de escape",
  "structured-dlitems": "Quando não vazio, o elemento não tem nem ao menos um elemento <dt> seguindo de pelo menos um elemento <dd>",
  "svg-non-empty-title": {
    "emptyTitle": "O 'title' filho do elemento está vazio",
    "noTitle": "O elemento não tem um filho que seja 'title'"
  },
  "tabindex": "O elemento tem um 'tabindex' maior do que 0",
  "td-has-header": "Algumas células de dados não vazias não possuem cabeçalho",
  "td-headers-attr": "O atributo 'headers' não é usado exclusivamente para referenciar outras células da tabela",
  "th-has-data-cells": "Nem todas as células de cabeçalho da tabela se referem a células de dados",
  "title-only": "Apenas 'title' usado para gerar o rótulo do elemento de formulário",
  "unique-frame-title": "O atributo 'title' do elemento não é único",
  "valid-lang": "O valor do atributo 'lang' não está incluso na lista de idiomas válidos",
  "valid-scrollable-semantics": "O elemento possui semântica inválida para um elemento na ordem de foco.",
  "xml-lang-mismatch": "Os atributos 'lang' e 'xml:lang' não têm o mesmo idioma base"
});
