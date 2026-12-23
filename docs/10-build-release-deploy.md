# Spec: Build, Release e Deploy

## Visão Geral
Processo de build, versionamento, publicação na Chrome Web Store e pipeline CI/CD.

## Build e Empacotamento

### Chrome Extension (Manifest V3)
- **Sem build step** (módulos ESM carregados diretamente pelo navegador)
- Arquivos de origem = arquivos de produção
- Zip para Chrome Web Store exclui:
  `node_modules`, `tests`, `coverage`, `.git`, `.githooks`, `.claude`, `docs`,
  `scripts`, `*.md`, `vitest.config.js`, `eslint.config.js`, `stryker.config.json`,
  `chrome-manifest-schema.json`, `package*.json`, `.github`

### Validação do Manifest
```bash
npm run validate-manifest  # script Node + ajv 8 + chrome-manifest-schema.json
```

### Chrome Web Store Checklist
1. `npm run test:coverage` - passa com thresholds
2. `manifest.json` version incrementado
3. `package.json` version sincronizado
4. `CHANGELOG.md` atualizado
5. Zip package:
```bash
zip -r qatools-v{X.Y.Z}.zip . \
  -x "node_modules/*" "tests/*" "coverage/*" \
      ".git/*" ".githooks/*" ".claude/*" "docs/*" "scripts/*" "*.md" \
      "vitest.config.js" "eslint.config.js" "stryker.config.json" \
      "chrome-manifest-schema.json" "package*.json" ".github/*"
```
6. Upload no Developer Dashboard
7. Store listing: descrição, screenshots, privacy policy link
8. Submit for review

## Versionamento (SemVer)

### Regra de Ouro
`manifest.json` version **DEVE** coincidir com `package.json` version

### Versão Atual
- **1.0.1** (em ambos manifest.json e package.json)

### Tipos de Release
| Tipo | Quando | Exemplo |
|------|--------|---------|
| Patch | Bug fixes, small improvements | 1.0.1 -> 1.0.2 |
| Minor | New features, new data types, new mapping types | 1.0.1 -> 1.1.0 |
| Major | Breaking changes (manifest, storage schema, messaging) | 1.0.1 -> 2.0.0 |

### Arquivos de Versão
- `manifest.json`: `"version": "1.0.1"`
- `package.json`: `"version": "1.0.1"`

## CI/CD Pipeline (.github/workflows/ci.yml) — 5 Jobs

| Job | Steps |
|-----|-------|
| **test** | Node 22, npm ci, npm run test:coverage, upload coverage artifact |
| **mutation** | Node 22, npm ci, npm run test:mutation, upload reports/ (agendamento semanal e workflow_dispatch; limite de 240 min) |
| **lint** | npm run lint --if-present |
| **manifest-validation** | npm run validate-manifest (script Node + ajv 8 + schema local) |
| **version-consistency** | Compara manifest.json version vs package.json version (falha se mismatch) |

### Triggers
- Push/PR to main branch
- `schedule` semanal (domingo 06:00 UTC, 03:00 em Brasília)
- `workflow_dispatch` para execução manual (Actions → CI → Run workflow)
- Mutation testing roda apenas no agendamento semanal ou manualmente (leva de 1h a 3h); não roda em push nem em PR

## Privacy Policy (LGPD/GDPR)

### Princípios
- **Nenhum dado enviado para servidores** - tudo local
- **Permissões justificadas**: activeTab (acesso aba), scripting (injeção), storage (perfis), sidePanel (UI), debugger (árvore de acessibilidade na aba Acessibilidade, só durante a análise; ADR 019)
- **axe-core vendorizado**: ao subir a versão, `npm install --save-exact axe-core@x.y.z` e `npm run vendor:axe`; `tests/vendor-axe.test.js` confere a cópia
- **Dados coletados**: Perfis mapeamento, catálogo veículos, preferências (tema, UF, floating)
- **Direitos do usuário**: Exclusão via clear storage, sem telemetria, sem analytics

### Arquivos
- `PRIVACY_POLICY.md` - Política completa
- Link no footer da extensão e store listing

## Release Checklist (Pre-Release)

- [ ] Todos os testes passam (`npm run test:coverage`)
- [ ] Coverage: global >= 90% (lines/functions/statements) e >= 80% (branches); thresholds por arquivo >= 90% (vitest.config.js)
- [ ] Mutation score >= 60% (`npm run test:mutation`)
- [ ] Version bump em `manifest.json` E `package.json` (SemVer)
- [ ] `CHANGELOG.md` atualizado (Keep a Changelog format)
- [ ] Package zip validado
- [ ] Upload no Chrome Web Store Developer Dashboard
- [ ] Store listing: descrição, screenshots (popup, side panel, mapping), privacy policy link
- [ ] Submit for review

## Versionamento do Manifest (Histórico)

| Versão | Data | Mudanças |
|--------|------|----------|
| 1.0.0 | 2026-01-10 | Release inicial |
| 1.0.1 | 2026-01-15 | Side panel, dedicated tab, vehicle catalog, floating buttons, shortcuts, playground, profiles, theme, base URL grouping, legacy migration |

## Comandos Úteis

### Validar Manifest
```bash
npm run validate-manifest  # valida com ajv 8 e schema local
```

### Gerar Zip para Store
Não há script npm de empacotamento. Use o comando `zip -r` do checklist acima (POSIX) ou, no Windows, `Compress-Archive`/7-Zip com a mesma lista de exclusões.

### Verificar Versões
```bash
# Manifest
grep '"version"' manifest.json | sed 's/.*"version": "\(.*\)".*/\1/'

# Package
grep '"version"' package.json | sed 's/.*"version": "\(.*\)".*/\1/'
```

## Chrome Web Store - Store Listing

### Necessário
- Nome: QATools
- Nome curto (`short_name`): QAT
- Descrição curta: Kit de QA: gere dados de teste, preencha formulários, analise acessibilidade e desempenho e exporte APIs.
- Descrição detalhada: README.md adaptado
- Capturas de tela: Popup, Side Panel, Mapear campos (subaba Campos), Testar seletor, Gerar Dados
- Categoria: Developer Tools / Productivity
- Privacy Policy URL: link para PRIVACY_POLICY.md no GitHub

### Screenshots Recomendadas
1. Popup compacto (modo mapping)
2. Side panel aberto
3. Aba Gerar Dados (Pessoa/Veículo/Empresa)
4. Subaba Campos com a lista e a barra fixa
5. Subaba Testar seletor
6. Modal catálogo veículos
7. Perfis salvos

## Hooks de Git e Gate de Push — Configuração Atual

### `.githooks/` — hooks reais (opt-in)
Instalação manual (nada automático):
```bash
git config core.hooksPath .githooks/git
```
Os shims de `.githooks/git/` rodam, em ordem, os scripts da pasta de mesmo nome:
- `pre-commit`: lint e testes dos arquivos alterados
- `pre-push`: confirmação (`CONFIRM_PUSH=true` ou `y` no terminal), `npm audit`, cobertura completa e versão
- `post-merge`: `npm ci` se o `package.json` mudou; limpa `coverage/`

Detalhes em `.githooks/README.md`. O `.gitattributes` força LF nesses arquivos (o bash quebra
com CRLF no Windows quando `core.autocrlf=true`).

### `.claude/settings.json` — gate do agente
No Claude Code, `git push` (inclusive `git -C … push`, `git -c … push` e pelo PowerShell) está
em `permissions.ask`: o agente sempre pede confirmação antes de enviar.

## Limitações Conhecidas
- **`--no-verify`**: `git push --no-verify` ignora os hooks locais (comportamento do Git)
- **Aprovações persistentes**: "permitir sempre" no agente dispensa a pergunta seguinte; o hook de pre-push continua valendo
- **Aliases git**: `git p` (alias para push) não é reconhecido por regra de texto

## Arquivos Relacionados
- `manifest.json` - Configuração principal (version 1.0.1)
- `package.json` - Scripts, devDependencies, version 1.0.1
- `vitest.config.js` - Test config + coverage thresholds
- `stryker.config.json` - Mutation testing (módulos puros, score mínimo 60%)
- `.github/workflows/ci.yml` - Pipeline CI (5 jobs)
- `PRIVACY_POLICY.md` - Política privacidade
- `CHANGELOG.md` - Histórico versões (precisa entradas A1/A2)
- `README.md` - Documentação instalação/uso
- `.githooks/` - Hooks de Git (opt-in)
- `.claude/settings.json` - Permissões do Claude Code (push pede confirmação)
- `CLAUDE.md` - Instruções do projeto para o Claude Code
- `.gitattributes` - LF forçado