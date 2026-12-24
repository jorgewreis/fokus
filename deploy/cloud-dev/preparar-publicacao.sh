#!/usr/bin/env bash
# Prepara o servidor para a publicação automática do Cloud DEV (.github/workflows/fokus-cloud-dev-deploy.yml).
# Rodar como root no VPS:
#   bash preparar-publicacao.sh            cria as chaves, autoriza o acesso e testa (pode repetir sem duplicar nada)
#   bash preparar-publicacao.sh mostrar    mostra, um por vez, os valores para cadastrar no GitHub (environment cloud-dev)
#   bash preparar-publicacao.sh apagar     apaga do servidor as cópias das chaves privadas, depois de cadastradas
# Não reabre portas, não reinicia o WireGuard e não mexe no peer de produção (.4) nem no da Vara (.3).
set -euo pipefail
MODE="${1:-preparar}"
SITE_USER=fokuscloud-dev
WG_IF=wg0
WG_CONF="${WG_CONF:-/etc/wireguard/$WG_IF.conf}"
WG_HOST=10.222.231.1
WG_PORT=51820
WG_NET=10.222.231
# A mesma de apps/cloud/deploy/wireguard_ci.py (pública); se o servidor usar outra, ela entra na lista de valores.
DEFAULT_PEER=83ZQWbfYaFvwvemWMrnmRLO9V5tGfisfapOFFTBtgEs=
KEYS="${KEYS:-/root/cloud-dev-publicacao}"
HOST_KEY="${HOST_KEY:-/etc/ssh/ssh_host_ed25519_key.pub}"

fail() { echo "ERRO: $*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || fail "rode como root."

preparar() {
  local home shell pub addr used n server_pub public_ip auth line stamp
  for c in wg ssh ssh-keygen base64 getent; do command -v "$c" >/dev/null || fail "$c não encontrado."; done
  [ -f "$WG_CONF" ] || fail "$WG_CONF não existe."
  wg show "$WG_IF" >/dev/null || fail "a interface $WG_IF não está ativa."
  [ "$(wg show "$WG_IF" listen-port)" = "$WG_PORT" ] || fail "o WireGuard não escuta na porta $WG_PORT."
  home="$(getent passwd "$SITE_USER" | cut -d: -f6)"; shell="$(getent passwd "$SITE_USER" | cut -d: -f7)"
  [ -n "$home" ] && [ -d "$home/fokus/.git" ] || fail "a conta $SITE_USER ou a pasta fokus dela não existe."
  case "$shell" in */nologin|*/false|'') fail "a conta $SITE_USER não permite entrar por SSH (shell $shell)." ;; esac
  [ -f "$HOST_KEY" ] || fail "$HOST_KEY não existe."

  umask 077
  install -d -m 700 "$KEYS"

  echo "1/4 Chave e endereço próprios na rede privada"
  [ -s "$KEYS/wg.key" ] || wg genkey > "$KEYS/wg.key"
  pub="$(wg pubkey < "$KEYS/wg.key")"
  addr="$(wg show "$WG_IF" allowed-ips | awk -v k="$pub" '$1==k{print $2}' | cut -d/ -f1)"
  # Execução anterior interrompida entre gravar o arquivo e ativar: vale o endereço já gravado.
  if [ -z "$addr" ] || [ "$addr" = "(none)" ]; then
    addr="$(awk -v k="$pub" '/^\[/{hit=0} $1=="PublicKey"&&$3==k{hit=1} hit&&$1=="AllowedIPs"{split($3,a,"/"); print a[1]; exit}' "$WG_CONF")"
  fi
  if [ -z "$addr" ]; then
    addr=""
    used="$(wg show "$WG_IF" allowed-ips; cat "$WG_CONF")"
    for n in $(seq 5 30); do
      grep -qE "(^|[^0-9.])10\.222\.231\.$n([^0-9]|\$)" <<< "$used" || { addr="$WG_NET.$n"; break; }
    done
    [ -n "$addr" ] || fail "nenhum endereço livre entre $WG_NET.5 e $WG_NET.30."
  fi
  if ! grep -qF "$pub" "$WG_CONF"; then
    stamp="$(date +%Y%m%d%H%M%S)"
    cp -p "$WG_CONF" "$WG_CONF.bak-$stamp"
    printf '\n[Peer]\n# Fokus Cloud DEV: GitHub Actions\nPublicKey = %s\nAllowedIPs = %s/32\n' "$pub" "$addr" >> "$WG_CONF"
    echo "   Cópia anterior: $WG_CONF.bak-$stamp"
  fi
  # Entra em vigor sem reiniciar: as outras conexões da rede privada não caem.
  wg set "$WG_IF" peer "$pub" allowed-ips "$addr/32"

  echo "2/4 Chave de acesso à conta $SITE_USER, válida só pela rede privada"
  [ -s "$KEYS/ssh.key" ] || ssh-keygen -q -t ed25519 -N '' -C cloud-dev-github-actions -f "$KEYS/ssh.key"
  auth="$home/.ssh/authorized_keys"
  line="restrict,from=\"$addr,$WG_HOST\" $(cat "$KEYS/ssh.key.pub")"
  install -d -m 700 -o "$SITE_USER" -g "$SITE_USER" "$home/.ssh"
  touch "$auth"
  if ! grep -qF "$(cut -d' ' -f2 "$KEYS/ssh.key.pub")" "$auth"; then
    [ ! -s "$auth" ] || [ -z "$(tail -c1 "$auth")" ] || echo >> "$auth"
    printf '%s\n' "$line" >> "$auth"
  fi
  chown "$SITE_USER:$SITE_USER" "$auth"; chmod 600 "$auth"

  echo "3/4 Valores para o GitHub"
  public_ip="${PUBLIC_IP:-$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<NF;i++) if($i=="src") print $(i+1)}')}"
  case "$public_ip" in ''|10.*|127.*|192.168.*) fail "não achei o IP público; rode com PUBLIC_IP=<ip> na frente." ;; esac
  printf '%s' "$public_ip" > "$KEYS/host"
  printf '%s %s\n' "$public_ip" "$(cut -d' ' -f1,2 "$HOST_KEY")" > "$KEYS/known_hosts"
  printf '%s/32' "$addr" > "$KEYS/address"
  server_pub="$(wg show "$WG_IF" public-key)"
  rm -f "$KEYS/peer"; [ "$server_pub" = "$DEFAULT_PEER" ] || printf '%s' "$server_pub" > "$KEYS/peer"

  echo "4/4 Teste de acesso, como a publicação fará"
  printf '%s %s\n' "$WG_HOST" "$(cut -d' ' -f1,2 "$HOST_KEY")" > "$KEYS/known_hosts.teste"
  ssh -i "$KEYS/ssh.key" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 \
    -o UserKnownHostsFile="$KEYS/known_hosts.teste" "$SITE_USER@$WG_HOST" \
    'for c in git curl node php8.5; do command -v "$c" >/dev/null || { echo "falta $c"; exit 1; }; done
     { [ -x /usr/local/bin/composer ] || command -v composer >/dev/null; } || { echo "falta composer"; exit 1; }
     test -w "$HOME/fokus/.git" && test -f "$HOME/fokus/apps/cloud/.env"' \
    || fail "o acesso de teste falhou; nada foi publicado. Envie esta mensagem para eu corrigir."
  rm -f "$KEYS/known_hosts.teste"
  echo "Pronto. Agora rode: bash $0 mostrar"
}

valor() { # nome, arquivo ou texto já pronto
  clear 2>/dev/null || true
  printf 'Nome:\n%s\n\nValor (copie a linha inteira):\n%s\n\n' "$1" "$2"
  read -rp "Cadastrou? Enter para o próximo. " _
}

chave_curta() { # arquivo: só os 32 bytes da chave ed25519, em 44 caracteres; a publicação remonta o resto
  sed '1d;$d' "$1" | base64 -d | tail -c +162 | head -c 32 | base64
}

mostrar() {
  [ -s "$KEYS/address" ] || fail "rode primeiro sem argumento."
  [ -s "$KEYS/wg.key" ] && [ -s "$KEYS/ssh.key" ] || fail "as chaves já foram apagadas; rode sem argumento para criar outras."
  valor CLOUD_DEV_SSH_HOST "$(cat "$KEYS/host")"
  valor CLOUD_DEV_SSH_USER "$SITE_USER"
  valor CLOUD_DEV_SSH_KNOWN_HOSTS "$(cat "$KEYS/known_hosts")"
  valor CLOUD_DEV_SSH_KEY_B64 "$(chave_curta "$KEYS/ssh.key")"
  valor WG_CLIENT_PRIVATE_KEY "$(cat "$KEYS/wg.key")"
  valor DEPLOY_WG_ADDRESS "$(cat "$KEYS/address")"
  [ ! -s "$KEYS/peer" ] || valor DEPLOY_WG_PEER_PUBLIC_KEY "$(cat "$KEYS/peer")"
  clear 2>/dev/null || true
  echo "Fim. Depois da primeira publicação com sucesso, rode: bash $0 apagar"
}

apagar() {
  [ -d "$KEYS" ] || { echo "Nada a apagar."; return; }
  find "$KEYS" -type f \( -name '*.key' \) -exec shred -u {} +
  rm -rf "$KEYS"
  echo "Cópias apagadas. O acesso cadastrado continua valendo."
}

case "$MODE" in
  preparar) preparar ;;
  mostrar) mostrar ;;
  apagar) apagar ;;
  *) echo "Uso: $0 [mostrar|apagar]" >&2; exit 2 ;;
esac
