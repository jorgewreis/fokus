#!/usr/bin/env bash
# Liga a cópia diária do banco do Fokus Lead, faz a primeira agora, remove o MySQL do ensaio REI-105 e confere tudo (REI-751).
#
# Rodar como root, a partir de uma cópia do repositório:
#   bash fokus/deploy/lead/preparar.sh
#
# Não pede senha e pode ser repetido. Instala /usr/local/lib/fokus-lead e fokus-lead-backup.{service,timer}.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
LIB=/usr/local/lib/fokus-lead
UNIT=fokus-lead-backup
[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || { echo "ERRO: rode como root." >&2; exit 1; }
for tool in docker systemctl python3; do
  command -v "$tool" >/dev/null || { echo "ERRO: ${tool} não encontrado." >&2; exit 1; }
done

echo "=== 1. Cópia do Fokus Lead ==="
install -d -o root -g root -m 755 "$LIB"
install -o root -g root -m 644 "$HERE/banco-em-conteiner.sh" "$LIB/banco-em-conteiner.sh"
install -o root -g root -m 755 "$HERE/copiar-banco.sh" "$LIB/copiar-banco.sh"
install -o root -g root -m 644 "$HERE/systemd/$UNIT.service" "$HERE/systemd/$UNIT.timer" /etc/systemd/system/
systemctl daemon-reload
# A primeira cópia já passa pelo systemd: prova o mesmo caminho que a de todo dia vai usar.
since="$(date '+%Y-%m-%d %H:%M:%S')"
copied=1
systemctl start "$UNIT.service" || copied=0
journalctl -u "$UNIT.service" --since "$since" -o cat --no-pager | grep -E '^(Cópia do Fokus Lead|ERRO)' || true
if [ "$copied" -eq 1 ]; then
  systemctl enable --now "$UNIT.timer" >/dev/null 2>&1
  echo "Cópia diária ligada: todo dia, por volta das 02:50, guarda 7 dias."
else
  echo "A cópia falhou; a diária NÃO foi ligada."
fi

echo
echo "=== 2. Limpeza do rei105_smoke ==="
cleaned=1
bash "$HERE/limpar-ensaio-rei105.sh" || cleaned=0

echo
bash "$HERE/../law-dev/conferir-copias.sh"
echo
if [ "$copied" -eq 1 ] && [ "$cleaned" -eq 1 ]; then
  echo "TUDO FEITO: cópia do Fokus Lead ligada e rei105_smoke resolvido."
else
  echo "FALTOU ALGO: veja as partes 1 e 2 acima."
  exit 1
fi
