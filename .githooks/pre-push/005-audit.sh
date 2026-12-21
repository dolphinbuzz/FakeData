#!/bin/bash
# Pre-push: gate de vulnerabilidades de dependencia.
#
# O comando correto e `npm audit` (nao existe `git audit`). Fluxo:
#   1. `npm audit` sem vulnerabilidades        -> libera o push (exit 0), desde que
#      package.json e o lockfile nao tenham mudancas fora de commit (passo 5).
#   2. Com vulnerabilidades                    -> `npm audit fix` (correcao dentro dos ranges).
#   3. Reaudita; se ainda houver               -> `npm audit fix --force` (pode subir major).
#   4. Reaudita; se ainda houver               -> lista as dependencias vulneraveis e bloqueia.
#   5. Arquivos de dependencia com mudancas fora de commit (vindas das correcoes
#      acima ou de uma tentativa anterior)?      -> bloqueia para que o
#      lockfile corrigido seja commitado antes do push: o push envia commits, nao a
#      working tree, entao sem commit a correcao nao sobe junto com o codigo.
#
# Ordem: roda depois de 00-confirm-push.sh e antes de 01-full-test.sh (os testes
# devem rodar sobre as dependencias ja corrigidas).
#
# Saida: 0 = liberado (audit limpo e nada pendente de commit), 1 = bloqueado.

set -u

cd "$(git rev-parse --show-toplevel 2>/dev/null)" || exit 1

PKG_FILES=(package.json package-lock.json npm-shrinkwrap.json)
TMP_JSON="$(mktemp 2>/dev/null || echo ".audit.$$.json")"
trap 'rm -f "$TMP_JSON"' EXIT

# Le o total de vulnerabilidades do relatorio JSON do npm audit.
# Imprime o total (>=0) ou -1 quando o JSON nao pode ser lido.
read_total() {
  node -e '
    try {
      const a = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      const v = (a.metadata && a.metadata.vulnerabilities) || null;
      if (!v) { console.log(0); process.exit(0); }
      const total = (typeof v.total === "number")
        ? v.total
        : (v.info || 0) + (v.low || 0) + (v.moderate || 0) + (v.high || 0) + (v.critical || 0);
      console.log(total);
    } catch (e) { console.log(-1); }
  ' "$TMP_JSON" 2>/dev/null
}

# 0 = sem vulnerabilidades, 1 = com vulnerabilidades, 2 = erro ao auditar
audit_status() {
  npm audit --json > "$TMP_JSON" 2>/dev/null
  local rc=$?
  local total
  total="$(read_total)"

  if [ "$total" = "-1" ] || [ -z "$total" ]; then
    # JSON invalido (ex.: falha de rede/lockfile): decide pelo exit code do npm.
    if [ "$rc" -eq 0 ]; then echo 0; elif [ "$rc" -eq 1 ]; then echo 1; else echo 2; fi
    return
  fi

  if [ "$total" -gt 0 ]; then echo 1; else echo 0; fi
}

# Lista dependencia, severidade, origem (via) e disponibilidade de correcao.
print_details() {
  node -e '
    const fs = require("fs");
    let audit;
    try { audit = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); }
    catch (e) { console.log("(nao foi possivel ler o relatorio JSON do npm audit)"); process.exit(0); }
    const vulns = audit.vulnerabilities || {};
    const names = Object.keys(vulns);
    if (names.length === 0) { console.log("(sem dependencias vulneraveis no relatorio)"); process.exit(0); }
    console.log("Dependencias vulneraveis restantes:");
    for (const name of names) {
      const v = vulns[name] || {};
      const via = (v.via || []).map((x) => (typeof x === "string" ? x : (x.title || x.name || "advisory"))).join("; ");
      let fix = "nao disponivel";
      if (v.fixAvailable === true) fix = "disponivel (npm audit fix)";
      else if (v.fixAvailable && typeof v.fixAvailable === "object") {
        fix = `disponivel em ${v.fixAvailable.name}@${v.fixAvailable.version}` + (v.fixAvailable.isSemVerMajor ? " (major)" : "");
      }
      console.log(`- ${name} [${v.severity || "?"}] range: ${v.range || "?"} | via: ${via || "?"} | correcao: ${fix}`);
    }
    const meta = (audit.metadata && audit.metadata.vulnerabilities) || {};
    const parts = ["info", "low", "moderate", "high", "critical"].map((k) => `${k}=${meta[k] || 0}`);
    console.log(`Totais: ${parts.join(", ")}`);
  ' "$TMP_JSON" 2>/dev/null
}

# 0 = algum arquivo versionado de dependencia foi alterado na working tree
pkg_changed() {
  git status --porcelain -- "${PKG_FILES[@]}" 2>/dev/null | grep -q .
}

echo "Auditando dependencias (npm audit)..."
status="$(audit_status)"

if [ "$status" -eq 2 ]; then
  echo "ERRO: nao foi possivel executar 'npm audit' (rede, lockfile ausente ou npm indisponivel)." >&2
  echo "Push bloqueado: o gate de vulnerabilidades precisa rodar. Corrija o ambiente e tente novamente." >&2
  exit 1
fi

if [ "$status" -eq 0 ]; then
  # Audit limpo sobre a working tree nao basta: o push envia commits. Se package.json
  # ou o lockfile tem mudancas fora de commit (por exemplo, um `npm audit fix` de uma
  # tentativa anterior), o audit local passa mas o lockfile commitado continua
  # vulneravel e o CI falha. Bloqueia ate commitar ou descartar essas mudancas.
  if pkg_changed; then
    echo "" >&2
    echo "PUSH BLOQUEADO: npm audit passou na working tree, mas ha mudancas fora de commit em:" >&2
    git status --porcelain -- "${PKG_FILES[@]}" >&2
    echo "O push envia commits, nao a working tree: o CI audita o lockfile commitado." >&2
    echo "Investigue com 'git diff -- package.json package-lock.json', faca commit (ou descarte) e rode o push novamente." >&2
    exit 1
  fi
  echo "npm audit: nenhuma vulnerabilidade encontrada."
  exit 0
fi

echo "npm audit: vulnerabilidades encontradas. Tentando 'npm audit fix'..."
npm audit fix || true
status="$(audit_status)"

if [ "$status" -eq 1 ]; then
  echo "Ainda ha vulnerabilidades. Tentando 'npm audit fix --force'..."
  npm audit fix --force || true
  status="$(audit_status)"
fi

if [ "$status" -eq 2 ]; then
  echo "ERRO: falha ao reauditar apos as correcoes." >&2
  exit 1
fi

if [ "$status" -eq 1 ]; then
  echo "" >&2
  echo "PUSH BLOQUEADO: ainda existem vulnerabilidades apos 'audit fix' e 'audit fix --force'." >&2
  print_details >&2
  echo "" >&2
  echo "Revise as dependencias acima. Opcoes usuais de correcao manual:" >&2
  echo "  - ajustar 'overrides' no package.json para forcar a versao corrigida da dependencia transitiva;" >&2
  echo "  - atualizar/substituir a biblioteca que introduz a dependencia vulneravel;" >&2
  echo "  - se a correcao exigir major, avalie o impacto e faca o upgrade de forma controlada." >&2
  echo "Depois rode o push novamente." >&2
  exit 1
fi

# status 0: audit limpo. Se as correcoes alteraram arquivos versionados, o push
# ainda nao pode subir a correcao (push envia commits, nao a working tree).
if pkg_changed; then
  echo "" >&2
  echo "PUSH BLOQUEADO: as correcoes de dependencia alteraram arquivos versionados:" >&2
  git status --porcelain -- "${PKG_FILES[@]}" >&2
  echo "Faca commit do lockfile/dependencias corrigidos e rode o push novamente." >&2
  exit 1
fi

echo "npm audit: nenhuma vulnerabilidade encontrada apos as correcoes."
exit 0
