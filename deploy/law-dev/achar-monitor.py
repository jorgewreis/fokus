"""Acha o agendamento que avisa o monitor de queda do Law de testes. Só lê; usado por conferir-producao.sh.

O endereço do monitor pode estar na própria linha do cron ou num arquivo que ela chama. Por isso a busca segue os caminhos
citados na linha e, uma vez mais, os citados nesses arquivos.

Saída: "ok<TAB>arquivo<TAB>número da linha<TAB>endereço", para quem chamou, nunca para a tela. Sem um único resultado, sai com
código 1 e escreve no erro padrão só onde a porta do Law de testes aparece, sem endereços nem senhas.
"""
import glob, os, re, sys

root, known = sys.argv[1], sys.argv[2]
PORT = re.compile(r'(?<!\d)3401(?!\d)')
URL = re.compile(r'''https://[^\s"'\\;|&<>)]*(?:heartbeat|/push/|/ping/|betterstack|betteruptime)[^\s"'\\;|&<>)]*''')
PATHS = re.compile(r'''(?<![\w:/.])(/[\w./@+-]+)''')
SYSTEM = ('/bin/', '/usr/bin/', '/usr/sbin/', '/sbin/', '/dev/', '/proc/', '/sys/', '/var/log/')


def read(path):
    try:
        if os.path.isfile(path) and os.path.getsize(path) < 65536:
            return open(path, encoding='utf-8').read()
    except (OSError, UnicodeDecodeError):
        pass
    return ''


def follow(text):
    """O texto e o dos arquivos que ele cita, até dois níveis."""
    seen, level = {}, [text]
    for _ in range(2):
        cited = {p for part in level for p in PATHS.findall(part) if not p.startswith(SYSTEM)} - set(seen)
        level = [seen.setdefault(p, read(root + p)) for p in sorted(cited)]
    return '\n'.join([text, *seen.values()])


backup = URL.findall(read(known))
files = [root + '/etc/crontab', *glob.glob(root + '/etc/cron.d/*'), *glob.glob(root + '/var/spool/cron/crontabs/*')]
found, hints = [], []
for file in files:
    for number, line in enumerate(read(file).split('\n'), 1):
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        everything = follow(line)
        if PORT.search(everything):
            # O monitor das cópias é outro e fica de fora.
            urls = {u for u in URL.findall(everything) if u not in backup}
            hints.append('%s, linha %d, com %d endereço(s) de monitor' % (file[len(root):], number, len(urls)))
            found += [(file, number, u) for u in urls]
if len(found) == 1:
    print('ok\t%s\t%d\t%s' % found[0])
    sys.exit(0)
for unit in glob.glob(root + '/etc/systemd/system/*.service'):
    if PORT.search(follow(read(unit))):
        hints.append('serviço ' + os.path.basename(unit))
for hint in hints[:6] or ['nenhum agendamento cita a porta 3401']:
    print('  ' + hint, file=sys.stderr)
sys.exit(1)
