# QATools

Extensão Chrome/Edge (Manifest V3) que gera dados falsos brasileiros (pessoa, empresa,
veículo) e mapeia/preenche formulários para testes de QA. JavaScript puro em módulos ES,
**sem bundler e sem dependências de runtime**: o que está em `src/` é carregado direto pelo
navegador. Documentação, código comentado e mensagens de commit em português (pt-BR);
identificadores em inglês.

## Comandos

```bash
npm test                     # vitest run (jsdom)
npm run test:coverage        # com limites de cobertura (vitest.config.js)
npx vitest run tests/x.test.js
npm run lint                 # ESLint 9, só regras de correção (sem estilo)
npm run validate-manifest    # manifest.json contra chrome-manifest-schema.json
npm run test:mutation        # Stryker nos geradores (lento: 1h a 3h; no CI só semanal ou manual)
```

Para testar no navegador: `chrome://extensions` → modo desenvolvedor → "Carregar sem
compactação" na raiz do repositório. Mudanças no `manifest.json` exigem recarregar a extensão.

## Arquitetura

Uma única página (`src/popup.html`) serve três modos: popup (390 px fixos), painel lateral
(`?view=sidepanel`) e aba (`?view=tab`). `src/scripts/view-mode.js` marca
`<html data-view>` antes da pintura e o CSS ajusta a largura por modo.

- `src/scripts/app.js`: composition root do popup; monta os módulos de `ui/`.
- `src/scripts/ui/`: painéis e controles (gerador, campos da página, perfis, playground…).
- `src/scripts/generators.js`: barrel que reexporta a API pública de `generators/`
  (`core`, `documents`, `person`, `company`, `vehicle`, `digital`, `financial`, `dataset`).
- `src/scripts/domain/`: lógica pura (máscaras, URLs, exportação, histórico, PRNG com seed).
- `src/scripts/services/`: acesso a `chrome.tabs` e `chrome.storage`.
- `src/scripts/data/`: constantes (UFs/DDDs, tipos de mapeamento, catálogo de veículos).
- `src/scripts/content.js`: content script **clássico (IIFE)**, não é módulo. Carrega
  `selector-engine.js` e `messages.js` por `import()` dinâmico, por isso os dois estão em
  `web_accessible_resources`. Handlers aguardam `modulesReady`.
- `src/scripts/messages.js`: enum `ACTIONS`, contrato único popup ↔ content.

Detalhes em `docs/` (01 a 10 por assunto; `docs/11-registro-decisoes.md` tem os ADRs).

## Regras que não são óbvias pelo código

- **Mensageria**: nenhuma string de action fora de `messages.js`. Mudar `ACTIONS` é breaking
  change entre popup e content script. Listeners assíncronos de `onMessage` devem
  `return true`; trate "Extension context invalidated" sem quebrar a página.
- **Seletores** (`selector-engine.js`): prioridade estável (`#id`, `data-cy`, `data-test`,
  `data-testid`) > semântico (`role`, `aria-*`) > funcional (`name`, `type`…) > fallback
  frágil. Nunca use classes CSS nem estilos. Todo seletor precisa ser único
  (`querySelectorAll(...).length === 1`).
- **Storage**: `chrome.storage.local` com callbacks e checagem de `chrome.runtime.lastError`.
  Perfis agrupados por base URL (`getBaseUrl()`), com `pageUrl` normalizada.
- **Nome antigo**: a extensão se chamava FakeData. As chaves de storage continuam `fakedata-*` de
  propósito (ADR 023): não renomeie, quem atualiza perderia os dados. O resto usa `qatools`.
- **Documentos brasileiros**: todo gerador precisa de validador e de teste com valor de
  referência real. Regras oficiais conferidas: CPF, CNPJ (inclusive alfanumérico, valor do
  caractere = ASCII − 48), CNH, PIS, título de eleitor, Renavam (11 dígitos, **sem
  pontuação**), chassi/VIN, Luhn. RG e IE ainda não têm dígito verificador; a tabela de
  códigos de UF do título não foi conferida com fonte oficial.
- **Seed**: com `withSeed`, a saída precisa ser determinística. Nos geradores, use
  `random()` de `domain/random-source.js` em vez de `Math.random()`; valores que dependem do
  relógio precisam de um caminho fixo quando `isSeeded()` (o JWT usa o início do dia UTC).
- **Rede**: a única chamada externa é a consulta de CEP/cidades na BrasilAPI
  (`domain/address-api.js`). Nada de telemetria. Mudanças aqui afetam `PRIVACY_POLICY.md`.
- **Segurança**: CSP MV3, sem script inline, `eval` ou `new Function` em `src/`. Escape todo
  conteúdo dinâmico inserido como HTML (`domain/html-utils.js`).
- **Versão**: `manifest.json` e `package.json` precisam ter a mesma versão (o pre-push confere).

## Testes

- Cada teste deve falhar quando o comportamento observável muda; não valem testes que só
  executam código ou contam chamadas de mock.
- `tests/setup.js` é mínimo de propósito: **não** existe `chrome` global. Cada teste monta o
  seu com `createChromeMock` (`tests/fixtures/chrome-mock.js`).
- `createPopupDOM()` (`tests/fixtures/dom-factory.js`) carrega o `src/popup.html` real.
- Módulos com estado (`app.js`, `selector-engine.js`): `vi.resetModules()` + import dinâmico.
- Bug corrigido = teste que falhava antes.

## Fluxo de trabalho

- Hooks de Git em `.githooks/` (instalação: `git config core.hooksPath .githooks/git`):
  lint e testes dos arquivos alterados no commit; confirmação, `npm audit`, cobertura completa
  e versão no push. Veja `.githooks/README.md`.
- **Push só com autorização explícita da pessoa**, sempre a cada vez. O pre-push exige
  `CONFIRM_PUSH=true`, que só pode ser usado depois dessa autorização.
- Conventional Commits (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`); trabalhe
  em branch (`feature/`, `fix/`, `refactor/`, `docs/`, `chore/`), não direto na `main`.
- **A `main` é protegida** (ruleset no GitHub): só recebe mudanças por **pull request**, com o
  CI verde (`Test & Coverage`, `Lint (if configured)`, `Validate Manifest`,
  `Version Consistency`; `Mutation Testing` não é obrigatório). Não dá para enviar direto
  para a `main`, apagá-la nem reescrever o histórico. "Subir pra main" significa: enviar a
  branch (com autorização), abrir o PR com `gh pr create` e deixar a pessoa fazer o merge
  depois que o CI passar. Não faça o merge do PR por conta própria.
- Mudanças visuais: confira no navegador as larguras do popup (390 px), do painel lateral
  (300 a 640 px) e da aba (700 px ou mais).
