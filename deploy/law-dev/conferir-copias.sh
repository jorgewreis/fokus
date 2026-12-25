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
LATE_HOURS = int(env.get('LATE_HOURS', '36'))
# Bancos de ambientes de teste, sem cópia por decisão: aparecem na lista, mas não contam como problema.
# rei105_smoke (contêiner rei105-dev-db) parece ser o do site de testes da Vara, dev.ios1vcrime.com.br: está em uso, não remover.
TESTS = {'fokuscloud_dev', 'fokus_dev_restore_ensaio', 'rei105_smoke'}
TOPICS = ('db:backup', 'fokus-law-offsite', 'fokus-law', 'certbot', 'clpctl', 'unattended-upgrades')
now = time.time()
warnings = []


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


def link(path):
    try:
        return os.readlink(path)
    except OSError:
        return ''


def running_mysql():
    """Cada MySQL em execução: processo, pasta dos bancos e se roda em contêiner. Pode haver mais de um no servidor.

    O processo é achado pelo programa, e não pelo nome, que pode variar. O caminho passa por /proc, para valer também
    quando o MySQL roda isolado do resto do servidor. Contêiner tem numeração de processos diferente da deste comando."""
    found, host = [], link(PROC + '/self/ns/pid')
    for process in sorted(glob.glob(PROC + '/[0-9]*')):
        if os.path.basename(link(process + '/exe')).split(' ')[0] not in ('mysqld', 'mariadbd'):
            continue
        folder = process + '/cwd' if os.path.isdir(process + '/cwd/mysql') else None
        try:
            for handle in [] if folder else os.scandir(process + '/fd'):
                if os.path.basename(link(handle.path)) == 'mysql.ibd':
                    folder = process + '/root' + os.path.dirname(link(handle.path))
        except OSError:
            pass
        own = link(process + '/ns/pid')
        found.append((process, folder, bool(host and own and own != host)))
    return found


def list_databases(folder):
    """Nome de cada banco e se ele tem alguma tabela."""
    if not folder or not os.path.isdir(folder):
        return {}
    return {decoded(entry.name): any(name.endswith('.ibd') for name in os.listdir(entry.path)) for entry in os.scandir(folder)
            if entry.is_dir() and not entry.name.startswith(('#', '.')) and entry.name not in SYSTEM}


def memory(process):
    try:
        found = re.search(r'VmRSS:\s+(\d+)', open(process + '/status', encoding='utf-8').read())
    except OSError:
        found = None
    return ', usa %d MB de memória' % (int(found[1]) // 1024) if found else ''


# Data, com ou sem hora, ou relógio em segundos, no nome dos arquivos e das pastas de cópia.
STAMP = re.compile(r'[_.-]?(?:\d{4}[-_.]?\d{2}[-_.]?\d{2}(?:[-_.T]?\d{2}[-_.:h]?\d{2}(?:[-_.:]?\d{2})?)?|\d{10})(?!\d)')


def known(part):
    """Banco existente cujo nome, sozinho ou seguido só da data, é este. O nome do banco pode ter data dentro."""
    return next((name for name in sorted(databases, key=len, reverse=True)
                 if part.startswith(name) and not STAMP.sub('', part[len(name):])), None)


def panel_copies(folders):
    """Cópias do painel, por banco. Uma pasta pode guardar vários bancos: cada um precisa de conferência própria.

    Anota em `owners` o banco existente a que cada linha se refere."""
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
    sites = collections.defaultdict(set)
    for folder, inner in series:
        base = os.path.basename(folder)
        sites[inner if inner in databases else base if base in databases else ''].add(folder)
    named = collections.defaultdict(list)
    for (folder, inner), paths in series.items():
        base, site = os.path.basename(folder), folder.split(os.sep)[-4]
        database = inner if inner in databases else base if base in databases else None
        if database:
            # O mesmo banco copiado em mais de um site: cada pasta é conferida, para uma boa não esconder uma ruim.
            label = database if len(sites[database]) == 1 else '%s (%s)' % (database, site)
            owners[label] = database
        elif len(by_folder[base]) == 1:
            label = base
        elif inner and inner != base:
            label = '%s/%s' % (base, inner)
        else:
            label = '%s (%s)' % (base, site)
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
servers = [] if env.get('MYSQL_DIR') else running_mysql()
folders = [env['MYSQL_DIR']] if env.get('MYSQL_DIR') else [folder for _, folder, contained in servers if not contained]
if not any(folders):
    folders = [path for path in env.get('MYSQL_FALLBACK', '/home/mysql:/var/lib/mysql').split(':') if os.path.isdir(path + '/mysql')]
databases = {}
for folder in folders:
    for name, filled in list_databases(folder).items():
        databases[name] = filled or databases.get(name, False)
if not databases:
    seen = [contained for _, _, contained in servers]
    warnings.append('não consegui listar os bancos (%s)' % ('MySQL visto, mas sem acesso à pasta' if False in seen
                    else 'só vi MySQL em contêiner' if seen else 'MySQL não encontrado entre os processos'))
line('Bancos no servidor', len(databases))
for process, folder, contained in servers:
    if contained:
        inside = list_databases(folder)
        line('MySQL em contêiner', (', '.join(sorted(inside)) or 'nenhum banco') + memory(process))
        # Os que têm rotina de cópia própria (deploy/lead) entram na conferência como os demais.
        own = {name for name in inside if name not in databases and glob.glob('%s/fokus-lead/%s-*.sql.gz' % (VAR, glob.escape(name)))}
        databases.update((name, inside[name]) for name in own)
        names = sorted(set(inside) - own)
        if set(names) - TESTS:
            warnings.append('há um MySQL separado, em contêiner, com %s, fora da cópia automática' % ', '.join(sorted(set(names) - TESTS)))

# Cópias existentes, de qualquer origem
pattern = re.compile(r'\.sql(\.gz)?$')
owners = {}
copies = panel_copies(sorted(glob.glob(HOMES + '/*/backups/databases/*')))
for product, folders in (('Law', '/fokus-law*'), ('Lead', '/fokus-lead')):
    for path in glob.glob(VAR + folders + '/*.sql.gz'):
        copies[re.sub(r'-\d{8}-\d{6}\.sql\.gz$', '', os.path.basename(path))].append((product, path))

newest = {name: max(os.path.getmtime(path) for _, path in found) for name, found in copies.items() if found}
for name in copies:
    owners.setdefault(name, name if name in databases else None)
freshest = {}
for name, stamp in newest.items():
    if owners[name]:
        freshest[owners[name]] = max(stamp, freshest.get(owners[name], 0))

print()
for name in sorted((set(databases) - set(freshest)) | set(newest)):
    if name not in newest:
        empty = not databases[name]
        note = ' (banco de testes)' if name in TESTS else ' (fora da cópia do painel)' if name in ignored else ''
        print('%s\n   %s' % (name, 'sem cópia, mas ainda está vazio' if empty else 'SEM NENHUMA CÓPIA' + note), flush=True)
        if not empty and name not in TESTS:
            warnings.append('%s não tem nenhuma cópia' % name)
        continue
    found = sorted(copies[name], key=lambda item: os.path.getmtime(item[1]))
    print(name + ('' if owners[name] or not databases else ' (banco não existe mais)'), flush=True)
    origin, path = found[-1]
    stamp = newest[name]
    late = (now - stamp) / 3600 > LATE_HOURS
    state = whole(path)
    print('   última: %s, %s, %s' % (when(stamp), size(os.path.getsize(path)), origin), flush=True)
    print('   %s, %d %s' % (state, len(found), 'guardada' if len(found) == 1 else 'guardadas'), flush=True)
    if state != 'inteira':
        # As cópias ruins vão tomando o lugar das boas: importa saber qual foi a última que presta.
        good = next((item[1] for item in reversed(found[:-1]) if whole(item[1]) == 'inteira'), None)
        print('   última inteira: ' + ('%s, %s' % (when(os.path.getmtime(good)), size(os.path.getsize(good))) if good else 'NENHUMA'), flush=True)
    # Sem a lista de bancos, toda cópia conta: melhor avisar demais do que calar.
    if owners[name] or not databases:
        if late and freshest.get(owners[name], stamp) > stamp and (now - freshest[owners[name]]) / 3600 <= LATE_HOURS:
            print('   antiga: o banco tem cópia mais nova em outra pasta', flush=True)
        elif late:
            print('   ATRASADA: há %d dias' % round((now - stamp) / 86400), flush=True)
            warnings.append('%s está sem cópia nova desde %s' % (name, when(stamp)))
        if state != 'inteira':
            warnings.append('a última cópia de %s está %s' % (name, state.lower()))
print()

# Cópia do Law de testes e envio para fora do servidor
if shutil.which('systemctl'):
    def unit(name, prop):
        return subprocess.run(['systemctl', 'show', name, '-p', prop, '--value'], stdin=subprocess.DEVNULL,
                              capture_output=True, encoding='utf-8', errors='replace', timeout=20).stdout.strip()

    for label, name in (('Cópia do Law de testes', 'fokus-law-backup'), ('Cópia do Law de produção', 'fokus-law-backup-prod'),
                        ('Cópia do Fokus Lead', 'fokus-lead-backup')):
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
