# Deploy Cloud/Law pelo WireGuard

## Por que o SSH na porta 22 falha no GitHub Actions

No VPS (`srv1053508` / `72.60.250.46`), o UFW mantém SSH (TCP 22) e o CloudPanel
(TCP 8443) restritos a um IPv4 allowlist, à sub-rede WireGuard e aos endereços do
Gateway. As portas 80/443 seguem abertas. O MySQL escuta só em `127.0.0.1`
(`zz-fokus-bind.cnf`); 3306/33060 permanecem fechadas para fora — isso não deve
ser revertido.

Os runners do GitHub Actions **não** estão no allowlist de SSH. Era o motivo de
`ssh … port 22: Connection timed out` na publicação em 16/12/2026 (o de 29/12 é outro: veja a última seção), enquanto um acesso a partir
do IP allowlist ou do túnel WireGuard continua válido.

O deploy da Vara (`website-tjba-ios1vcrime-2026`) já usa esse caminho: peer
temporário no runner → UDP `51820` → SSH em `10.222.231.1`.

## O que o código faz

`apps/cloud/deploy/wireguard_ci.py` sobe o peer do CI, grava em `GITHUB_ENV`:

- `DEPLOY_HOST_PUBLIC` — IP/hostname público (endpoint e known_hosts de origem)
- `DEPLOY_HOST` — `10.222.231.1` (alvo SSH dentro do túnel)

e remapeia `~/.ssh/known_hosts` para o endereço do túnel. As publicações do Cloud
(`cloud-deploy`) passam a depender desse túnel; no `law-deploy` ele é opcional
(`LAW_DEPLOY_VIA_WIREGUARD=true`). Backup e inspeções: ver a seção final. A porta 22 pública **não** é reaberta.

Padrões (sobrescrevíveis por secrets):

| Item | Padrão |
| --- | --- |
| Host SSH no túnel | `10.222.231.1` |
| Endereço do peer Focus no runner | `10.222.231.4/32` |
| Peer da Vara (já existente) | `10.222.231.3/32` |
| Endpoint | `$DEPLOY_HOST:51820` |
| Chave pública do servidor | a mesma do deploy da Vara |

## Passos manuais do Jorge (obrigatórios antes do primeiro deploy)

### 1. Peer no servidor

No console do VPS (IP allowlist ou console Hostinger), edite
`/etc/wireguard/wg0.conf` e acrescente um peer **só** para o Focus CI:

```ini
[Peer]
# Fokus Cloud / Law — GitHub Actions (não reutilizar o .3 da Vara em paralelo)
PublicKey = <chave pública derivada de WG_CLIENT_PRIVATE_KEY>
AllowedIPs = 10.222.231.4/32
```

Gere o par em máquina confiável:

```bash
wg genkey | tee cloud-gha.key | wg pubkey > cloud-gha.pub
```

Recarregue: `systemctl reload wg-quick@wg0` (ou o unit equivalente). Confirme
`wg show` com o peer `.4` sem handshake ainda.

Não reabra TCP 22 para `0.0.0.0/0`. Não reabra 3306/33060.

### 2. Secrets no GitHub

No environment `production` do repositório `fokus`:

| Secret | Valor |
| --- | --- |
| `WG_CLIENT_PRIVATE_KEY` | conteúdo de `cloud-gha.key` (só a chave base64) |
| `DEPLOY_HOST` | IP público do VPS (inalterado; vira endpoint) |
| `DEPLOY_PORT` | `22` (SSH **dentro** do túnel) |
| `DEPLOY_KNOWN_HOSTS` | linha do host público (o workflow remapeia para `10.222.231.1`) |

Opcionais (só se divergir do padrão): `DEPLOY_WG_HOST`, `DEPLOY_WG_ADDRESS`,
`DEPLOY_WG_PEER_PUBLIC_KEY`, `DEPLOY_WG_ENDPOINT`.

Nos environments `law-dev` e `law-prod`, configure o mesmo `WG_CLIENT_PRIVATE_KEY`
(e, se quiser, os `DEPLOY_WG_*`).

### 3. Conferência rápida

Do runner não dá para testar aqui. No servidor, após o primeiro run:

```bash
sudo wg show
# deve aparecer handshake recente com 10.222.231.4
```

## Publicação Cloud (após merge em `main`)

1. Homologação isolada (não dispare até o peer `.4` e o secret existirem):

   - Workflow: **Cloud · Isolated Linux release validation (no deploy)**
   - Branch: `main`
   - `candidate_sha`: SHA completo de `main` após o merge deste fix (40 hex)

2. Deploy:

   - Workflow: **Cloud · Deploy Fokus Cloud Laravel**
   - Branch: `main`
   - `candidate_sha`: o **mesmo** SHA da homologação bem-sucedida
   - Environment: `production`

Não reabra portas fechadas de propósito. Se o deploy falhar no WireGuard, o
problema é peer/secret/UDP 51820 — não a allowlist de TCP 22.

## Quem usa o túnel no monorepo (REI-925)

Só a publicação do Cloud (`cloud-deploy.yml`) usa o túnel de produção. O backup diário e os diagnósticos manuais
continuam por SSH direto: todos compartilhariam a mesma chave e o mesmo endereço do peer, e dois runners ao mesmo tempo
derrubam a conexão um do outro. Antes de fechar a porta 22 pública, crie um peer próprio para esses workflows e adapte-os.

## Máquina do GitHub que não alcança o servidor (29/12/2026)

Entre 25 e 29/12/2026, 14 tentativas de publicação, cópia ou diagnóstico pararam em `Connection timed out`, com e sem
túnel. Medição com 100 máquinas do GitHub, sem credencial, testando as portas do servidor:

| Origem da máquina | Máquinas | Sem alcançar nenhuma porta (22, 80, 443, 8443) |
| --- | --- | --- |
| Microsoft (Azure) | 76 | 0 |
| Amazon (faixas 3.41, 3.42 e 18.233) | 24 | 9 |

Nas que falham, a rota para logo depois de `200.25.51.14`, roteador de operadora na entrada do Brasil; nas que
funcionam, passa por ele e segue até a VPS. O tráfego se perde **antes do servidor**: não é o UFW, o firewall da
Hostinger, o SSH nem carga. O túnel WireGuard sofre o mesmo, porque parte da mesma máquina. Dentro de uma máquina a
falha não passa com a espera; em outra, em geral, não existe.

Por isso o `retomar-servidor.yml` repete o trabalho em outra máquina, até cinco no total, quando a falha foi na etapa de
conexão e nenhuma versão mais nova entrou na ramificação. Se todas falharem, ele termina com erro: aí a suspeita passa a
ser o próprio servidor. A correção na origem depende da Hostinger ou da operadora.
