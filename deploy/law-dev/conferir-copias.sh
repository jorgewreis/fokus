#!/usr/bin/env bash
# Confere as cópias de segurança dos bancos deste servidor: as do CloudPanel e as do Fokus Law (REI-694).
#
# Rodar como root, a partir de uma cópia do repositório:
#   bash conferir-copias.sh
#
# Só lê: não cria, não altera, não apaga e não envia nada. Não pede nem usa senha. Abre cada cópia para saber se está inteira,
# mas nunca mostra o conteúdo: na tela saem só nomes de bancos, datas, tamanhos e o resultado.
set -euo pipefail

[ $# -eq 0 ] || { echo "Uso: bash $0" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || { echo "ERRO: rode como root." >&2; exit 1; }
command -v python3 >/dev/null || { echo "ERRO: python3 não encontrado." >&2; exit 1; }
exec python3 - <<'PY'
import collections, glob, gzip, os, re, shutil, subprocess, sys, time, zlib

env = os.environ
HOMES, CRON = env.get('HOMES', '/home'), env.get('CRON_DIR', '/etc/cron.d')
VAR, PROC = env.get('VAR_BACKUPS', '/var/backups'), env.get('PROC_DIR', '/proc')
MAIL = env.get('ROOT_MAIL', '/var/mail/root')
SYSTEM = {'mysql', 'sys', 'performance_schema', 'information_schema'}
LATE_HOURS = 36
TOPICS = ('db:backup', 'fokus-law-offsite', 'fokus-law', 'certbot', 'clpctl', 'unattended-upgrades')
now = time.time()
warnings = []
mysql_seen = False


def unexpected(kind, error, trace):
    while trace.tb_next:
        trace = trace.tb_next
    print('\nRESULTADO: PAROU. Nada foi alterado. Erro inesperado: %s, linha %d.' % (kind.__name__, trace.tb_lineno), flush=True)


sys.excepthook = unexpected


def line(label, value):
    print('%-28s %s' % (label + ':', value), flush=True)


def when(stamp):
    return time.strftime('%d/%m %H:%M', time.localtime(stamp))


def size(number):
    return '%d KB' % (number // 1024) if number < 1024 ** 2 else '%d MB' % (number // 1024 ** 2)


def decoded(name):
    """O MySQL grava caracteres especiais do nome do banco como @002d na pasta."""
    return re.sub(r'@([0-9a-f]{4})', lambda found: chr(int(found[1], 16)), name)


def mysql_folder():
    """Pasta dos bancos, vista pelo MySQL em execução. O CloudPanel não usa necessariamente a pasta padrão.

    O processo é achado pelo programa, e não pelo nome, que pode variar. O caminho passa por /proc, para valer também
    quando o MySQL roda isolado do resto do servidor."""
    global mysql_seen
    for process in glob.glob(PROC + '/[0-9]*'):
        try:
            if os.path.basename(os.readlink(process + '/exe')).split(' ')[0] not in ('mysqld', 'mariadbd'):
                continue
            mysql_seen = True
            if os.path.isfile(process + '/cwd/ibdata1'):
                return process + '/cwd'
            for handle in os.scandir(process + '/fd'):
                target = os.readlink(handle.path)
                if os.path.basename(target) == 'ibdata1':
                    return process + '/root' + os.path.dirname(target)
        except OSError:
            continue
    return next((path for path in ('/home/mysql', '/var/lib/mysql') if os.path.isfile(path + '/ibdata1')), '/var/lib/mysql')


# Data, com ou sem hora, ou relógio em segundos, no nome dos arquivos e das pastas de cópia.
STAMP = re.compile(r'[_.-]?(?:\d{4}[-_.]?\d{2}[-_.]?\d{2}(?:[-_.T]?\d{2}[-_.:h]?\d{2}(?:[-_.:]?\d{2})?)?|\d{10})(?!\d)')


def known(part):
    """Banco existente cujo nome, sozinho ou seguido só da data, é este. O nome do banco pode ter data dentro."""
    return next((name for name in sorted(databases, key=len, reverse=True)
                 if part.startswith(name) and not STAMP.sub('', part[len(name):])), None)


def panel_copies(folders):
    """Cópias do painel, por banco. Uma pasta pode guardar vários bancos: cada um precisa de conferência própria."""
    series, by_folder = collections.defaultdict(list), collections.defaultdict(set)
    for folder in folders:
        found = collections.defaultdict(list)
        for root, _, names in os.walk(folder):
            for name in names:
                if pattern.search(name):
                    inner = os.path.relpath(os.path.join(root, pattern.sub('', name)), folder).split(os.sep)
                    parts = [known(part) or STAMP.sub('', part) for part in inner]
                    parts = [part for part in parts if re.search(r'[A-Za-z]', part)]
                    found[parts[-1] if parts else ''].append(os.path.join(root, name))
        # Nomes que não são de bancos existentes e nunca se repetem valem, juntos, como uma série só.
        loose = [inner for inner, paths in found.items() if inner not in databases and len(paths) == 1]
        if len(loose) > 3:
            found[''] = found.get('', []) + [path for inner in loose for path in found.pop(inner)]
        for inner, paths in found.items():
            series[(folder, inner)] = paths
            by_folder[os.path.basename(folder)].add((folder, inner))
    named = collections.defaultdict(list)
    for (folder, inner), paths in series.items():
        base = os.path.basename(folder)
        if inner in databases or base in databases:
            label = inner if inner in databases else base
        elif len(by_folder[base]) == 1:
            label = base
        elif inner and inner != base:
            label = '%s/%s' % (base, inner)
        else:
            label = '%s (%s)' % (base, folder.split(os.sep)[-4])
        named[label] += [('painel', path) for path in paths]
    return named


def whole(path):
    """A cópia abre até o fim e termina com o rodapé que o mysqldump só escreve quando conclui?"""
    tail = b''
    try:
        with (gzip.open if path.endswith('.gz') else open)(path, 'rb') as data:
            while True:
                piece = data.read(1024 * 1024)
                if not piece:
                    break
                tail = (tail + piece)[-400:]
    except (OSError, EOFError, zlib.error):
        return 'QUEBRADA'
    # A última linha é o rodapé. Sem comentários no arquivo, o fim é a volta das configurações da sessão.
    last = tail.rstrip().rsplit(b'\n', 1)[-1]
    return 'inteira' if last.startswith(b'-- Dump completed') or b'SET SQL_NOTES=@OLD_SQL_NOTES' in last else 'INCOMPLETA'


print('=== Cópias de segurança dos bancos (só leitura) ===', flush=True)

# Agendamento do CloudPanel
jobs = []
for path in sorted(glob.glob(CRON + '/*')):
    if os.path.isfile(path):
        jobs += [(os.path.basename(path), row) for row in open(path, encoding='utf-8', errors='replace') if 'db:backup' in row]
active = [row for _, row in jobs if not row.lstrip().startswith('#')]
ignored = set()
if active:
    fields = active[0].split()
    clock = '%02d:%02d' % (int(fields[1]), int(fields[0])) if fields[0].isdigit() and fields[1].isdigit() else ' '.join(fields[:5])
    keep = re.search(r'retentionPeriod[=\s]+[\'"]?(\d+)', active[0])
    skip = re.search(r'ignoreDatabases[=\s]+[\'"]?([\w.,-]+)', active[0])
    ignored = set(skip[1].split(',')) if skip else set()
    line('Cópia do CloudPanel', 'todo dia às %s%s' % (clock, ', guarda %s dias' % keep[1] if keep else ''))
else:
    line('Cópia do CloudPanel', 'DESLIGADA' if jobs else 'NÃO AGENDADA')
    warnings.append('a cópia automática do CloudPanel não está agendada')

# Um banco sem nenhum arquivo de tabela está vazio: não ter cópia dele não é problema.
MYSQL = env.get('MYSQL_DIR') or mysql_folder()
databases = {decoded(entry.name): any(name.endswith('.ibd') for name in os.listdir(entry.path)) for entry in os.scandir(MYSQL)
             if entry.is_dir() and not entry.name.startswith(('#', '.')) and entry.name not in SYSTEM} if os.path.isdir(MYSQL) else {}
if not databases:
    warnings.append('não consegui listar os bancos (MySQL %s)' % ('visto, mas sem acesso à pasta' if mysql_seen else 'não encontrado entre os processos'))
line('Bancos no servidor', len(databases))

# Cópias existentes, de qualquer origem
pattern = re.compile(r'\.sql(\.gz)?$')
copies = panel_copies(sorted(glob.glob(HOMES + '/*/backups/databases/*')))
for folder in glob.glob(VAR + '/fokus-law*'):
    for path in glob.glob(folder + '/*.sql.gz'):
        copies[re.sub(r'-\d{8}-\d{6}\.sql\.gz$', '', os.path.basename(path))].append(('Law', path))

print()
for name in sorted(set(databases) | set(copies)):
    found = sorted(copies.get(name, []), key=lambda item: os.path.getmtime(item[1]))
    print(name + ('' if name in databases or not databases else ' (banco não existe mais)'), flush=True)
    if not found:
        empty = not databases[name]
        note = ' (fora da cópia do painel)' if name in ignored else ''
        print('   ' + ('sem cópia, mas ainda está vazio' if empty else 'SEM NENHUMA CÓPIA' + note), flush=True)
        if not empty:
            warnings.append('%s não tem nenhuma cópia' % name)
        continue
    origin, path = found[-1]
    stamp = os.path.getmtime(path)
    hours = (now - stamp) / 3600
    state = whole(path)
    print('   última: %s, %s, %s' % (when(stamp), size(os.path.getsize(path)), origin), flush=True)
    print('   %s, %d %s' % (state, len(found), 'guardada' if len(found) == 1 else 'guardadas'), flush=True)
    if state != 'inteira':
        # As cópias ruins vão tomando o lugar das boas: importa saber qual foi a última que presta.
        good = next((item[1] for item in reversed(found[:-1]) if whole(item[1]) == 'inteira'), None)
        print('   última inteira: ' + ('%s, %s' % (when(os.path.getmtime(good)), size(os.path.getsize(good))) if good else 'NENHUMA'), flush=True)
    # Sem a lista de bancos, toda cópia conta: melhor avisar demais do que calar.
    if name in databases or not databases:
        if hours > LATE_HOURS:
            print('   ATRASADA: há %d dias' % round(hours / 24), flush=True)
            warnings.append('%s está sem cópia nova desde %s' % (name, when(stamp)))
        if state != 'inteira':
            warnings.append('a última cópia de %s está %s' % (name, state.lower()))
print()

# Cópia do Law de testes e envio para fora do servidor
if shutil.which('systemctl'):
    def unit(name, prop):
        return subprocess.run(['systemctl', 'show', name, '-p', prop, '--value'], stdin=subprocess.DEVNULL,
                              capture_output=True, encoding='utf-8', errors='replace', timeout=20).stdout.strip()

    for label, name in (('Cópia do Law de testes', 'fokus-law-backup'), ('Cópia do Law de produção', 'fokus-law-backup-prod')):
        if unit(name + '.timer', 'LoadState') != 'loaded':
            line(label, 'não instalada')
            if name.endswith('-prod') and databases.get('fokus_prod'):
                warnings.append('o banco do Law de produção tem dados, e a cópia dele não está instalada')
            continue
        good, active = unit(name + '.service', 'Result') == 'success', unit(name + '.timer', 'ActiveState') == 'active'
        line(label, 'DESLIGADA' if not active else 'ligada, última ' + ('com sucesso' if good else 'COM FALHA'))
        if not active or not good:
            warnings.append('%s está desligada, ou a última cópia ou o envio dela para fora falhou' % label.lower())

# Avisos do sistema ao administrador ("You have new mail")
if os.path.isfile(MAIL) and os.path.getsize(MAIL):
    subjects, count = collections.Counter(), 0
    with open(MAIL, encoding='utf-8', errors='replace') as box:
        for row in box:
            count += row.startswith('From ')
            if row.startswith('Subject:'):
                subjects[next((topic for topic in TOPICS if topic in row), 'outros assuntos')] += 1
    line('Avisos ao administrador', '%d, último em %s' % (count, when(os.path.getmtime(MAIL))))
    for subject, number in subjects.most_common(4):
        print('   %d sobre %s' % (number, subject))
else:
    line('Avisos ao administrador', 'nenhum')

if warnings:
    print('\nRESULTADO: ATENÇÃO.')
    for item in warnings:
        print('- %s.' % item)
else:
    print('\nRESULTADO: todas as cópias em dia e inteiras.')
PY
