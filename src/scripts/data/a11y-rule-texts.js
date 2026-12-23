// Textos da aba Acessibilidade para as regras mais comuns, escritos para quem testa:
// título curto, o que o leitor de tela faz hoje, por que importa e como corrigir.
// Regras do axe-core fora desta lista usam a tradução pt-BR do próprio axe (help/description).
// As regras com prefixo "fakedata-" são as checagens próprias (accessibility-page-audit.js).
export const RULE_TEXTS = Object.freeze({
  "button-name": {
    title: "Botão sem nome",
    summary: "O leitor diz só “botão”.",
    why: "Quem usa leitor de tela ouve “botão” e não sabe o que ele faz. Quem usa comando de voz não tem como chamar o botão pelo nome.",
    fix: "Dê um nome ao botão: um texto visível ou, se ele só tem ícone, um aria-label.",
    example: "<button aria-label=\"Fechar aviso\">\n  <svg aria-hidden=\"true\">…</svg>\n</button>"
  },
  "input-button-name": {
    title: "Botão de formulário sem nome",
    summary: "O leitor diz só “botão”.",
    why: "Sem o atributo value (ou aria-label), o botão não diz o que faz.",
    fix: "Preencha o value do input type=\"button\", \"submit\" ou \"reset\".",
    example: "<input type=\"submit\" value=\"Enviar cadastro\">"
  },
  "link-name": {
    title: "Link sem nome",
    summary: "O leitor diz só “link”.",
    why: "Quem navega pela lista de links não sabe para onde ele leva.",
    fix: "Coloque texto no link ou, se ele só tem ícone ou imagem, um aria-label ou alt na imagem.",
    example: "<a href=\"/ajuda\" aria-label=\"Ajuda pelo WhatsApp\">\n  <svg aria-hidden=\"true\">…</svg>\n</a>"
  },
  "image-alt": {
    title: "Imagem sem texto alternativo",
    summary: "O leitor pode soletrar o nome do arquivo ou pular a imagem.",
    why: "Quem não enxerga a imagem perde a informação que ela passa.",
    fix: "Descreva a imagem no alt. Se ela for só decoração, use alt=\"\".",
    example: "<img src=\"frete.png\" alt=\"Frete grátis acima de R$ 99\">"
  },
  "input-image-alt": {
    title: "Botão de imagem sem texto alternativo",
    summary: "O leitor não diz o que o botão faz.",
    why: "O input type=\"image\" é um botão: o alt é o nome dele.",
    fix: "Escreva no alt a ação do botão.",
    example: "<input type=\"image\" src=\"buscar.png\" alt=\"Buscar\">"
  },
  "svg-img-alt": {
    title: "Ícone com papel de imagem sem nome",
    summary: "O leitor diz só “imagem”.",
    why: "O SVG foi marcado como imagem, mas não tem texto que diga o que mostra.",
    fix: "Dê um nome com <title> dentro do SVG ou aria-label. Se for decoração, use aria-hidden=\"true\".",
    example: "<svg role=\"img\" aria-label=\"Pedido entregue\">…</svg>"
  },
  "role-img-alt": {
    title: "Elemento com papel de imagem sem nome",
    summary: "O leitor diz só “imagem”.",
    why: "Quem não enxerga não sabe o que a imagem mostra.",
    fix: "Dê um aria-label ou aria-labelledby ao elemento com role=\"img\"."
  },
  "image-redundant-alt": {
    title: "Texto alternativo repete o texto ao lado",
    summary: "O leitor fala a mesma coisa duas vezes.",
    why: "A repetição cansa e atrasa quem ouve a página.",
    fix: "Quando o texto já está ao lado, use alt=\"\" na imagem."
  },
  "color-contrast": {
    title: "Contraste baixo",
    summary: "O texto fica difícil de ler sobre o fundo.",
    why: "Pessoas com baixa visão, daltonismo ou com a tela no sol não conseguem ler.",
    fix: "Escureça o texto ou clareie o fundo até 4,5:1 (3:1 para texto grande)."
  },
  "color-contrast-enhanced": {
    title: "Contraste abaixo do nível AAA",
    summary: "Passa no mínimo, mas não chega a 7:1.",
    why: "O nível AAA pede contraste maior para quem tem baixa visão.",
    fix: "Aumente o contraste até 7:1 (4,5:1 para texto grande)."
  },
  "label": {
    title: "Campo sem rótulo",
    summary: "O leitor diz só “caixa de edição”.",
    why: "Quem usa leitor de tela não sabe o que digitar no campo.",
    fix: "Ligue um <label for> ao campo ou dê a ele um aria-label.",
    example: "<label for=\"email\">E-mail</label>\n<input id=\"email\" type=\"email\">"
  },
  "select-name": {
    title: "Lista de opções sem rótulo",
    summary: "O leitor diz só “caixa de combinação”.",
    why: "Quem usa leitor de tela não sabe o que escolher.",
    fix: "Ligue um <label for> ao select ou dê a ele um aria-label."
  },
  "aria-input-field-name": {
    title: "Campo ARIA sem nome",
    summary: "O leitor não diz o que o campo pede.",
    why: "Campos montados com role (combobox, searchbox, spinbutton…) também precisam de nome.",
    fix: "Use aria-label ou aria-labelledby apontando para o texto do rótulo."
  },
  "aria-toggle-field-name": {
    title: "Opção de marcar sem nome",
    summary: "O leitor diz só “caixa de seleção” ou “interruptor”.",
    why: "Quem ouve não sabe o que está ligando ou desligando.",
    fix: "Dê um nome com texto, aria-label ou aria-labelledby."
  },
  "aria-command-name": {
    title: "Botão ou link ARIA sem nome",
    summary: "O leitor diz só o papel do elemento.",
    why: "Elementos com role=\"button\", \"link\" ou \"menuitem\" precisam dizer o que fazem.",
    fix: "Coloque texto dentro do elemento ou um aria-label."
  },
  "form-field-multiple-labels": {
    title: "Campo com mais de um rótulo",
    summary: "Cada leitor de tela pode ler um rótulo diferente.",
    why: "O nome do campo fica imprevisível.",
    fix: "Deixe um único <label> ligado ao campo; o resto vira aria-describedby."
  },
  "label-title-only": {
    title: "Campo rotulado só pelo title",
    summary: "O rótulo só aparece ao passar o mouse.",
    why: "Quem não usa mouse não vê o title, e nem todo leitor o anuncia.",
    fix: "Use um <label> visível."
  },
  "label-content-name-mismatch": {
    title: "Nome acessível diferente do texto visível",
    summary: "Comando de voz não encontra o botão pelo que está escrito nele.",
    why: "Quem fala “clicar em Enviar” espera que o nome contenha “Enviar”.",
    fix: "Faça o aria-label começar pelo texto visível do controle."
  },
  "html-has-lang": {
    title: "Página sem idioma",
    summary: "O leitor pode ler o português com pronúncia de outra língua.",
    why: "Sem lang, o leitor de tela usa o idioma do sistema para pronunciar o texto.",
    fix: "Declare o idioma no elemento html.",
    example: "<html lang=\"pt-BR\">"
  },
  "html-lang-valid": {
    title: "Idioma da página inválido",
    summary: "O valor do lang não é um código de idioma.",
    why: "O leitor de tela não reconhece o idioma e pode pronunciar errado.",
    fix: "Use um código válido, como pt-BR ou en.",
    example: "<html lang=\"pt-BR\">"
  },
  "valid-lang": {
    title: "Trecho com idioma inválido",
    summary: "O lang de uma parte da página não é um código de idioma.",
    why: "O leitor não troca a pronúncia nesse trecho.",
    fix: "Use um código válido no atributo lang."
  },
  "document-title": {
    title: "Página sem título",
    summary: "A aba e o leitor de tela não dizem que página é esta.",
    why: "O título é a primeira coisa que o leitor anuncia ao abrir a página.",
    fix: "Preencha o <title> com o nome da página e do site."
  },
  "heading-order": {
    title: "Títulos fora de ordem",
    summary: "A página pula níveis de título.",
    why: "Quem navega pelos títulos perde a estrutura da página.",
    fix: "Desça um nível de cada vez: depois de h1 vem h2, depois h3."
  },
  "page-has-heading-one": {
    title: "Página sem título principal",
    summary: "Não há nenhum h1.",
    why: "Quem navega pelos títulos não acha o começo do conteúdo.",
    fix: "Marque o título principal da página com h1."
  },
  "empty-heading": {
    title: "Título vazio",
    summary: "O leitor anuncia um título sem texto.",
    why: "Quem navega pelos títulos encontra um item mudo.",
    fix: "Escreva o texto do título ou troque o elemento por um que não seja título."
  },
  "region": {
    title: "Conteúdo fora das regiões",
    summary: "Parte do conteúdo não está em nenhuma região da página.",
    why: "Quem pula de região em região (cabeçalho, principal, rodapé) não chega nesse trecho.",
    fix: "Coloque o conteúdo dentro de header, nav, main, aside ou footer."
  },
  "landmark-one-main": {
    title: "Página sem região principal",
    summary: "Não há main.",
    why: "Quem usa leitor de tela não tem como pular direto para o conteúdo.",
    fix: "Envolva o conteúdo principal em <main>."
  },
  "landmark-unique": {
    title: "Regiões com o mesmo nome",
    summary: "Duas regiões do mesmo tipo não se distinguem.",
    why: "Quem navega pelas regiões ouve duas vezes o mesmo nome.",
    fix: "Dê um aria-label diferente a cada uma."
  },
  "bypass": {
    title: "Sem forma de pular blocos repetidos",
    summary: "Não há link de pular, títulos nem regiões.",
    why: "Quem usa teclado precisa passar pelo menu inteiro em cada página.",
    fix: "Adicione um link “Pular para o conteúdo”, títulos ou regiões."
  },
  "skip-link": {
    title: "Link de pular aponta para lugar nenhum",
    summary: "O destino do link “pular para o conteúdo” não existe.",
    why: "Quem usa teclado aciona o link e nada acontece.",
    fix: "Faça o href apontar para o id de um elemento que exista."
  },
  "aria-hidden-focus": {
    title: "Escondido do leitor, mas alcançável pelo Tab",
    summary: "O foco cai num elemento que o leitor não anuncia.",
    why: "Quem usa leitor de tela fica num ponto mudo da página.",
    fix: "Tire o aria-hidden ou tire o elemento da ordem do Tab (tabindex=\"-1\" ou disabled)."
  },
  "aria-hidden-body": {
    title: "Página inteira escondida do leitor",
    summary: "O body tem aria-hidden=\"true\".",
    why: "O leitor de tela não lê nada da página.",
    fix: "Remova o aria-hidden do body."
  },
  "aria-valid-attr": {
    title: "Atributo ARIA que não existe",
    summary: "Um aria-* está com o nome errado.",
    why: "O leitor ignora o atributo, e a informação que ele deveria passar se perde.",
    fix: "Corrija o nome do atributo (por exemplo, aria-labelledby, não aria-labeledby)."
  },
  "aria-valid-attr-value": {
    title: "Valor ARIA inválido",
    summary: "Um atributo aria-* tem valor que não vale.",
    why: "O leitor pode anunciar um estado errado ou nenhum.",
    fix: "Use um dos valores permitidos e ids que existam na página."
  },
  "aria-allowed-attr": {
    title: "Atributo ARIA que não combina com o papel",
    summary: "O elemento usa um aria-* que o papel dele não aceita.",
    why: "O leitor ignora ou anuncia algo contraditório.",
    fix: "Remova o atributo ou troque o papel do elemento."
  },
  "aria-required-attr": {
    title: "Faltam atributos ARIA obrigatórios",
    summary: "O papel do elemento exige um aria-* que não está lá.",
    why: "Sem o estado (por exemplo, aria-checked), o leitor não diz se está marcado.",
    fix: "Adicione o atributo exigido pelo papel."
  },
  "aria-roles": {
    title: "Papel ARIA que não existe",
    summary: "O role tem um valor inválido.",
    why: "O leitor não sabe que tipo de elemento é.",
    fix: "Use um role válido ou o elemento HTML nativo."
  },
  "aria-allowed-role": {
    title: "Papel ARIA que contradiz o elemento",
    summary: "O role não combina com a tag HTML.",
    why: "O leitor anuncia uma coisa, mas o elemento se comporta como outra.",
    fix: "Remova o role ou use o elemento nativo certo."
  },
  "presentation-role-conflict": {
    title: "Decoração que recebe foco",
    summary: "Um elemento marcado como decoração continua interativo.",
    why: "O role=\"none\" é ignorado e o leitor anuncia o elemento mesmo assim.",
    fix: "Tire o role=\"none\"/\"presentation\" ou o tabindex e os atributos ARIA."
  },
  "nested-interactive": {
    title: "Controle dentro de outro controle",
    summary: "O leitor não anuncia o controle de dentro.",
    why: "Quem usa leitor ou teclado não consegue chegar no controle aninhado.",
    fix: "Separe os controles: nada de botão dentro de link ou de botão."
  },
  "duplicate-id-aria": {
    title: "Id repetido usado por ARIA",
    summary: "Um aria-labelledby ou aria-describedby aponta para um id repetido.",
    why: "O leitor pode ler o texto errado.",
    fix: "Deixe cada id único na página."
  },
  "list": {
    title: "Lista com itens que não são itens",
    summary: "ul ou ol tem filhos que não são li.",
    why: "O leitor anuncia a quantidade errada de itens.",
    fix: "Deixe só li (ou script/template) dentro de ul e ol."
  },
  "listitem": {
    title: "Item de lista fora de uma lista",
    summary: "Há li sem ul ou ol em volta.",
    why: "O leitor não anuncia que é uma lista.",
    fix: "Coloque os li dentro de ul ou ol."
  },
  "frame-title": {
    title: "Iframe sem título",
    summary: "O leitor diz só “quadro”.",
    why: "Quem usa leitor não sabe o que tem dentro do iframe.",
    fix: "Dê um title ao iframe."
  },
  "tabindex": {
    title: "Tabindex maior que zero",
    summary: "A ordem do Tab foi forçada.",
    why: "O foco pula de um lado para o outro da página, fora da ordem visual.",
    fix: "Use tabindex=\"0\" ou \"-1\" e acerte a ordem no HTML."
  },
  "meta-viewport": {
    title: "Zoom bloqueado",
    summary: "A página impede ampliar no celular.",
    why: "Quem tem baixa visão não consegue aumentar o texto.",
    fix: "Tire user-scalable=no e maximum-scale menor que 2 da meta viewport."
  },
  "target-size": {
    title: "Alvo de toque pequeno",
    summary: "O controle tem menos de 24 por 24 pixels.",
    why: "Quem tem tremor ou usa o dedo erra o toque.",
    fix: "Aumente a área clicável para 24 px ou afaste os alvos vizinhos."
  },
  "autocomplete-valid": {
    title: "Autocomplete inválido",
    summary: "O valor do autocomplete não é um dos previstos.",
    why: "O navegador e tecnologias assistivas não preenchem o campo sozinhos.",
    fix: "Use um valor da lista do HTML, como email, name ou tel."
  },
  "scrollable-region-focusable": {
    title: "Área com rolagem fora do teclado",
    summary: "Uma área rola, mas o Tab não chega nela.",
    why: "Quem usa só teclado não consegue rolar e ler o conteúdo.",
    fix: "Dê tabindex=\"0\" à área ou coloque um controle focável dentro."
  },
  "link-in-text-block": {
    title: "Link que só se distingue pela cor",
    summary: "No meio do texto, o link não tem sublinhado.",
    why: "Quem não distingue cores não acha o link.",
    fix: "Sublinhe o link ou garanta 3:1 de contraste com o texto ao redor."
  },
  "fakedata-placeholder-label": {
    title: "Rótulo só no placeholder",
    summary: "Ao digitar, o placeholder some e o campo fica sem nome visível.",
    why: "O placeholder desaparece com o texto digitado e nem todo leitor de tela o anuncia como nome.",
    fix: "Use um <label> visível ligado ao campo. O placeholder fica só como exemplo.",
    example: "<label for=\"cpf\">CPF</label>\n<input id=\"cpf\" placeholder=\"000.000.000-00\">"
  },
  "fakedata-error-unlinked": {
    title: "Mensagem de erro solta do campo",
    summary: "O erro aparece na tela, mas não é lido no campo.",
    why: "Quem usa leitor de tela volta ao campo e não ouve o que está errado.",
    fix: "Ligue a mensagem ao campo com aria-describedby (ou aria-errormessage) e marque o campo com aria-invalid=\"true\".",
    example: "<input id=\"email\" aria-invalid=\"true\" aria-describedby=\"email-erro\">\n<p id=\"email-erro\">Digite um e-mail válido</p>"
  },
  "fakedata-invalid-without-message": {
    title: "Campo inválido sem explicação",
    summary: "O leitor diz “inválido”, mas não diz o porquê.",
    why: "Quem usa leitor de tela sabe que errou, mas não o que corrigir.",
    fix: "Ligue o texto do erro ao campo com aria-describedby ou aria-errormessage."
  },
  "fakedata-click-no-keyboard": {
    title: "Clicável que o teclado não alcança",
    summary: "Só funciona com o mouse: o Tab não para nele.",
    why: "Quem usa teclado, leitor de tela ou acionador não consegue usar o controle.",
    fix: "Use <button> ou <a href>. Se não der, ponha tabindex=\"0\" e trate Enter e Espaço.",
    example: "<button type=\"button\">Continuar</button>"
  },
  "fakedata-pointer-no-keyboard": {
    title: "Pode ser clicável fora do teclado",
    summary: "O cursor vira mãozinha, mas o elemento não recebe foco.",
    why: "Se ele responde ao clique, quem usa teclado não consegue acioná-lo.",
    fix: "Confira se ele faz alguma coisa ao clicar. Se fizer, troque por <button> ou <a href>."
  },
  "fakedata-focus-invisible": {
    title: "Foco pode estar invisível",
    summary: "O CSS tira o contorno de foco sem pôr outro no lugar.",
    why: "Quem usa teclado não vê onde está.",
    fix: "Mantenha um contorno visível no :focus-visible (outline ou box-shadow com 3:1 de contraste).",
    example: "button:focus-visible {\n  outline: 2px solid currentColor;\n  outline-offset: 2px;\n}"
  }
});
