"""Acha o agendamento que avisa o monitor de queda do Law de testes. Só lê; usado por conferir-producao.sh.

O endereço do monitor pode estar na própria linha do cron ou num arquivo que ela chama. Por isso a busca segue os caminhos
citados na linha e, uma vez mais, os citados nesses arquivos.

Saída: "ok<TAB>arquivo<TAB>linhas do monitor, com vírgula<TAB>endereço", para quem chamou, nunca para a tela. Só entram a linha que
consulta o Law de testes e a que avisa o monitor; os outros agendamentos do arquivo ficam de fora. Sem um único resultado, sai com código 1 e escreve no erro padrão a linha que cita
a porta do Law de testes, com endereços e códigos cobertos.
"""
import glob, os, re, sys

root, known = sys.argv[1], sys.argv[2]
PORT = re.compile(r'(?<!\d)3401(?!\d)')
# Qualquer endereço de fora: o dos próprios sistemas nunca é o do monitor.
URL = re.compile(r'''https?://(?!127\.|localhost|\[)(?![^/\s"']*(?:fokuscloud|ios1vcrime|github)\.com)[^\s"'`\\;|&<>(){}$]+''')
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


def home_of(file, line):
    """A pasta pessoal de quem roda a linha, para entender ~ e $HOME."""
    fields = line.split()
    user = os.path.basename(file) if '/crontabs/' in file else fields[5 if not line.startswith('@') else 1] if len(fields) > 5 else 'root'
    return '/root' if user == 'root' else '/home/' + user


def covered(text):
    """A linha como está, sem endereço de fora nem código comprido."""
    text = re.sub(r'https?://(?!127\.|localhost)[^\s"\']+', 'https://***', text)
    return re.sub(r'(?<![\w/.-])[A-Za-z0-9_-]{20,}(?![\w/.-])', '***', text)[:300]


backup = URL.findall(read(known))
files = [root + '/etc/crontab', *glob.glob(root + '/etc/cron.d/*'), *glob.glob(root + '/var/spool/cron/crontabs/*')]
found, hints = [], []
for file in files:
    rows = [(n, row) for n, row in enumerate(read(file).split('\n'), 1) if row.strip() and not row.lstrip().startswith('#')]
    for number, line in rows:
        expanded = re.sub(r'(?:~|\$HOME|\$\{HOME\})(?=/)', home_of(file, line), line)
        everything = follow(expanded)
        if PORT.search(everything):
            # O monitor das cópias é outro e fica de fora.
            urls, where = {u for u in URL.findall(everything) if u not in backup}, [number]
            if not urls and '/cron.d/' in file:
                # Em outra linha do arquivo, só vale o endereço que comprovadamente é desta: uma definição que ela cita pelo
                # nome, ou a continuação dela, quando a linha termina no meio do comando. O resto é de outro agendamento.
                for n, row in rows:
                    name = re.match(r'\s*(\w+)\s*=', row)
                    if name and re.search(r'\$(?:%s\b|\{%s\})' % (name[1], name[1]), line):
                        urls |= {u for u in URL.findall(row) if u not in backup}
                    elif n == number + 1 and re.search(r'(?:&&|\|\||[;\\])\s*$', line) and not re.match(r'\s*(?:@\w+|[\d*][\d*/,-]*\s+[\d*])', row):
                        urls |= {u for u in URL.findall(row) if u not in backup}
                        where.append(n)
            hints.append('%s, linha %d, com %d endereço(s) de monitor:' % (file[len(root):], number, len(urls)))
            hints.append(covered(line))
            if any(u in everything for u in backup):
                hints.append('usa o mesmo monitor das cópias')
            for cited in sorted({p for p in PATHS.findall(expanded) if not p.startswith(SYSTEM)}):
                hints.append('%s: %s' % (cited, 'existe' if os.path.exists(root + cited) else 'não existe'))
            found += [(file, where, u) for u in urls]
if len(found) == 1:
    file, where, url = found[0]
    print('ok\t%s\t%s\t%s' % (file, ','.join(map(str, where)), url))
    sys.exit(0)
for unit in glob.glob(root + '/etc/systemd/system/*.service'):
    if PORT.search(follow(read(unit))):
        hints.append('serviço ' + os.path.basename(unit))
for hint in hints[:12] or ['nenhum agendamento cita a porta 3401']:
    print('  ' + hint, file=sys.stderr)
sys.exit(1)
