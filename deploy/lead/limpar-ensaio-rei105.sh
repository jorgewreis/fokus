#!/usr/bin/env bash
# Remove o contêiner MySQL esquecido de um ensaio antigo (banco rei105_smoke), autorizado pelo Jorge em 25/12/2026 (REI-751).
#
# Só remove depois de confirmar que ninguém o usa e de guardar uma cópia dele. Na dúvida, não mexe e diz o motivo.
# Uso, como root: bash limpar-ensaio-rei105.sh
set -euo pipefail

DB_NAME=rei105_smoke
OUT_DIR="${BACKUP_DIR:-/var/backups/rei105-ensaio}"
QUIET_DAYS=7
# shellcheck source=banco-em-conteiner.sh
source "$(cd "$(dirname "$0")" && pwd)/banco-em-conteiner.sh"
trap 'echo "PAROU: erro inesperado na linha $LINENO da limpeza do ${DB_NAME}."' ERR
keep() { echo "NÃO REMOVI o ${DB_NAME}: $*"; exit 3; }

[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || die "rode como root."
command -v docker >/dev/null 2>&1 || die "docker não encontrado."

found="$(containers_with_database "$DB_NAME")"
[ -n "$found" ] || { echo "O ${DB_NAME} já não está em execução. Nada a fazer."; exit 0; }
[ "$(wc -l <<<"$found")" -eq 1 ] || keep "há mais de um contêiner com ele."
id="${found%% *}"; process="${found##* }"
data="/proc/$process/cwd"
echo "Contêiner: $(docker inspect -f '{{.Name}}, imagem {{.Config.Image}}, criado em {{slice .Created 0 10}}' "$id" | sed 's,^/,,')"

others="$(find "$data/" -mindepth 1 -maxdepth 1 -type d ! -name '#*' ! -name '.*' -printf '%f\n' \
  | grep -vxE "mysql|sys|performance_schema|information_schema|lost\+found|${DB_NAME}" || true)"
[ -z "$others" ] || keep "o contêiner também guarda $(paste -sd, - <<<"$others")."
[ -z "$(find "$data/$DB_NAME/" -type f -mtime -"$QUIET_DAYS" -print -quit)" ] || keep "os dados mudaram nos últimos ${QUIET_DAYS} dias."

# Conexões na porta 3306 vindas de fora do próprio contêiner, abertas ou recém-encerradas (0A é só a espera por conexões).
# Sem IPv6, tcp6 não existe; tcp existe sempre, e sem ele não dá para saber.
[ -r "/proc/$process/net/tcp" ] || keep "não consegui ver as conexões dele."
open="$( { cat "/proc/$process/net/tcp"; cat "/proc/$process/net/tcp6" 2>/dev/null || true; } \
  | awk '$4 != "0A" && $2 ~ /:0CEA$/ && $3 !~ /^0100007F:/ && $3 !~ /^0000000000000000FFFF00000100007F:/ && $3 !~ /^00000000000000000000000001000000:/' | wc -l)"
[ "$open" -eq 0 ] || keep "há ${open} conexão(ões) recente(s) com ele."

project="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$id")"
if [ -n "$project" ] && [ "$(docker ps -q --filter "label=com.docker.compose.project=$project" | wc -l)" -gt 1 ]; then
  keep "ele faz parte do conjunto ${project}, que tem outros contêineres ligados."
fi
for other in $(docker ps -q --no-trunc); do
  [ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$other")" != "container:$id" ] || keep "outro contêiner depende da rede dele."
done

free="$(df --output=avail -B1 /var | tail -n 1 | tr -d ' ')"
[ "$free" -gt "$(( $(du -sb "$data/" | cut -f1) + 1073741824 ))" ] || keep "falta espaço para guardar a cópia antes."
install -d -m 700 "$OUT_DIR"
file="${OUT_DIR}/${DB_NAME}-$(date -u +%Y%m%d-%H%M%S).tar.gz"
umask 077
# Pausado, o MySQL não escreve enquanto os arquivos são guardados. Qualquer falha até a remoção o devolve como estava.
trap 'docker unpause "$id" >/dev/null 2>&1 || true; rm -f "$file.partial"' EXIT
docker pause "$id" >/dev/null
tar -C "$data/" --warning=no-file-ignored -czf "$file.partial" . || die "não consegui guardar a cópia; nada foi removido."
# Lista em arquivo de texto: com `grep -q` direto, o tar seria interrompido e pareceria ter falhado.
contents="$(tar -tzf "$file.partial")" || die "a cópia saiu com defeito; nada foi removido."
grep -q "^\./${DB_NAME}/." <<<"$contents" || die "a cópia não tem os dados do banco; nada foi removido."
mv "$file.partial" "$file"
docker unpause "$id" >/dev/null
trap - EXIT

# Só sai o volume da pasta de dados, que é o que foi guardado. Qualquer outro volume fica e é informado.
folder="$(readlink "$data")"; folder="${folder%/}"
volumes="$(docker inspect -f '{{range .Mounts}}{{if eq .Type "volume"}}{{.Destination}} {{.Name}}{{"\n"}}{{end}}{{end}}' "$id" | sed '/^$/d')"
docker stop -t 60 "$id" >/dev/null
docker rm "$id" >/dev/null
while read -r destination volume; do
  [ -n "$volume" ] || continue
  if [ "${destination%/}" != "$folder" ]; then
    echo "O volume ${volume} ficou: não é a pasta de dados e não foi copiado."
  else
    docker volume rm "$volume" >/dev/null 2>&1 || echo "O volume ${volume} ficou: outro contêiner o usa."
  fi
done <<<"$volumes"
echo "Removido. Uma cópia ficou em ${file} ($(( ($(stat -c %s "$file") + 1023) / 1024 )) KB)."
