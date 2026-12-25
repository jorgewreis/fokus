#!/usr/bin/env bash
# Etapa 3 do plano de produção do Fokus Law: banco, contas, pastas e segredos próprios no VPS (REI-694, REI-927).
# O usuário law-fokus-prod nasce antes, no CloudPanel, junto com um site Node.js só interno (README, seção 11).
#
# Rodar como root, a partir de uma cópia do repositório:
#   bash site-producao.sh conferir   só lê: não cria, não altera e não reinicia nada
#   bash site-producao.sh criar      confere, pede um "sim", cria o que falta e confere de novo
#
# Feito para ser digitado no celular: gera aqui as senhas da produção e nunca as mostra. A do administrador do MySQL vem do
# CloudPanel; se o banco a recusar, é pedida no terminal, sem aparecer nem ser gravada. Pode ser repetido: se parar no meio, a próxima execução continua com as mesmas senhas, guardadas até o fim em /root/.fokus-prod-criacao (modo 600).
# Não toca no DEV, no site antigo, no nginx nem na configuração do MySQL.
set -euo pipefail

MODE="${1:-}"
case "$MODE" in conferir|criar) ;; *) echo "Uso: bash $0 conferir|criar" >&2; exit 2 ;; esac
[ "$(id -u)" -eq 0 ] || { echo "ERRO: rode como root." >&2; exit 1; }
command -v python3 >/dev/null || { echo "ERRO: python3 não encontrado." >&2; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
export MODE HERE
exec python3 - <<'PY'
import getpass, json, os, pwd, re, secrets, shlex, shutil, socket, stat, subprocess, sys, tempfile, urllib.request

env = os.environ
MODE, HERE = env['MODE'], env['HERE']
USER = env.get('SITE_USER', 'law-fokus-prod')
API_PORT, WEB_PORT = env.get('API_PORT', '3411'), env.get('WEB_PORT', '3410')
DEV_API, DEV_WEB = env.get('DEV_API_PORT', '3401'), env.get('DEV_WEB_PORT', '3400')
RESUME = env.get('RESUME_FILE', '/root/.fokus-prod-criacao')
DATABASE = 'fokus_prod'
MIGR, APP, BACKUP = 'fokus_migr_prod', 'fokus_app_prod', 'fokus_backup_prod'
FILES = ('api.env', 'migrate.env', 'web.env', 'deploy.env')
os.umask(0o077)


def run(*args, stdin=None, timeout=60, extra=None):
    try:
        out = subprocess.run(args, input=stdin, stdin=None if stdin is not None else subprocess.DEVNULL,
                             capture_output=True, text=True, timeout=timeout, env={**env, **(extra or {})})
        return out.returncode, out.stdout.strip(), out.stderr.strip()
    except (OSError, subprocess.TimeoutExpired) as error:
        return 127, '', type(error).__name__


def yes(value):
    return 'sim' if value else 'não'


def line(label, value):
    print('%-28s %s' % (label + ':', value), flush=True)


def stop(message):
    print('\nRESULTADO: PAROU. ' + message, flush=True)
    sys.exit(1)


refused = []


def mysql(user, password, sql, database=None):
    """A senha vai por arquivo de modo 600 em memória, apagado em seguida; nunca por argumento."""
    quoted = password.replace('\\', '\\\\').replace('"', '\\"')
    # --defaults-file: só este arquivo vale. Com --defaults-extra-file, um /root/.my.cnf antigo trocaria a senha.
    # A opção loose- é ignorada por clientes que não a têm. O MySQL 8.4 a exige na primeira entrada sem TLS.
    with tempfile.NamedTemporaryFile('w', prefix='fokus-', dir='/dev/shm' if os.path.isdir('/dev/shm') else None) as cnf:
        cnf.write('[client]\nuser="%s"\npassword="%s"\nhost=127.0.0.1\nport=3306\nprotocol=TCP\nloose-get-server-public-key\n'
                  % (user, quoted))
        cnf.flush()
        code, out, err = run('mysql', '--defaults-file=' + cnf.name, '-BN', *([database] if database else []), stdin=sql)
        if code:
            number = re.search(r'ERROR (\d+)', err)
            who = re.search(r"for user '([\w.-]+)'@'([\w.:%-]+)'", err)
            refused.append('erro %s' % (number[1] if number else code) + (' (%s em %s)' % who.groups() if who else ''))
        return code == 0, out


LABELS = 'host user name password port connect command database master credentials mysql server'.split()


def panel_logins():
    """Usuário e senha na resposta do CloudPanel, só em memória. O formato da tabela varia entre versões do painel."""
    code, text, err = run('clpctl', 'db:show:master-credentials')
    text = re.sub(r'\x1b\[[0-9;]*[A-Za-z]', '', text or err)
    lines = [r for r in text.splitlines() if re.search(r'\w', r)]
    # Tabela com barras (em pé ou deitada), ou colunas separadas por dois ou mais espaços.
    rows = [[c.strip() for c in re.split(r'[|│┃]', r.strip().strip('|│┃'))] for r in lines if re.search(r'[|│┃]', r)]
    rows += [re.split(r'\s{2,}', r.strip()) for r in lines if not re.search(r'[|│┃]', r)]

    def values(*names):
        found = re.findall(r'(?im)^\W*(?:%s)\s*[:=]\s*(\S+)' % '|'.join(names), text)
        for number, row in enumerate(rows):
            for position, cell in enumerate(row):
                if cell.lower().rstrip(':') in names:
                    if len(row) == 2 and position == 0:
                        found.append(row[1])
                    if number + 1 < len(rows) and position < len(rows[number + 1]):
                        found.append(rows[number + 1][position])
        return [f for f in found if f.lower().rstrip(':') not in LABELS + ['user name', 'connect command']]

    logins = []
    # O comando de conexão pronto do painel (mysql -h... -u... -p...) é a fonte mais segura: usuário e senha juntos.
    # A linha vai inteira: a senha pode ter barra, e a borda da tabela vira só uma palavra a mais.
    for command in re.findall(r'\bmysql\s+-[^\n]*', text):
        for split in (shlex.split, str.split):
            try:
                words = split(command.strip())
            except ValueError:
                continue
            options = {}
            for number, word in enumerate(words):
                for short, long in (('-u', '--user'), ('-p', '--password')):
                    if word.startswith(long + '='):
                        options[short] = word[len(long) + 1:]
                    elif word.startswith(short) and len(word) > 2:
                        options[short] = word[2:].lstrip('=')
                    elif word == short and number + 1 < len(words) and not words[number + 1].startswith('-'):
                        options[short] = words[number + 1]
            if options.get('-p'):
                logins.append((options.get('-u', 'root'), options['-p']))
    users = values('user name', 'username', 'user') + ['root']
    logins += [(user, password) for password in values('password') if len(password) >= 6 for user in users[:2]]
    logins = [(u, p) for u, p in dict.fromkeys(logins) if re.fullmatch(r'[\w.-]{1,32}', u)][:6]
    # Só a forma da resposta, para diagnóstico: rótulos conhecidos ficam, todo o resto vira um ponto.
    shape = [' '.join(w if re.sub(r'\W', '', w).lower() in LABELS else re.sub(r'[^|│┃:]+', '.', w) for w in r.split())
             for r in lines[:8]]
    return logins, code, shape


def busy(port):
    with socket.socket() as probe:
        probe.settimeout(2)
        return probe.connect_ex(('127.0.0.1', int(port))) == 0


def dev_up():
    """O DEV fica no mesmo servidor: precisa estar igual antes e depois."""
    result = []
    for port, path in ((DEV_API, '/health/ready'), (DEV_WEB, '/signed-out')):
        try:
            result.append(urllib.request.urlopen('http://127.0.0.1:%s%s' % (port, path), timeout=10).status == 200)
        except OSError:
            result.append(False)
    return all(result)


def missing_files(shared):
    return [f for f in FILES if not os.path.isfile(os.path.join(shared, f))]


print('=== Fokus Law, etapa 3: %s ===' % MODE, flush=True)
problems = []

try:
    home = pwd.getpwnam(USER).pw_dir
except KeyError:
    home = None
line('Usuário ' + USER, 'ok' if home else 'não existe')
if not home:
    problems.append('crie antes o usuário %s no CloudPanel' % USER)
elif home != '/home/' + USER:
    problems.append('a pasta do usuário não é /home/%s' % USER)
shared = '/home/%s/law-modulo/shared' % USER

if home:
    _, node, _ = run('sudo', '-u', USER, '-H', 'bash', '-lc', 'node -v && command -v npm >/dev/null')
    version = re.search(r'v(\d+)\.(\d+)\.', node)
    major, minor = (int(version[1]), int(version[2])) if version else (0, 0)
    good = (major in (22, 24) and minor >= 11) or major >= 26
    line('Node', node.split()[-1] if good else 'não serve (%s)' % (node or 'ausente'))
    if not good:
        problems.append('o Node do usuário precisa ser 24.11 ou mais novo')

for label, port in (('web', WEB_PORT), ('API', API_PORT)):
    used = busy(port)
    line('Porta %s (%s)' % (port, label), 'em uso' if used else 'livre')
    if used:
        problems.append('a porta %s já está em uso' % port)

dev_before = dev_up()
line('Sistema de testes no ar', yes(dev_before))

QUESTION = ("SELECT @@log_bin, @@log_bin_trust_function_creators,"
            " (SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='%s'),"
            " (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='%s'),"
            " (SELECT COUNT(*) FROM mysql.user WHERE user='%s' AND host IN ('localhost','127.0.0.1')),"
            " (SELECT COUNT(*) FROM mysql.user WHERE user='%s' AND host IN ('localhost','127.0.0.1')),"
            " (SELECT COUNT(*) FROM mysql.user WHERE user='%s');" % (DATABASE, DATABASE, MIGR, APP, BACKUP))
logins, panel_code, shape = panel_logins()
admin, root, ok, text = 'root', None, False, ''
for user, password in logins:
    ok, text = mysql(user, password, QUESTION)
    if ok:
        admin, root = user, password
        break
logins, attempts = None, len(logins)


def ask(prompt, secret=False):
    """Pergunta no terminal de quem rodou o comando; sem terminal, segue sem resposta."""
    try:
        with open('/dev/tty', 'w') as screen, open('/dev/tty') as keyboard:
            if secret:
                return getpass.getpass(prompt)
            screen.write(prompt)
            screen.flush()
            return keyboard.readline().strip()
    except (OSError, EOFError):
        return ''


if not ok:
    print('\nO banco recusou a senha guardada no CloudPanel.\nDigite a senha atual do root do MySQL.'
          '\nEla não aparece na tela nem é gravada.\nPara desistir, só confirme em branco.', flush=True)
    for attempt in range(3):
        typed = ask('Senha: ', secret=True)
        if not typed:
            break
        ok, text = mysql('root', typed, QUESTION)
        if ok:
            admin, root = 'root', typed
            break
        print('O banco recusou esta senha.', flush=True)
    typed = None
    print(flush=True)
numbers = text.split('\t') if ok else []
ok = ok and len(numbers) == 7
line('Entrada no MySQL', 'ok' if ok else 'falhou')
if not ok:
    line('  tentativas', attempts)
    line('  recusa', '; '.join(dict.fromkeys(refused)) or 'nenhuma')
    # O acesso que o próprio root do servidor já tem configurado, sem informar senha nenhuma.
    line('  root entra sem senha', yes(run('mysql', '-BN', stdin='SELECT 1;')[0] == 0))
    line('  painel', 'código %d' % panel_code)
    for row in shape:
        print('    ' + row[:44])
binlog, trust, base, tables, migr_hosts, app_hosts, _ = (int(n) for n in numbers) if ok else (0,) * 7
if ok and admin != 'root':
    problems.append('o administrador do MySQL se chama %s, e não root' % admin)
if not ok:
    problems.append('não consegui entrar no MySQL')

done = bool(home) and not missing_files(shared)
resuming = os.path.isfile(RESUME)
line('Banco de produção', 'não verificado' if not ok else ('existe, %d tabelas' % tables) if base else 'ainda não existe')
line('Arquivos de configuração', 'prontos' if done else 'faltam')
if ok and not done and not resuming and (migr_hosts or app_hosts):
    problems.append('já existem contas do MySQL de produção criadas por outro caminho')
if ok and not done and tables:
    problems.append('o banco de produção já tem tabelas')

memory = {k: int(v.split()[0]) for k, v in (r.split(':') for r in open('/proc/meminfo') if ':' in r)}
free_mb, free_gb = memory['MemAvailable'] // 1024, shutil.disk_usage('/').free // 1024 ** 3
line('Memória e disco livres', '%d MB, %d GB' % (free_mb, free_gb))
if free_mb < 500 or free_gb < 5:
    problems.append('pouca memória ou pouco disco livre')

if problems:
    stop('Nada foi alterado. ' + '; '.join(problems) + '.')
if MODE == 'conferir':
    print('\nRESULTADO: ' + ('já está criado.' if done else 'pronto para criar.'))
    sys.exit(0)
if done and not resuming:
    print('\nRESULTADO: já estava criado. Nada foi alterado.')
    sys.exit(0)

print('\nTudo pronto. Serão criados o banco, as contas, as\npastas e as senhas da produção. O resto não muda.', flush=True)
if ask('Digite sim para criar: ').lower() != 'sim':
    print('\nRESULTADO: cancelado. Nada foi alterado.')
    sys.exit(0)

if resuming:
    passwords = json.load(open(RESUME))
else:
    # Só letras, números, _ e -: valem sem aspas no .env e no MySQL. O prefixo atende à política de senha do servidor.
    passwords = {name: 'Fk1_' + secrets.token_urlsafe(36) for name in (MIGR, APP)}
    with os.fdopen(os.open(RESUME, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as saved:
        json.dump(passwords, saved)


def step(number, title, script, stdin, extra):
    print('\n%d/3 %s...' % (number, title), flush=True)
    code, out, err = run('bash', os.path.join(HERE, script), stdin=stdin, timeout=900, extra={'LAW_ENV': 'prod', **extra})
    if code:
        # Defesa extra: os scripts não mostram senhas, mas nenhuma pode aparecer aqui em hipótese alguma.
        tail = '\n'.join((out + '\n' + err).splitlines()[-12:])
        for secret in (root, *passwords.values()):
            tail = tail.replace(secret, '***')
        print(tail)
        stop('Falhou em "%s". Pode rodar de novo depois de resolver.' % title)
    print('    feito', flush=True)


# O script do banco só pergunta a senha das contas que faltam, nesta ordem.
answers = [root] + [passwords[MIGR]] * (2 if migr_hosts < 2 else 0) + [passwords[APP]] * (2 if app_hosts < 2 else 0)
step(1, 'Banco e contas', 'create-dev-database.sh', '\n'.join(answers) + '\n', {})
step(2, 'Pastas, PM2 e segredos', 'prepare-server.sh', '\n'.join([passwords[APP]] * 2 + [passwords[MIGR]] * 2) + '\n',
     {'SITE_USER': USER, 'BASE': '/home/%s/law-modulo' % USER, 'WEB_ORIGIN': 'https://law.fokuscloud.com.br',
      'CLOUD_ISSUER': 'https://www.fokuscloud.com.br', 'API_PORT': API_PORT, 'WEB_PORT': WEB_PORT})

print('\n3/3 Conferindo...', flush=True)
failures = []
for name, file in ((APP, 'api.env'), (MIGR, 'migrate.env')):
    values = dict(r.rstrip('\n').split('=', 1) for r in open(os.path.join(shared, file)) if '=' in r and not r.startswith('#'))
    entered = values.get('LAW_DATABASE_USER') == name and values.get('LAW_DATABASE_NAME') == DATABASE \
        and mysql(name, values.get('LAW_DATABASE_PASSWORD', ''), 'SELECT 1;', DATABASE)[0]
    line('Conta ' + name, 'ok' if entered else 'falhou')
    if not entered:
        failures.append('a conta %s não entrou no banco' % name)
owner = pwd.getpwnam(USER).pw_uid
private = all((s := os.stat(os.path.join(shared, f))).st_uid == owner and stat.S_IMODE(s.st_mode) == 0o600 for f in FILES)
line('Arquivos protegidos', yes(private))
if not private:
    failures.append('os arquivos de configuração não estão protegidos')
dev_after = dev_up()
line('Sistema de testes no ar', yes(dev_after))
if dev_before and not dev_after:
    failures.append('o sistema de testes parou de responder')
if failures:
    stop('; '.join(failures) + '.')
os.remove(RESUME)
print('\nRESULTADO: servidor preparado.')
if binlog and not trust:
    print('Falta, antes da etapa 7: liberar gatilhos no MySQL.')
PY
