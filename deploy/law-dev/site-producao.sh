#!/usr/bin/env bash
# Etapa 3 do plano de produção do Fokus Law: site, usuário e banco próprios no VPS (REI-694, REI-927).
# Rodar como root:  bash site-producao.sh conferir
# "conferir" só lê: não cria, não altera e não reinicia nada, e não mostra senha, chave nem conteúdo de .env.
set -euo pipefail

MODE="${1:-conferir}"
DOMAIN="${DOMAIN:-law.fokuscloud.com.br}"
DEV_DOMAIN="${DEV_DOMAIN:-law.ios1vcrime.com.br}"
SITE_USER="${SITE_USER:-law-fokus-prod}"
DEV_USER="${DEV_USER:-law-fokus}"
API_PORT="${API_PORT:-3411}"
WEB_PORT="${WEB_PORT:-3410}"
NGINX_DIR="${NGINX_DIR:-/etc/nginx}"
CLP_DB="${CLP_DB:-/home/clp/htdocs/app/data/db.sq3}"
export DOMAIN DEV_DOMAIN SITE_USER DEV_USER API_PORT WEB_PORT NGINX_DIR CLP_DB

fail() { echo "ERRO: $*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || fail "rode como root (sudo -i antes)."
command -v python3 >/dev/null || fail "python3 não encontrado."
case "$MODE" in conferir) ;; *) echo "Uso: bash $0 conferir" >&2; exit 2 ;; esac

python3 - <<'PY'
import base64, glob, json, os, pwd, re, shutil, socket, sqlite3, subprocess, tempfile, zlib

env = os.environ
DOMAIN, DEV, USER, DEV_USER = env['DOMAIN'], env['DEV_DOMAIN'], env['SITE_USER'], env['DEV_USER']
data, problems, later = {}, [], []


def run(*args, stdin=None, timeout=30):
    try:
        out = subprocess.run(args, input=stdin, stdin=None if stdin is not None else subprocess.DEVNULL,
                             capture_output=True, text=True, timeout=timeout)
        return out.returncode, out.stdout.strip(), out.stderr.strip()
    except (OSError, subprocess.TimeoutExpired):
        return 127, '', ''


def yes(value):
    return 'sim' if value else 'não'


def line(label, value):
    data[label] = value
    print('%-44s %s' % (label + ':', value))


print('=== Fokus Law, etapa 3: conferência do servidor (nada é alterado) ===')

# Painel
version = run('dpkg-query', '-W', '-f=${Version}', 'cloudpanel')[1]
line('Versão do CloudPanel', version or 'não encontrada')
line('Comando clpctl', yes(shutil.which('clpctl')))
if not shutil.which('clpctl'):
    problems.append('o comando clpctl não existe')

# Sites no painel. Só colunas sem segredo, e o modelo de endereço do DEV, que não tem senha.
template = ''
try:
    db = sqlite3.connect('file:%s?mode=ro' % env['CLP_DB'], uri=True)
    columns = [row[1] for row in db.execute('PRAGMA table_info(site)')]
    data['colunas'] = columns
    name = 'domain_name' if 'domain_name' in columns else next(c for c in columns if 'domain' in c)
    wanted = [c for c in (name, 'type', 'user', 'application', 'root_directory', 'varnish_cache') if c in columns]
    sites = [dict(zip(wanted, row)) for row in db.execute('SELECT %s FROM site' % ', '.join(wanted))]
    data['sites'] = [s for s in sites if re.search('fokus|ios1vcrime', str(s[name]))]
    line('Sites no painel', len(sites))
    dev = next((s for s in sites if s[name] == DEV), None)
    line('Tipo do site do DEV', (dev or {}).get('type', 'não encontrado'))
    line('Endereço de produção já no painel', yes(any(s[name] == DOMAIN for s in sites)))
    if any(s[name] == DOMAIN for s in sites):
        problems.append('já existe um site %s no painel' % DOMAIN)
    if 'vhost_template' in columns:
        row = db.execute('SELECT vhost_template FROM site WHERE %s = ?' % name, (DEV,)).fetchone()
        template = (row or [''])[0] or ''
    data['modelo_dev'] = template
    line('Campos do modelo do DEV', ' '.join(sorted(set(re.findall(r'\{\{\s*(\w+)\s*\}\}', template)))) or 'nenhum')
    db.close()
except (sqlite3.Error, StopIteration) as error:
    line('Sites no painel', 'não consegui ler (%s)' % type(error).__name__)
    problems.append('não consegui ler os sites do painel')

# Nginx: quem já responde por este endereço
code, _, text = run('nginx', '-t')
line('Configuração do nginx válida', yes(code == 0))
if code:
    problems.append('o nginx já está com a configuração inválida')
files = sorted(set(glob.glob(env['NGINX_DIR'] + '/sites-enabled/*') + glob.glob(env['NGINX_DIR'] + '/conf.d/*')))
owners, private, legacy = [], [], ''
for path in files:
    try:
        content = open(path, encoding='utf-8', errors='replace').read()
    except OSError:
        continue
    names = ' '.join(re.findall(r'(?:^|[\s;{])server_name\s+([^;]+);', re.sub(r'#.*', '', content))).split()
    if DOMAIN in names:
        owners.append(os.path.basename(path))
    if re.search(r'log_format\s+law_private', content):
        private.append(os.path.basename(path))
line('Arquivos do nginx com %s' % DOMAIN, ', '.join(owners) or 'nenhum')
line('Formato de registro sem dados pessoais', ', '.join(private) or 'não configurado')
if owners:
    problems.append('%s já responde em %s' % (DOMAIN, ', '.join(owners)))

# Portas e usuário
for label, port in (('do sistema web', env['WEB_PORT']), ('da API', env['API_PORT'])):
    with socket.socket() as probe:
        probe.settimeout(2)
        busy = probe.connect_ex(('127.0.0.1', int(port))) == 0
    line('Porta %s %s livre' % (port, label), yes(not busy))
    if busy:
        problems.append('a porta %s está em uso' % port)
try:
    pwd.getpwnam(USER)
    exists = True
except KeyError:
    exists = False
line('Usuário %s já existe' % USER, yes(exists))
if exists:
    problems.append('o usuário %s já existe' % USER)

# Node do DEV: de onde vem e qual versão
_, node, _ = run('sudo', '-u', DEV_USER, '-H', 'bash', '-lc', 'command -v node; node -v')
line('Node do DEV', ' '.join(node.split()) or 'não encontrado')
_, node, _ = run('bash', '-lc', 'command -v node; node -v')
line('Node do root', ' '.join(node.split()) or 'não encontrado')

# MySQL: a senha do administrador vem do painel e não é mostrada nem gravada
code, text, _ = run('clpctl', 'db:show:master-credentials')
password = None
try:
    table = [[c.strip() for c in re.split(r'[|│]', row)[1:-1]] for row in text.splitlines() if re.search(r'[|│]', row)]
    heads = [h.lower() for h in table[0]] if table else []
    if 'password' in heads:
        password = table[1][heads.index('password')]
    else:
        pairs = {row[0].lower(): row[1] for row in table if len(row) == 2}
        password = pairs.get('password')
except IndexError:
    pass
connected = False
if password:
    escaped = password.replace('\\', '\\\\').replace('"', '\\"')
    with tempfile.NamedTemporaryFile('w', prefix='fokus-', dir='/dev/shm' if os.path.isdir('/dev/shm') else None) as cnf:
        os.chmod(cnf.name, 0o600)
        cnf.write('[client]\nuser=root\npassword="%s"\nhost=127.0.0.1\nprotocol=TCP\n' % escaped)
        cnf.flush()
        code, text, _ = run('mysql', '--defaults-extra-file=' + cnf.name, '-BN', '-e',
                            "SELECT VERSION(), @@log_bin, @@log_bin_trust_function_creators,"
                            " (SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='fokus_prod'),"
                            " (SELECT COUNT(*) FROM mysql.user WHERE user IN ('fokus_app_prod','fokus_migr_prod','fokus_backup_prod'))")
        connected = code == 0 and len(text.split('\t')) == 5
password = None
line('Senha do MySQL lida do painel e aceita', yes(connected))
if connected:
    mysql, binlog, trust, base, accounts = text.split('\t')
    line('Versão do MySQL', mysql)
    line('Gatilhos liberados para a migração', yes(binlog == '0' or trust == '1'))
    line('Banco ou contas de produção já existem', yes(base != '0' or accounts != '0'))
    if binlog != '0' and trust != '1':
        later.append('liberar no MySQL a criação de gatilhos (log_bin_trust_function_creators=1), que a migração 022 exige')
    if base != '0' or accounts != '0':
        problems.append('já existe banco ou conta de produção no MySQL')
else:
    problems.append('não consegui entrar no MySQL com a senha do painel')

# Folga
memory = {k: int(v.split()[0]) for k, v in (r.split(':') for r in open('/proc/meminfo') if ':' in r)}
disk = shutil.disk_usage('/')
line('Memória disponível', '%d MB' % (memory['MemAvailable'] // 1024))
line('Disco disponível', '%d GB' % (disk.free // 1024 ** 3))

print()
print('RESULTADO: ' + ('há pontos a resolver antes: ' + '; '.join(problems) if problems else 'nada impede a criação do site.'))
for item in later:
    print('PENDENTE antes de publicar o módulo (etapa 7): ' + item + '.')
print()
print('Código com os detalhes técnicos, sem senhas (copie também):')
print('FK3:' + base64.b64encode(zlib.compress(json.dumps(data, ensure_ascii=False).encode(), 9)).decode() + ':FIM')
PY
