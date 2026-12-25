#!/usr/bin/env bash
# Faz agora a cópia dos bancos que o CloudPanel faz de madrugada e, em seguida, confere o resultado (REI-694).
#
# Rodar como root, a partir de uma cópia do repositório:
#   bash copiar-agora.sh
#
# Usa o próprio comando agendado do painel, com o mesmo usuário, para provar que a cópia automática funciona. Muda só o prazo
# de guarda, nesta execução: assim nenhuma cópia antiga é apagada. Não altera bancos, agendamento nem senhas, e não mostra a
# resposta do painel, que poderia conter dados de acesso.
set -euo pipefail

[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || { echo "ERRO: rode como root." >&2; exit 1; }
command -v python3 >/dev/null || { echo "ERRO: python3 não encontrado." >&2; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
# 3: a cópia foi tentada e falhou. A conferência roda mesmo assim, pois é ela que diz quais bancos ficaram sem cópia.
status=0
python3 - <<'PY' || status=$?
import glob, os, re, shutil, signal, subprocess, sys, time

env = os.environ
HOMES, CRON = env.get('HOMES', '/home'), env.get('CRON_DIR', '/etc/cron.d')
MIN_FREE = 2 * 1024 ** 3
LIMIT = int(env.get('COPY_LIMIT', '1800'))


def stop(message):
    print('RESULTADO: PAROU. %s' % message, flush=True)
    sys.exit(1)


rows = [row.strip() for path in sorted(glob.glob(CRON + '/*')) if os.path.isfile(path)
        for row in open(path, encoding='utf-8', errors='replace') if 'db:backup' in row and not row.lstrip().startswith('#')]
if not rows:
    stop('A cópia automática do CloudPanel não está agendada.')
fields = rows[0].split(None, 6)
if len(fields) < 7 or not re.fullmatch(r'[a-z_][a-z0-9_-]*', fields[5]):
    stop('Não reconheci o agendamento da cópia. Nada foi feito.')
user, command = fields[5], fields[6]
# Sem o descarte da saída: em /bin/sh, "&>" ainda soltaria o comando em segundo plano.
command = re.sub(r'\s*(&>>?|[12]?>>?)\s*(/dev/null|&1)', '', command).strip()
command, kept = re.subn(r'(retentionPeriod[=\s]+[\'"]?)\d+', r'\g<1>3650', command)
if not kept:
    stop('O agendamento não diz por quantos dias guarda as cópias. Nada foi feito, para não apagar as antigas.')
if shutil.disk_usage(HOMES).free < MIN_FREE:
    stop('Há menos de 2 GB livres no disco. Nada foi feito.')

print('Fazendo a cópia agora. Pode levar alguns minutos.', flush=True)
start = time.time()
# Grupo próprio: ao estourar o prazo, param também os processos que o comando abriu, e não só o primeiro.
work = subprocess.Popen(['runuser', '-u', user, '--', '/bin/sh', '-c', command], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                        stderr=subprocess.STDOUT, encoding='utf-8', errors='replace', cwd='/', start_new_session=True)
try:
    answer = work.communicate(timeout=LIMIT)[0]
except subprocess.TimeoutExpired:
    ended = False
    # O primeiro sinal deixa o sudo encerrar o que abriu; o segundo é para quem não atender.
    for sign in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(work.pid, sign)
        except ProcessLookupError:
            pass
        try:
            work.communicate(timeout=20)
            ended = True
            break
        except subprocess.TimeoutExpired:
            continue
    if not ended:
        stop('A cópia passou do prazo e não consegui encerrá-la. Não rode de novo agora: ela pode ainda estar em andamento.')
    print('A cópia passou do prazo e foi interrompida. Situação atual:\n', flush=True)
    sys.exit(3)
fresh = [path for path in glob.glob(HOMES + '/*/backups/databases/**/*', recursive=True)
         if re.search(r'\.sql(\.gz)?$', path) and os.path.getmtime(path) >= start - 1]
# Da resposta do painel saem só os números de erro do MySQL.
errors = sorted(set(re.findall(r'\b(?:ERROR |error: |\[)(\d{4})\b', answer)))
print('Cópias novas: %d, em %d segundos%s' % (len(fresh), round(time.time() - start),
      '' if not errors else '. Erro do MySQL: ' + ', '.join(errors)), flush=True)
if work.returncode:
    print('O painel terminou com erro (código %d).' % work.returncode, flush=True)
if work.returncode or not fresh:
    print('%s Situação atual:\n' % ('A cópia não foi feita por inteiro.' if fresh else 'Nenhuma cópia nova foi criada.'), flush=True)
    sys.exit(3)
print(flush=True)
PY
[ "$status" -eq 0 ] || [ "$status" -eq 3 ] || exit "$status"
bash "$HERE/conferir-copias.sh"
[ "$status" -eq 0 ] || { printf '\nATENÇÃO: a cópia de agora falhou; o resultado acima descreve as cópias que já existiam.\n'; exit 1; }
