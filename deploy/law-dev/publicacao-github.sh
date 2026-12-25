#!/usr/bin/env bash
# Etapa 6 do plano de produção do Fokus Law: prepara a chave de publicação e cadastra no GitHub o environment `law-prod` (REI-694).
#
# Rodar como root, a partir de uma cópia do repositório, depois de copias-producao.sh:
#   bash fokus/deploy/law-dev/publicacao-github.sh
#
# Trabalha em segundo plano: se a tela cair (o celular fecha o terminal ao trocar de aba), ele continua. O mesmo comando
# volta a acompanhar enquanto ele trabalha; com "ver" no fim, mostra o último resultado.
#
# Pode ser repetido: cada execução troca a chave e só aposenta a anterior depois que o GitHub recebeu a nova.
# O login é por código, digitado pelo Jorge no site do GitHub. Esse acesso vale para a conta inteira, por isso fica numa pasta
# temporária e é revogado no fim, também quando algo falha. A chave privada só existe no servidor até ser cadastrada.
# Não publica nada, não mostra segredos e não muda quem precisa aprovar uma publicação.
# As aspas simples dos trechos executados como o usuário do site são de propósito.
# shellcheck disable=SC2016
set -euo pipefail
umask 077

REPO=jorgewreis/fokus
OWNER="${REPO%%/*}"
ENVIRONMENT=law-prod
SITE_USER=law-fokus-prod
LAW_PATH="/home/$SITE_USER/law-modulo"
ORIGIN=https://law.fokuscloud.com.br
HOST_KEY="${SSH_HOST_KEY:-/etc/ssh/ssh_host_ed25519_key.pub}"
KEY_TAG=github-law-prod
# Cliente oficial do GitHub, usado só durante a execução. A soma vem de gh_<versão>_checksums.txt da própria versão.
GH_VERSION=2.89.0
GH_SHA256=d0422caade520530e76c1c558da47daebaa8e1203d6b7ff10ad7d6faba3490d8

LOG="${FOKUS_ROOT:-/root}/.fokus-etapa6.log"

die() { echo "PAROU: $*" >&2; exit 1; }
if [ "${1:-}" = ver ] && [ $# -eq 1 ]; then
  [ -s "$LOG" ] || die "este comando ainda não foi executado."
  cat "$LOG"; exit 0
fi
if [ "${1:-}" != trabalhar ]; then
  [ $# -eq 0 ] || { echo "Uso: bash $0 [ver]" >&2; exit 2; }
  [ "$(id -u)" -eq 0 ] || die "rode como root."
  for tool in setsid flock; do command -v "$tool" >/dev/null 2>&1 || die "${tool} não encontrado."; done
  exec 9>"$LOG.trava"
  if flock -n 9; then
    : >"$LOG"
    setsid bash "$0" trabalhar </dev/null >>"$LOG" 2>&1 & worker=$!
    echo "$worker" >"$LOG.pid"
    exec 9>&-
    trap 'kill -TERM -- "-$worker" 2>/dev/null || true' INT
    tail -n +1 -f --pid="$worker" "$LOG" || true
    status=0; wait "$worker" || status=$?
    exit "$status"
  fi
  exec 9>&-
  echo "Já em andamento; acompanhando."
  exec tail -n +1 -f --pid="$(cat "$LOG.pid")" "$LOG"
fi

work=""; label=""; key_added=0; key_stored=0
unset GH_TOKEN GITHUB_TOKEN GH_HOST GH_REPO GH_DEBUG DEBUG

as_site() { runuser -u "$SITE_USER" -- bash -c "$1" _ "${@:2}"; }

# Tira do authorized_keys as chaves desta rotina. $1 = "so" (só a etiqueta $2) ou "menos" (todas, menos a etiqueta $2).
drop_keys() {
  as_site 'set -eu; umask 077; file="$HOME/.ssh/authorized_keys"; [ -f "$file" ] || exit 0
    next="$(mktemp "$HOME/.ssh/.chaves.XXXXXX")"
    awk -v mode="$1" -v label="$2" -v tag="$3" '\''{ last = $NF; ours = index(last, tag "-") == 1
      drop = mode == "so" ? last == label : ours && last != label
      if (!drop) print }'\'' "$file" >"$next"
    mv "$next" "$file"' "$1" "$2" "$KEY_TAG"
}

revoke() { # Cancela no GitHub o acesso dado pelo código. O token vai pela entrada padrão, nunca nos argumentos.
  local token code
  token="$("$gh" auth token --hostname github.com 2>/dev/null || true)"
  [ -n "$token" ] || return 0
  code="$(printf '{"credentials":["%s"]}' "$token" | curl -sS -m 30 -o /dev/null -w '%{http_code}' -X POST \
    -H 'Accept: application/vnd.github+json' -H 'Content-Type: application/json' --data-binary @- \
    https://api.github.com/credentials/revoke 2>/dev/null || true)"
  if [ "$code" = 202 ]; then
    echo "Acesso ao GitHub cancelado. O GitHub avisa isso por e-mail; é o esperado."
  else
    echo "ATENÇÃO: não consegui cancelar o acesso. No GitHub, abra Settings, Applications, Authorized OAuth Apps, GitHub CLI e toque em Revoke."
  fi
}
finish() {
  local status=$?
  trap - EXIT
  set +e
  if [ -n "$work" ]; then
    [ -z "${gh:-}" ] || revoke
    if [ "$key_added" -eq 1 ] && [ "$key_stored" -eq 0 ]; then drop_keys so "$label"; echo "A chave nova foi retirada do servidor."; fi
    rm -rf "$work"
  fi
  if [ "$status" -ne 0 ]; then echo; echo "ETAPA 6 NÃO CONCLUÍDA. Nada foi publicado; pode rodar de novo."; fi
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT TERM HUP

for tool in curl tar sha256sum ssh ssh-keygen runuser ip base64 awk; do
  command -v "$tool" >/dev/null 2>&1 || die "${tool} não encontrado."
done

echo "=== 1. Chave de publicação ==="
id "$SITE_USER" >/dev/null 2>&1 || die "o usuário ${SITE_USER} não existe; falta a etapa 3."
as_site 'test -f "$1/shared/api.env"' "$LAW_PATH" || die "a pasta do Law de produção não está pronta; falta a etapa 3."
[ -r "$HOST_KEY" ] || die "não achei a identificação SSH deste servidor."
address="$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1)"
case "$address" in
  '' | 10.* | 127.* | 169.254.* | 192.168.* | 172.1[6-9].* | 172.2[0-9].* | 172.3[01].*) die "não descobri o endereço público deste servidor." ;;
esac

work="$(mktemp -d)"
label="$KEY_TAG-$(date +%Y%m%d%H%M%S)"
ssh-keygen -q -t ed25519 -N '' -C "$label" -f "$work/chave"
awk -v host="$address" '{ print host, $1, $2 }' "$HOST_KEY" >"$work/known_hosts"
# restrict: a chave só executa comandos e envia arquivos; sem túnel, sem terminal interativo.
key_added=1
as_site 'set -eu; umask 077; mkdir -p "$HOME/.ssh"; file="$HOME/.ssh/authorized_keys"
  if [ -s "$file" ] && [ -n "$(tail -c 1 "$file")" ]; then echo >>"$file"; fi
  printf "restrict %s\n" "$1" >>"$file"; chmod 700 "$HOME/.ssh"; chmod 600 "$file"' "$(cat "$work/chave.pub")"
# Entra do mesmo jeito que a publicação: mesmo endereço, porta 22, identificação conferida e sem terminal.
missing="$(ssh -F /dev/null -i "$work/chave" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes \
  -o UserKnownHostsFile="$work/known_hosts" -o ConnectTimeout=20 "$SITE_USER@$address" bash -s -- "$LAW_PATH" <<'REMOTE'
for file in api.env web.env migrate.env; do [ -r "$1/shared/$file" ] || echo "$file"; done
for tool in rsync node pm2; do command -v "$tool" >/dev/null 2>&1 || echo "$tool"; done
[ -w "$1" ] || echo "permissão para gravar na pasta do Law"
REMOTE
)" || die "a chave nova não conseguiu entrar no servidor."
echo "Criada e testada: ela entra no servidor como a publicação vai entrar."

echo; echo "=== 2. Login no GitHub ==="
[ "$(uname -m)" = x86_64 ] || die "este servidor não é do tipo esperado (x86_64)."
curl -fsSL -m 180 -o "$work/gh.tgz" "https://github.com/cli/cli/releases/download/v$GH_VERSION/gh_${GH_VERSION}_linux_amd64.tar.gz" \
  || die "não consegui baixar o programa do GitHub."
echo "$GH_SHA256  $work/gh.tgz" | sha256sum --check --status || die "o programa baixado do GitHub não confere com o oficial."
tar -xzf "$work/gh.tgz" -C "$work" --no-same-owner
gh="$work/gh_${GH_VERSION}_linux_amd64/bin/gh"
export GH_CONFIG_DIR="$work/config" GH_PROMPT_DISABLED=1 GH_NO_UPDATE_NOTIFIER=1
mkdir "$GH_CONFIG_DIR"
cat <<'TXT'
No celular, em outra aba do navegador:
  1. Abra github.com/login/device
  2. Entre na sua conta, digite o código abaixo e autorize "GitHub CLI"
O código tem 8 caracteres e vale 15 minutos. O comando continua sozinho,
mesmo que esta tela feche. Para voltar a ver, rode o mesmo comando.

TXT
"$gh" auth login --hostname github.com --git-protocol https --web --insecure-storage --skip-ssh-key </dev/null \
  || die "o login não foi concluído."
login="$("$gh" api user --jq .login)" || die "o GitHub não respondeu depois do login."
[ "$login" = "$OWNER" ] || die "o login foi feito com outra conta do GitHub."
reviewers="$("$gh" api "repos/$REPO/environments/$ENVIRONMENT" --jq '[.protection_rules[]? | select(.type == "required_reviewers")] | length')" \
  || die "não achei o ambiente ${ENVIRONMENT} no GitHub."

echo; echo "=== 3. Cadastro ==="
variable() { "$gh" variable set "$1" --env "$ENVIRONMENT" --repo "$REPO" --body "$2" >/dev/null || die "o GitHub recusou a variável $1."; }
secret() { "$gh" secret set "$1" --env "$ENVIRONMENT" --repo "$REPO" >/dev/null || die "o GitHub recusou o segredo $1."; }
variable LAW_WEB_ORIGIN "$ORIGIN"
variable LAW_FRAME_ANCESTORS "$ORIGIN"
variable LAW_LEGACY_SITE_ORIGIN off
printf '%s' "$address" | secret LAW_SSH_HOST
printf '%s' "$SITE_USER" | secret LAW_SSH_USER
printf '%s' "$LAW_PATH" | secret LAW_PATH
secret LAW_SSH_KNOWN_HOSTS <"$work/known_hosts"
# A chave vai por último: até aqui, a anterior continua valendo. Uma resposta perdida pode esconder um cadastro feito,
# então, a partir do envio, a chave nova não é mais retirada.
key_stored=1
base64 -w0 "$work/chave" | secret LAW_SSH_KEY_B64

names="$("$gh" secret list --env "$ENVIRONMENT" --repo "$REPO" --json name --jq '.[].name')" || die "não consegui conferir os segredos."
for name in LAW_SSH_KEY_B64 LAW_SSH_HOST LAW_SSH_USER LAW_SSH_KNOWN_HOSTS LAW_PATH; do
  grep -qx "$name" <<<"$names" || die "o segredo $name não apareceu no GitHub."
done
values="$("$gh" variable list --env "$ENVIRONMENT" --repo "$REPO" --json name,value --jq '.[] | .name + "=" + .value')" \
  || die "não consegui conferir as variáveis."
for pair in "LAW_WEB_ORIGIN=$ORIGIN" "LAW_FRAME_ANCESTORS=$ORIGIN" LAW_LEGACY_SITE_ORIGIN=off; do
  grep -qxF "$pair" <<<"$values" || die "a variável ${pair%%=*} não ficou com o valor certo."
done
drop_keys menos "$label"
echo "Cinco segredos e três variáveis cadastrados e conferidos."
if [ "$reviewers" -gt 0 ]; then
  echo "Publicar em produção continua pedindo a sua aprovação no GitHub."
else
  echo "ATENÇÃO: o ambiente não pede aprovação. A próxima mudança do Law na main será publicada sozinha."
fi

echo; echo "=== 4. Encerramento ==="
revoke; gh=""
echo
if [ -z "$missing" ]; then
  echo "ETAPA 6: GITHUB PRONTO."
else
  echo "GITHUB PRONTO, mas a publicação não encontraria no servidor: $(paste -sd, <<<"$missing")."
fi
