#!/usr/bin/env bash
# Baixa um backup cifrado do remoto, confere os checksums, decifra com a chave privada `age` e restaura num banco de ensaio
# pelo restore-dev-database.sh (REI-688). A chave privada normalmente não fica no servidor: traga-a só para o ensaio e
# apague depois (o arquivo temporário sai sozinho ao fim).
#
# Uso, como root: bash restore-offsite-backup.sh <nome.sql.gz> <arquivo da chave privada age> [banco de ensaio]
#   nome.sql.gz      como aparece em `rclone ls <OFFSITE_REMOTE>` (sem o sufixo .age)
#   banco de ensaio  padrão fokus_<ambiente>_restore_ensaio, do mesmo ambiente do arquivo (regra do restore-dev-database.sh)
# Numa assinatura: OFFSITE_CONF=/root/.fokus-offsite-<sufixo>.env DROP_AFTER=1 (apaga a cópia ao fim) antes do comando.
set -euo pipefail

CONF="${OFFSITE_CONF:-/root/.fokus-offsite.env}"
ADMIN_CNF="${ADMIN_CNF:-/root/.fokus-restore-admin.cnf}"
HERE="$(cd "$(dirname "$0")" && pwd)"

die() { echo "ERRO: $*" >&2; exit 1; }
[[ "$(id -u)" -eq 0 ]] || die "rode como root."
[[ $# -ge 2 ]] || die "uso: $0 <nome.sql.gz> <chave privada age> [banco de ensaio]"
name="$1"; key="$2"
[[ "$name" =~ ^fokus_[a-z0-9]+-[0-9]{8}-[0-9]{6}\.sql\.gz$ ]] || die "nome inesperado: ${name}."
target="${3:-${name%%-*}_restore_ensaio}"
[[ -r "$key" ]] || die "chave privada ilegível: ${key}."
[[ -r "$CONF" ]] || die "configuração ausente: ${CONF}."
# shellcheck disable=SC1090
source "$CONF"
: "${OFFSITE_REMOTE:?OFFSITE_REMOTE ausente em ${CONF}}"
command -v age >/dev/null 2>&1 || die "age não encontrado."
command -v rclone >/dev/null 2>&1 || die "rclone não encontrado."

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
chmod 700 "$work"

for suffix in .age .age.sha256 .sha256; do rclone copyto "${OFFSITE_REMOTE}/${name}${suffix}" "$work/${name}${suffix}"; done
( cd "$work" && sha256sum -c --quiet "${name}.age.sha256" ) || die "o arquivo cifrado baixado não confere com o checksum."
age -d -i "$key" -o "$work/${name}" "$work/${name}.age"
( cd "$work" && sha256sum -c --quiet "${name}.sha256" ) || die "o backup decifrado não confere com o checksum original."
echo "Backup ${name} baixado e decifrado; restaurando em ${target}..."
ADMIN_CNF="$ADMIN_CNF" bash "$HERE/restore-dev-database.sh" "$work/${name}" "$target"
