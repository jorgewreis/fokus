#!/usr/bin/env bash
# Instala, como root, as operações do DEV do Fokus Law que a conta fokus_deploy pode executar (REI-534).
#
# Rode uma vez como root, a partir de uma cópia do repositório, e de novo quando os scripts mudarem:
#   bash deploy/law-dev/ops/install-ops.sh
#
# Efeito:
#   /usr/local/lib/fokus-law/            scripts de cópia, de dono root (fokus_deploy não consegue alterá-los)
#   /usr/local/sbin/fokus-law-*          cinco wrappers sem argumentos livres
#   /etc/sudoers.d/fokus-deploy          permite à conta fokus_deploy executar só esses cinco, como root
#   /etc/systemd/system/fokus-law-backup.{service,timer}   backup diário + cópia off-site (REI-688)
#   /root/.fokus-restore-admin.cnf       credencial administrativa do MySQL, pedida sem eco (modo 600)
#
# Assinatura (produção, REI-927), no mesmo servidor e sem tocar nas operações do DEV:
#   LAW_ENV=prod DEPLOY_USER=<usuário do site da assinatura> bash deploy/law-dev/ops/install-ops.sh
# instala wrappers, sudoers e timer próprios (sufixo -prod), com banco fokus_prod, conta fokus_backup_prod e pasta
# /var/backups/fokus-law-prod. LAW_ENV precisa ser igual ao LAW_PM2_SUFFIX de shared/deploy.env: é por ele que a
# publicação encontra o wrapper de backup.
set -euo pipefail

die() { echo "ERRO: $*" >&2; exit 1; }
[[ "$(id -u)" -eq 0 ]] || die "rode como root."

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO_LAW="$(cd "$HERE/.." && pwd)"
LIB=/usr/local/lib/fokus-law
LAW_ENV="${LAW_ENV:-}"
[[ -z "$LAW_ENV" || ( "$LAW_ENV" =~ ^[a-z][a-z0-9]{1,11}$ && "$LAW_ENV" != dev ) ]] \
  || { echo "ERRO: LAW_ENV deve ter de 2 a 12 letras minúsculas ou números, começar por letra e não ser 'dev' (o DEV é sem LAW_ENV)." >&2; exit 1; }
SUFFIX="${LAW_ENV:+-$LAW_ENV}"
DB_NAME="fokus_${LAW_ENV:-dev}"
BACKUP_DIR="/var/backups/fokus-law${SUFFIX}"
if [[ -z "$LAW_ENV" ]]; then
  DEPLOY_USER=fokus_deploy; SUDOERS=/etc/sudoers.d/fokus-deploy
else
  DEPLOY_USER="${DEPLOY_USER:-}"; SUDOERS="/etc/sudoers.d/fokus-law${SUFFIX}"
  [[ "$DEPLOY_USER" =~ ^[a-z][a-z0-9_-]*$ ]] || die "informe DEPLOY_USER, o usuário do site da assinatura ${LAW_ENV}."
  [[ "$DEPLOY_USER" != fokus_deploy && "$DEPLOY_USER" != law-fokus && "$DEPLOY_USER" != root ]] || die "a assinatura precisa de usuário próprio, diferente do DEV."
fi
ADMIN_CNF=/root/.fokus-restore-admin.cnf

id "$DEPLOY_USER" >/dev/null 2>&1 || die "conta ${DEPLOY_USER} não existe."
command -v mysql >/dev/null 2>&1 || die "cliente mysql não encontrado."
command -v visudo >/dev/null 2>&1 || die "visudo não encontrado."

install -d -o root -g root -m 755 "$LIB" /usr/local/sbin
install -o root -g root -m 755 "$REPO_LAW/check-server-node.sh" "$LIB/check-server-node.sh"
install -o root -g root -m 755 "$REPO_LAW/backup-dev-database.sh" "$LIB/backup-dev-database.sh"
install -o root -g root -m 755 "$REPO_LAW/restore-dev-database.sh" "$LIB/restore-dev-database.sh"
install -o root -g root -m 755 "$HERE/provision-backup-account.sh" "$LIB/provision-backup-account.sh"
install -o root -g root -m 755 "$REPO_LAW/offsite-backup.sh" "$LIB/offsite-backup.sh"
install -o root -g root -m 755 "$REPO_LAW/restore-offsite-backup.sh" "$LIB/restore-offsite-backup.sh"

# Wrappers: cada um executa um script fixo. Nenhum recebe argumentos da conta de deploy.
write_wrapper() { # $1 = nome; conteúdo em stdin
  local f="/usr/local/sbin/$1"
  cat >"$f"
  chown root:root "$f"
  chmod 755 "$f"
  echo "Instalado ${f}"
}

# Valores fixos deste ambiente, gravados dentro dos wrappers (o sudo descarta o ambiente de quem chama).
if [[ -z "$LAW_ENV" ]]; then
  environment=""
  write_wrapper fokus-law-check-node <<'WRAP'
#!/usr/bin/env bash
set -euo pipefail
exec bash /usr/local/lib/fokus-law/check-server-node.sh
WRAP
else
  environment="export LAW_ENV=${LAW_ENV} DB_NAME=${DB_NAME} BACKUP_CNF=/root/.fokus-backup-${LAW_ENV}.cnf BACKUP_DIR=${BACKUP_DIR} OFFSITE_CONF=/root/.fokus-offsite-${LAW_ENV}.env DROP_AFTER=1"
fi

write_wrapper "fokus-law-provision-backup${SUFFIX}" <<WRAP
#!/usr/bin/env bash
set -euo pipefail
${environment}
exec bash /usr/local/lib/fokus-law/provision-backup-account.sh
WRAP

write_wrapper "fokus-law-backup${SUFFIX}" <<WRAP
#!/usr/bin/env bash
set -euo pipefail
${environment}
exec bash /usr/local/lib/fokus-law/backup-dev-database.sh
WRAP

write_wrapper "fokus-law-offsite-backup${SUFFIX}" <<WRAP
#!/usr/bin/env bash
set -euo pipefail
${environment}
exec bash /usr/local/lib/fokus-law/offsite-backup.sh
WRAP

write_wrapper "fokus-law-restore-rehearsal${SUFFIX}" <<WRAP
#!/usr/bin/env bash
# Restaura o backup mais recente no banco de ensaio. Sem argumentos: o alvo é fixo.
set -euo pipefail
${environment}
latest="\$(find ${BACKUP_DIR} -maxdepth 1 -name '${DB_NAME}-*.sql.gz' -printf '%T@ %p\\n' | sort -n | tail -1 | cut -d' ' -f2-)"
[[ -n "\$latest" ]] || { echo "ERRO: nenhum backup em ${BACKUP_DIR}." >&2; exit 1; }
ADMIN_CNF=/root/.fokus-restore-admin.cnf exec bash /usr/local/lib/fokus-law/restore-dev-database.sh "\$latest" ${DB_NAME}_restore_ensaio
WRAP

# Sudoers: validado com visudo antes de instalar. Um erro aqui não deixa o arquivo ruim no lugar.
# No DEV, a conta de operações roda os cinco wrappers. Numa assinatura, o usuário do site (que publica) só pode pedir o
# backup que antecede as migrações: sem ele a publicação para. O resto da assinatura é só do root e do timer.
sudoers_tmp="$(mktemp)"
trap 'rm -f "$sudoers_tmp"' EXIT
{
  if [[ -z "$LAW_ENV" ]]; then
    echo "# Operações do DEV do Fokus Law (REI-534). Comandos fixos, sem argumentos livres."
    echo "Cmnd_Alias FOKUS_LAW_OPS = /usr/local/sbin/fokus-law-check-node, /usr/local/sbin/fokus-law-provision-backup, /usr/local/sbin/fokus-law-backup, /usr/local/sbin/fokus-law-offsite-backup, /usr/local/sbin/fokus-law-restore-rehearsal"
    echo "${DEPLOY_USER} ALL=(root) NOPASSWD: FOKUS_LAW_OPS"
  else
    echo "# Assinatura ${LAW_ENV} do Fokus Law (REI-927): só o backup antes de migrar, sem argumentos."
    echo "${DEPLOY_USER} ALL=(root) NOPASSWD: /usr/local/sbin/fokus-law-backup${SUFFIX} \"\""
  fi
} >"$sudoers_tmp"
visudo -cf "$sudoers_tmp" >/dev/null || die "sudoers inválido; nada foi alterado."
install -o root -g root -m 440 "$sudoers_tmp" "$SUDOERS"
visudo -c >/dev/null || die "visudo -c falhou após instalar ${SUDOERS}."
echo "Sudoers instalado e conferido: ${SUDOERS}"

# Timer do backup diário (dump local e depois cópia off-site). A cópia off-site exige o .env dela, age e rclone;
# sem eles o serviço falha na segunda etapa e o dump local continua existindo. Ver deploy/law-dev/README.md.
if command -v systemctl >/dev/null 2>&1; then
  unit="fokus-law-backup${SUFFIX}"
  for kind in service timer; do
    sed -e "s#\(/usr/local/sbin/fokus-law-[a-z-]*backup\)\$#\1${SUFFIX}#" -e "s#^Description=Fokus Law#&${LAW_ENV:+ (${LAW_ENV})}#" \
      "$REPO_LAW/systemd/fokus-law-backup.${kind}" >"/etc/systemd/system/${unit}.${kind}"
    chown root:root "/etc/systemd/system/${unit}.${kind}"; chmod 644 "/etc/systemd/system/${unit}.${kind}"
  done
  systemctl daemon-reload
  systemctl enable --now "${unit}.timer"
  echo "Timer instalado: $(systemctl list-timers "${unit}.timer" --no-pager --no-legend | head -1)"
else
  echo "AVISO: systemd não encontrado; agende o backup e a cópia off-site por outro meio." >&2
fi

# Credencial administrativa do MySQL: pedida sem eco e testada antes de ser aceita.
if [[ ! -s "$ADMIN_CNF" ]]; then
  read -rsp "Senha do usuário root do MySQL (não é exibida): " root_pw
  echo >&2
  [[ -n "$root_pw" ]] || die "senha vazia."
  # Valor entre aspas duplas, com barra invertida e aspas escapadas: senhas com #, \ ou espaços
  # nas bordas continuam válidas no arquivo de opções do MySQL.
  pw_escaped="${root_pw//\\/\\\\}"
  pw_escaped="${pw_escaped//\"/\\\"}"
  ( umask 077
    printf '[client]\nuser=root\npassword="%s"\nhost=127.0.0.1\nport=3306\nprotocol=TCP\n' "$pw_escaped" >"$ADMIN_CNF"
  )
  pw_escaped=""
  root_pw=""
  chown root:root "$ADMIN_CNF"; chmod 600 "$ADMIN_CNF"
  if ! mysql --defaults-extra-file="$ADMIN_CNF" -e 'SELECT 1;' >/dev/null 2>&1; then
    rm -f "$ADMIN_CNF"
    die "o MySQL não aceitou a senha; ${ADMIN_CNF} foi removido. Rode o script de novo."
  fi
  echo "Criado ${ADMIN_CNF} (modo 600) e conferido no MySQL."
else
  echo "${ADMIN_CNF} já existe; mantido."
fi

echo "Instalação concluída. Nenhuma senha foi exibida."
