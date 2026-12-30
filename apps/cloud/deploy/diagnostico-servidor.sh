#!/usr/bin/env bash
# Saúde do servidor, só leitura: reinícios, atualizações, memória, disco, serviços e a leitura dos arquivos da versão.
# Não mostra nome de usuário, endereço, senha nem linha de comando de processo: o registro do GitHub é público.
# Uso pelo GitHub: "Read-only production server diagnostics", escopo servidor.
set -uo pipefail
export LC_ALL=C TZ=America/Bahia
base="$1"
section() { printf '\n--- %s ---\n' "$1"; }

echo '=== Servidor de produção (só leitura) ==='
section 'Reinícios'
echo "Ligado desde: $(uptime -s 2>/dev/null)"
echo "Núcleo em uso: $(uname -r)"
# "crash" quer dizer queda sem desligamento; "shutdown" antes de "reboot" quer dizer reinício pedido.
last -x -F reboot shutdown 2>/dev/null | awk 'NF && $1 != "wtmp" { print "  " $0 }' | head -12
if [ -f /var/run/reboot-required ]; then echo "Reinício pendente por atualização: sim ($(sort -u /var/run/reboot-required.pkgs 2>/dev/null | head -5 | paste -sd,))"; else echo 'Reinício pendente por atualização: não'; fi
echo "Reinício automático após atualização:"
grep -rhsE '^[[:space:]]*Unattended-Upgrade::Automatic-Reboot' /etc/apt/apt.conf.d 2>/dev/null | sed 's/^/  /' || true
section 'Fim do período anterior'
if journalctl -b -1 -n 1 --no-pager >/dev/null 2>&1; then
  journalctl -b -1 --no-pager -o short-iso -p warning -n 400 2>/dev/null | grep -iE 'oom|out of memory|panic|hung|watchdog|i/o error|reboot|power' | sed -E 's/([0-9]{1,3}\.){3}[0-9]{1,3}/x.x.x.x/g' | cut -c1-200 | tail -12
  journalctl -b -1 --no-pager -o short-iso -n 4000 2>/dev/null | grep -iE 'systemd-logind.*(reboot|power)|Reached target.*(Reboot|Shutdown)|systemd-shutdown|The system will reboot|unattended' | sed -E 's/([0-9]{1,3}\.){3}[0-9]{1,3}/x.x.x.x/g' | cut -c1-200 | tail -8
else echo '  registro do sistema sem acesso para esta conta'; fi
section 'Atualizações dos últimos dias'
grep -hE '^(Start-Date|Upgrade|Install)' /var/log/apt/history.log 2>/dev/null | cut -c1-260 | tail -16 || true
section 'Memória, carga e disco'
free -m | sed 's/^/  /'
echo "  carga: $(cut -d' ' -f1-3 /proc/loadavg), $(nproc) processador(es)"
df -h / | sed 's/^/  /'
grep -E '^(some|full)' /proc/pressure/memory /proc/pressure/io /proc/pressure/cpu 2>/dev/null | sed 's/^/  /'
grep -E '^(oom_kill|pswpin|pswpout) ' /proc/vmstat | sed 's/^/  /'
section 'Maiores programas em memória'
ps -eo rss=,comm= --sort=-rss | awk '{ m[$2] += $1; n[$2]++ } END { for (k in m) printf "  %6d MB  %s (%d)\n", m[k] / 1024, k, n[k] }' | sort -rn | head -14
section 'Serviços'
for unit in nginx mysql php8.5-fpm redis-server cron wg-quick@wg0 ufw; do printf '  %-14s %s, no arranque: %s\n' "$unit" "$(systemctl is-active "$unit" 2>/dev/null)" "$(systemctl is-enabled "$unit" 2>/dev/null)"; done
systemctl list-units --all --type=service --no-legend --plain 2>/dev/null | awk '$1 ~ /pm2/ { total++; if ($4 == "running" || $4 == "exited") up++ } END { printf "  pm2: %d de %d no ar\n", up, total }'
systemctl --failed --no-legend --plain 2>/dev/null | awk '{ n++ } END { printf "  serviços com falha: %d\n", n }'
section 'Leitura dos arquivos da versão'
release="$(readlink -f "$base/current")"
if [ -d "$release" ]; then
  cd "$release" || exit 0
  echo "  $(find app bootstrap config routes vendor public -type f | wc -l) arquivos, $(du -sm app bootstrap config routes vendor public --total 2>/dev/null | tail -1 | cut -f1) MB"
  for round in 1 2 3; do
    start="$(date +%s%N)"; find app bootstrap config routes vendor public -type f -print0 | xargs -0 cat > /dev/null
    echo "  leitura $round: $(( ($(date +%s%N) - start) / 1000000 )) ms"
  done
fi
echo '=== FIM ==='
