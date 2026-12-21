# Hooks de Git do FakeData

Scripts executados pelo Git em `commit`, `push` e `merge`. Valem para qualquer pessoa ou
ferramenta (terminal, Claude Code, IDE), porque quem os dispara é o próprio Git.

## Instalação (opt-in)

```bash
git config core.hooksPath .githooks/git
```

Para desinstalar: `git config --unset core.hooksPath`.

Cada shim em `git/` (`pre-commit`, `pre-push`, `post-merge`) roda, em ordem alfabética, os
`.sh` da pasta de mesmo nome e para no primeiro que falhar. O `.gitattributes` fixa LF nesses
arquivos, para o bash não quebrar no Windows com `core.autocrlf=true`.

`core.hooksPath` substitui a pasta inteira de hooks: hooks que não existem aqui (como
`commit-msg`) deixam de rodar enquanto a configuração estiver ativa.

## Scripts

| Script | O que faz |
| --- | --- |
| `pre-commit/01-lint.sh` | `npm run lint`; bloqueia o commit se o ESLint falhar. |
| `pre-commit/02-test-changed.sh` | `vitest run --changed` quando há `src/*.js` ou `tests/*.js` no stage. |
| `pre-push/00-confirm-push.sh` | Só libera com `CONFIRM_PUSH=true` ou resposta `y` no terminal. |
| `pre-push/005-audit.sh` | `npm audit`; tenta `npm audit fix` (e `--force`) e bloqueia se sobrar vulnerabilidade ou se `package.json`/`package-lock.json` tiverem mudanças fora de commit, mesmo com o audit limpo. |
| `pre-push/01-full-test.sh` | `npm run test:coverage` (falha se a cobertura ficar abaixo dos limites). |
| `pre-push/02-version-check.sh` | Falha se a versão do `manifest.json` diferir da do `package.json`. |
| `post-merge/01-install-deps.sh` | `npm ci` quando o merge alterou o `package.json`. |
| `post-merge/02-clear-cache.sh` | Remove `coverage/`. |

## Confirmação de push

No `pre-push` o stdin traz as refs do push, então o script primeiro as consome e depois:

1. `CONFIRM_PUSH=true` no ambiente → libera;
2. há terminal (`/dev/tty`) → pergunta `y/N` (60 s) e bloqueia se a resposta não for `y`;
3. nenhum dos dois → bloqueia, explicando como aprovar.

```bash
CONFIRM_PUSH=true git push origin minha-branch
```

`CONFIRM_PUSH=true` é uma aprovação explícita: um agente só deve usá-la depois que a pessoa
autorizou o push. No Claude Code, o `.claude/settings.json` também faz todo `git push` pedir
confirmação. Os hooks são defesa em profundidade: `--no-verify` os ignora.
