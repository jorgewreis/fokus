#!/usr/bin/env bash
# Copia o banco do Fokus Lead, que roda em contêiner e por isso fica fora da cópia do CloudPanel (REI-751).
#
# Roda todo dia pelo systemd (fokus-lead-backup.timer), instalado por preparar.sh. Para uma cópia avulsa, como root:
#   systemctl start fokus-lead-backup.service
#
# A senha nunca sai do contêiner: o próprio contêiner a tem no ambiente e a usa lá dentro. Este roteiro não a lê nem mostra.
# Saída: /var/backups/fokus-lead/fokuslead-AAAAMMDD-HHMMSS.sql.gz (dono root, modo 600), com .sha256.
# Retenção: 7 dias. As antigas só são apagadas depois que a cópia nova ficou pronta e inteira.
set -euo pipefail

DB_NAME=fokuslead
OUT_DIR="${BACKUP_DIR:-/var/backups/fokus-lead}"
RETENTION_DAYS=7
# shellcheck source=banco-em-conteiner.sh
source "$(cd "$(dirname "$0")" && pwd)/banco-em-conteiner.sh"

[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || die "rode como root."
command -v docker >/dev/null 2>&1 || die "docker não encontrado."

found="$(containers_with_database "$DB_NAME")"
[ -n "$found" ] || die "nenhum contêiner em execução tem o banco ${DB_NAME}."
[ "$(wc -l <<<"$found")" -eq 1 ] || die "mais de um contêiner tem o banco ${DB_NAME}; não sei qual copiar."
id="${found%% *}"

install -d -m 700 "$OUT_DIR"
exec 9>"$OUT_DIR/.trava"
flock -n 9 || die "outra cópia está em andamento."
file="${OUT_DIR}/${DB_NAME}-$(date -u +%Y%m%d-%H%M%S).sql.gz"
tmp="${file}.partial"
trap 'rm -f "$tmp" "$tmp.erro"' EXIT

# Executado dentro do contêiner. MYSQL_PWD evita a senha na linha de comando.
inside='
dump="$(command -v mariadb-dump || command -v mysqldump)" || exit 91
client="$(command -v mariadb || command -v mysql)" || exit 91
value() { eval "file=\${$1_FILE:-}"; if [ -n "$file" ]; then cat "$file"; else eval "printf %s \"\${$1:-}\""; fi; }
enter() { [ -n "$2" ] && MYSQL_PWD="$2" "$client" --user="$1" --batch --execute="SELECT 1" "$database" >/dev/null 2>&1; }
database="$1"
for kind in MARIADB MYSQL; do
  for user in root "$(value "${kind}_USER")"; do
    [ -n "$user" ] || continue
    if [ "$user" = root ]; then pass="$(value "${kind}_ROOT_PASSWORD")"; else pass="$(value "${kind}_PASSWORD")"; fi
    enter "$user" "$pass" || continue
    MYSQL_PWD="$pass" exec "$dump" --user="$user" --single-transaction --quick --triggers --events --routines \
      --no-tablespaces --hex-blob --default-character-set=utf8mb4 --databases "$database"
  done
done
exit 92'

umask 077
status=0
docker exec "$id" sh -c "$inside" sh "$DB_NAME" 2>"$tmp.erro" | gzip -9 >"$tmp" || status=$?
if [ "$status" -ne 0 ]; then
  numbers="$(grep -oE '(error: |ERROR |Couldn.t execute .*\()[0-9]{4}' "$tmp.erro" | grep -oE '[0-9]{4}$' | sort -u | paste -sd, - || true)"
  case "$status" in
    91) die "o contêiner não tem o programa de cópia." ;;
    92) die "o banco recusou as contas configuradas no contêiner." ;;
    *) die "a cópia falhou (código ${status}${numbers:+, erro ${numbers}})." ;;
  esac
fi
gzip -t "$tmp" || die "arquivo corrompido; cópia descartada."
# O programa de cópia só escreve esta última linha quando chega ao fim.
gzip -dc "$tmp" | tail -n 1 | grep -q '^-- Dump completed' || die "cópia incompleta; descartada."
tables="$(gzip -dc "$tmp" | grep -c '^CREATE TABLE' || true)"
[ "$tables" -gt 0 ] || die "a cópia não tem nenhuma tabela; descartada."
mv "$tmp" "$file"
( cd "$OUT_DIR" && sha256sum "${file##*/}" >"${file##*/}.sha256" )

removed=0
while IFS= read -r old; do
  rm -f -- "$old" "$old.sha256"
  removed=$((removed + 1))
  # Meia hora de folga: o horário do agendamento varia um pouco de um dia para o outro.
done < <(find "$OUT_DIR" -maxdepth 1 -name "${DB_NAME}-*.sql.gz" -mmin +"$((RETENTION_DAYS * 1440 - 30))" ! -samefile "$file" -print)
echo "Cópia do Fokus Lead pronta: ${tables} tabelas, $(( ($(stat -c %s "$file") + 1023) / 1024 )) KB. Antigas apagadas: ${removed}."
