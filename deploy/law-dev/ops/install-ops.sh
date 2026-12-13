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
set -euo pipefail

die() { echo "ERRO: $*" >&2; exit 1; }
[[ "$(id -u)" -eq 0 ]] || die "rode como root."

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO_LAW="$(cd "$HERE/.." && pwd)"
LIB=/usr/local/lib/fokus-law
DEPLOY_USER=fokus_deploy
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

write_wrapper fokus-law-check-node <<'WRAP'
#!/usr/bin/env bash
set -euo pipefail
exec bash /usr/local/lib/fokus-law/check-server-node.sh
WRAP

write_wrapper fokus-law-provision-backup <<'WRAP'
#!/usr/bin/env bash
set -euo pipefail
exec bash /usr/local/lib/fokus-law/provision-backup-account.sh
WRAP

write_wrapper fokus-law-backup <<'WRAP'
#!/usr/bin/env bash
set -euo pipefail
exec bash /usr/local/lib/fokus-law/backup-dev-database.sh
WRAP

write_wrapper fokus-law-offsite-backup <<'WRAP'
#!/usr/bin/env bash
set -euo pipefail
exec bash /usr/local/lib/fokus-law/offsite-backup.sh
WRAP

write_wrapper fokus-law-restore-rehearsal <<'WRAP'
#!/usr/bin/env bash
# Restaura o backup mais recente no banco de ensaio. Sem argumentos: o alvo é fixo.
set -euo pipefail
latest="$(find /var/backups/fokus-law -maxdepth 1 -name 'fokus_dev-*.sql.gz' -printf '%T@ %p\n' | sort -n | tail -1 | cut -d' ' -f2-)"
[[ -n "$latest" ]] || { echo "ERRO: nenhum backup em /var/backups/fokus-law." >&2; exit 1; }
ADMIN_CNF=/root/.fokus-restore-admin.cnf exec bash /usr/local/lib/fokus-law/restore-dev-database.sh "$latest" fokus_dev_restore_ensaio
WRAP

# Sudoers: validado com visudo antes de instalar. Um erro aqui não deixa o arquivo ruim no lugar.
sudoers_tmp="$(mktemp)"
trap 'rm -f "$sudoers_tmp"' EXIT
{
  echo "# Operações do DEV do Fokus Law (REI-534). Comandos fixos, sem argumentos livres."
  echo "Cmnd_Alias FOKUS_LAW_OPS = /usr/local/sbin/fokus-law-check-node, /usr/local/sbin/fokus-law-provision-backup, /usr/local/sbin/fokus-law-backup, /usr/local/sbin/fokus-law-offsite-backup, /usr/local/sbin/fokus-law-restore-rehearsal"
  echo "${DEPLOY_USER} ALL=(root) NOPASSWD: FOKUS_LAW_OPS"
} >"$sudoers_tmp"
visudo -cf "$sudoers_tmp" >/dev/null || die "sudoers inválido; nada foi alterado."
install -o root -g root -m 440 "$sudoers_tmp" /etc/sudoers.d/fokus-deploy
visudo -c >/dev/null || die "visudo -c falhou após instalar /etc/sudoers.d/fokus-deploy."
echo "Sudoers instalado e conferido: /etc/sudoers.d/fokus-deploy"

# Timer do backup diário (dump local e depois cópia off-site). A cópia off-site exige /root/.fokus-offsite.env, age e rclone;
# sem eles o serviço falha na segunda etapa e o dump local continua existindo. Ver deploy/law-dev/README.md.
if command -v systemctl >/dev/null 2>&1; then
  install -o root -g root -m 644 "$REPO_LAW/systemd/fokus-law-backup.service" /etc/systemd/system/fokus-law-backup.service
  install -o root -g root -m 644 "$REPO_LAW/systemd/fokus-law-backup.timer" /etc/systemd/system/fokus-law-backup.timer
  systemctl daemon-reload
  systemctl enable --now fokus-law-backup.timer
  echo "Timer instalado: $(systemctl list-timers fokus-law-backup.timer --no-pager --no-legend | head -1)"
else
  echo "AVISO: systemd não encontrado; agende backup-dev-database.sh e offsite-backup.sh por outro meio." >&2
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
