#!/usr/bin/env bash
# Copia o backup mais recente do banco, cifrado, para fora do VPS (REI-688, Etapa 1 do plano de 12/12/2026).
#
# Cifra com `age` para um destinatário público (AGE_RECIPIENT): a chave privada fica fora do servidor, com o Jorge, e sem
# ela ninguém que tome o bucket lê o conteúdo. Envia com `rclone` ao remoto configurado em /root/.config/rclone/rclone.conf
# (dono root, modo 600), por exemplo um bucket R2/S3 cuja credencial só escreve e lista. Apaga no remoto o que passou de
# OFFSITE_RETENTION_DAYS. Ao final, se BACKUP_HEARTBEAT_URL estiver definido, dá um toque no monitor (Uptime Kuma, monitor
# do tipo "push"): sem toque dentro do prazo, o monitor alerta.
#
# Configuração em /root/.fokus-offsite.env (dono root, modo 600):
#   OFFSITE_REMOTE=r2:fokus-law-backups/dev   # remoto:bucket/prefixo do rclone
#   AGE_RECIPIENT=age1...                       # chave PÚBLICA de quem restaura
#   OFFSITE_RETENTION_DAYS=90
#   BACKUP_HEARTBEAT_URL=https://.../api/push/xxxx?status=up   # opcional
#
# Uso, como root (pelo timer fokus-law-backup.timer, logo depois de backup-dev-database.sh): bash offsite-backup.sh
set -euo pipefail

CONF="${OFFSITE_CONF:-/root/.fokus-offsite.env}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/fokus-law}"
DB_NAME="${DB_NAME:-fokus_dev}"

die() { echo "ERRO: $*" >&2; exit 1; }
[[ "$(id -u)" -eq 0 ]] || die "rode como root."
[[ -r "$CONF" ]] || die "configuração ausente ou ilegível: ${CONF}."
[[ "$(stat -c %a "$CONF")" == "600" ]] || die "${CONF} precisa ter modo 600."
command -v age >/dev/null 2>&1 || die "age não encontrado (apt install age)."
command -v rclone >/dev/null 2>&1 || die "rclone não encontrado (https://rclone.org/install/)."

# shellcheck disable=SC1090
source "$CONF"
: "${OFFSITE_REMOTE:?OFFSITE_REMOTE ausente em ${CONF}}" "${AGE_RECIPIENT:?AGE_RECIPIENT ausente em ${CONF}}"
RETENTION_DAYS="${OFFSITE_RETENTION_DAYS:-90}"
[[ "$RETENTION_DAYS" =~ ^[1-9][0-9]*$ ]] || die "OFFSITE_RETENTION_DAYS deve ser inteiro positivo."

latest="$(find "$BACKUP_DIR" -maxdepth 1 -name "${DB_NAME}-*.sql.gz" -printf '%T@ %p\n' | sort -n | tail -1 | cut -d' ' -f2-)"
[[ -n "$latest" ]] || die "nenhum backup de ${DB_NAME} em ${BACKUP_DIR}."
name="$(basename "$latest")"
[[ -r "${latest}.sha256" ]] || die "checksum ausente: ${latest}.sha256."
( cd "$BACKUP_DIR" && sha256sum -c --quiet "${name}.sha256" ) || die "checksum local não confere para ${name}."

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
chmod 700 "$work"

age -r "$AGE_RECIPIENT" -o "$work/${name}.age" "$latest"
( cd "$work" && sha256sum "${name}.age" > "${name}.age.sha256" )
# O checksum do arquivo em claro também sobe: na restauração, confirma que a decifragem devolveu o backup original.
cp "${latest}.sha256" "$work/${name}.sha256"

rclone copyto "$work/${name}.age" "${OFFSITE_REMOTE}/${name}.age"
rclone copyto "$work/${name}.age.sha256" "${OFFSITE_REMOTE}/${name}.age.sha256"
rclone copyto "$work/${name}.sha256" "${OFFSITE_REMOTE}/${name}.sha256"
# Confere o que subiu (tamanho e hash, quando o remoto oferece) antes de dar o toque de "está salvo".
rclone check "$work" "$OFFSITE_REMOTE" --one-way --include "${name}*" >/dev/null
rclone delete "$OFFSITE_REMOTE" --min-age "${RETENTION_DAYS}d"

echo "Enviado ${name}.age para ${OFFSITE_REMOTE} (retenção ${RETENTION_DAYS} dias)."
if [[ -n "${BACKUP_HEARTBEAT_URL:-}" ]]; then
  curl -fsS -m 15 -o /dev/null "$BACKUP_HEARTBEAT_URL" || echo "AVISO: o toque no monitor falhou; o backup em si foi enviado." >&2
fi
