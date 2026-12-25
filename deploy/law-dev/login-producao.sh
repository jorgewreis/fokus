#!/usr/bin/env bash
# Etapa 4 do plano de produção do Fokus Law: cadastra o login do Law no Fokus Cloud de produção (REI-689, REI-694).
#
# Rodar como root, a partir de uma cópia do repositório, depois de site-producao.sh criar:
#   bash login-producao.sh conferir   só lê: não cria, não altera e não reinicia nada
#   bash login-producao.sh criar      confere, pede um "sim", muda e confere de novo
#   bash login-producao.sh ligar      etapa 7, chamado por ligar-producao.sh: grava as duas senhas internas com que o Cloud
#                                     e o Law conversam no próprio servidor (lotações e convites). Cancelado, termina com 3.
#
# O que "criar" muda:
#   - gera a chave que assina o login, legível só pelo PHP do site, se ainda não houver uma;
#   - grava cinco linhas FOKUS_OIDC_* na configuração do Fokus Cloud, sem tocar nas outras;
#   - corrige o emissor na configuração do Law de produção: o endereço sem www redireciona, e o Law recusa redirecionamento.
# A cópia do que havia antes fica em /root/.fokus-etapa4-<data> (só root). Se o Cloud deixar de responder como antes, a
# configuração anterior volta sozinha. Nenhuma senha ou chave é mostrada.
#
# A versão do Cloud em produção é selada e não usa cache de configuração: a mudança vale na hora, sem reiniciar nada. Por isso
# este script nunca roda config:cache, que quebraria o selo.
set -euo pipefail

MODE="${1:-}"
case "$MODE" in conferir|criar|ligar) ;; *) echo "Uso: bash $0 conferir|criar" >&2; exit 2 ;; esac
[ "$(id -u)" -eq 0 ] || { echo "ERRO: rode como root." >&2; exit 1; }
command -v python3 >/dev/null || { echo "ERRO: python3 não encontrado." >&2; exit 1; }
export MODE
exec python3 - <<'PY'
import glob, json, os, pwd, re, secrets, shutil, stat, subprocess, sys, tempfile, time

env = os.environ
MODE = env['MODE']
SITE = env.get('CLOUD_SITE', 'fokuscloud.com.br')
ISSUER = env.get('CLOUD_ISSUER', 'https://www.fokuscloud.com.br')
CALLBACK = env.get('LAW_CALLBACK', 'https://law.fokuscloud.com.br/auth/callback')
HOMES, PHP_DIR = env.get('HOMES', '/home'), env.get('PHP_DIR', '/etc/php')
LAW_USER = env.get('SITE_USER', 'law-fokus-prod')
LAW_SHARED = '%s/%s/law-modulo/shared' % (HOMES, LAW_USER)
LOCAL = env.get('LOCAL_ADDRESS', '127.0.0.1')
LAW_API = env.get('LAW_API', 'http://127.0.0.1:3411')
STAGE = 7 if MODE == 'ligar' else 4
BACKUPS = env.get('BACKUP_PARENT', '/root')
CLIENT, NEW_KEY_ID = 'fokus-law-web', 'fokus-cloud-2026-12'
DISCOVERY = '/.well-known/openid-configuration'
os.umask(0o077)
problems, pending = [], []


def run(*args, stdin=None, timeout=40):
    try:
        out = subprocess.run(args, input=stdin, stdin=None if stdin is not None else subprocess.DEVNULL,
                             capture_output=True, encoding='utf-8', errors='replace', timeout=timeout, cwd='/')
        return out.returncode, out.stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return 127, ''


def yes(value):
    return 'sim' if value else 'não'


def line(label, value):
    print('%-28s %s' % (label + ':', value), flush=True)


def stop(message):
    print('\nRESULTADO: PAROU. ' + message, flush=True)
    sys.exit(1)


def unexpected(kind, error, trace):
    """Erro não previsto antes de qualquer mudança: diz onde foi, sem despejar o rastro na tela do celular."""
    while trace.tb_next:
        trace = trace.tb_next
    print('\nRESULTADO: PAROU. Nada foi alterado. Erro inesperado: %s, linha %d.' % (kind.__name__, trace.tb_lineno), flush=True)


sys.excepthook = unexpected


def ask(prompt):
    """Pergunta no terminal de quem rodou o comando; sem terminal, segue sem resposta."""
    try:
        with open('/dev/tty', 'w') as screen, open('/dev/tty') as keyboard:
            screen.write(prompt)
            screen.flush()
            return keyboard.readline().strip()
    except OSError:
        return ''


def settings(path):
    """Linhas CHAVE=valor, sem aspas. A primeira ocorrência vale, como no Laravel."""
    values = {}
    for row in open(path, encoding='utf-8'):
        found = re.match(r'\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$', row)
        if found:
            values.setdefault(found[1], found[2].strip('"\''))
    return values


def write(path, text, like):
    """Troca o arquivo de uma vez, com o mesmo dono e as mesmas permissões."""
    info = os.stat(like)
    handle, temporary = tempfile.mkstemp(dir=os.path.dirname(path), prefix='.fokus-')
    try:
        with os.fdopen(handle, 'w', encoding='utf-8') as out:
            out.write(text)
            out.flush()
            os.fsync(out.fileno())
        os.chown(temporary, info.st_uid, info.st_gid)
        os.chmod(temporary, stat.S_IMODE(info.st_mode))
        os.replace(temporary, path)
    except BaseException:
        if os.path.exists(temporary):
            os.unlink(temporary)
        raise


def with_values(text, values):
    """Troca o valor das chaves dadas e acrescenta as que faltam; nenhuma outra linha muda."""
    rows, done = text.split('\n'), set()
    kept = []
    for row in rows:
        found = re.match(r'\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=', row)
        if found and found[1] in values:
            if found[1] not in done:
                kept.append('%s=%s' % (found[1], values[found[1]]))
                done.add(found[1])
            continue
        kept.append(row)
    missing = ['%s=%s' % item for item in values.items() if item[0] not in done]
    if missing:
        while kept and kept[-1] == '':
            kept.pop()
        kept += missing + ['']
    return '\n'.join(kept)


def get(path):
    """Código e corpo da resposta do Cloud, direto no servidor. Nunca segue redirecionamento.

    As páginas públicas do login ficam até 5 minutos no cache do servidor web, compactadas para quem pediu primeiro. Por isso
    a resposta é sempre descompactada, e quem precisa da resposta de agora acrescenta fresh() ao endereço.
    """
    host = re.sub(r'^https?://', '', ISSUER).split('/')[0]
    name, _, port = host.partition(':')
    port = port or ('443' if ISSUER.startswith('https') else '80')
    where = ['-k', '--resolve', '%s:%s:%s' % (name, port, LOCAL)]
    code, out = run('curl', '-s', '--compressed', '-m', '20', *where, '-H', 'Accept: application/json', '-w', '\n%{http_code}', ISSUER + path)
    body, _, status = out.rpartition('\n')
    return (int(status) if code == 0 and status.isdigit() else 0), body


def fresh():
    return '?conferencia=' + secrets.token_hex(8)


def health(expected=None):
    """O que as empresas usam hoje e não pode mudar. Tenta de novo: o selo só atende uma consulta por vez."""
    for attempt in range(4):
        probe = '/_deployment/release?deploy_probe=' + secrets.token_hex(24)
        found = {'tela de login': get('/entrar')[0], 'lista de empresas': get('/api/auth/login-companies'),
                 'selo da versão': get(probe)[0]}
        if found == expected or (expected is None and found['selo da versão'] == found['tela de login'] == 200):
            break
        time.sleep(2)
    return found


def parsed(body):
    try:
        value = json.loads(body)
        return value if isinstance(value, dict) else {}
    except ValueError:
        return {}


def page_open():
    """A página responde, mesmo que ainda com o emissor antigo?"""
    status, body = get(DISCOVERY + fresh())
    return status == 200 and bool(parsed(body).get('issuer'))


def signing(key_id):
    status, body = get('/api/oauth/jwks.json' + fresh())
    return status == 200 and any(k.get('kid') == key_id for k in parsed(body).get('keys', []))


def known_client():
    """Um pedido de login do Law precisa ser aceito; com retorno para outro endereço, recusado."""
    query = ('/oauth/authorize?response_type=code&client_id=%s&scope=openid&state=%s&nonce=%s&code_challenge=%s'
             '&code_challenge_method=S256&redirect_uri=' % (CLIENT, 'a' * 43, 'b' * 43, 'c' * 43))
    right = get(query + CALLBACK.replace(':', '%3A').replace('/', '%2F'))[0]
    wrong = get(query + 'https%3A%2F%2Fexample.com%2Fauth%2Fcallback')[0]
    return right in (200, 302, 303) and wrong not in (0, 200, 302, 303)


def law_sees(key_id):
    """O mesmo pedido que o Law fará, com o Node e o usuário dele, pelo endereço público e sem aceitar redirecionamento.

    Primeiro a resposta de agora; depois a do endereço exato, duas vezes: em 25/12/2026, o PageSpeed do servidor web guardava
    a primeira resposta e devolvia as seguintes ilegíveis. A versão do Cloud sem cache nessas páginas corrige isso.
    """
    code = ('const [base, page, extra, kid] = process.argv.slice(1); (async () => {'
            'const ask = async (url) => (await fetch(url + extra, { redirect: "error", signal: AbortSignal.timeout(15000) })).json();'
            'const found = await ask(base + page); const keys = await ask(found.jwks_uri);'
            'process.exit(found.issuer === base && keys.keys.some((key) => key.kid === kid) ? 0 : 1);'
            '})().catch(() => process.exit(1));')
    answers = [run('sudo', '-u', LAW_USER, '-H', 'bash', '-lc', 'node -e "$0" -- "$@"', code, ISSUER, DISCOVERY, extra, key_id)[0] == 0
               for extra in (fresh(), '', '')]
    return 'não' if not answers[0] else 'sim' if all(answers) else 'só sem cache'


print('=== Fokus Law, etapa %d: %s ===' % (STAGE, MODE), flush=True)

# Onde fica o Fokus Cloud de produção
bases = set()
for depth in range(0, 7):
    for link in glob.glob(HOMES + '/*' * depth + '/current'):
        real = os.path.realpath(link)
        if os.path.islink(link) and os.path.isfile(real + '/.release/manifest.json') and os.path.isfile(real + '/public/auth/entrar.js'):
            bases.add(os.path.dirname(os.path.abspath(link)))
base = bases.pop() if len(bases) == 1 else None
line('Fokus Cloud', 'encontrado' if base else 'não encontrado' if not bases else 'há mais de um')
pools = [p for p in glob.glob(PHP_DIR + '/*/fpm/pool.d/*.conf') if os.path.basename(p) in (SITE + '.conf', 'www.' + SITE + '.conf')]
owner = re.search(r'^\s*user\s*=\s*(\S+)', open(pools[0], encoding='utf-8').read(), re.M) if len(pools) == 1 else None
try:
    php_user = pwd.getpwnam(owner[1]) if owner else None
except KeyError:
    php_user = None
line('PHP do site', 'encontrado' if php_user else 'não encontrado')
if not base or not php_user:
    stop('Nada foi alterado. Não reconheci a instalação do Fokus Cloud.')

release = os.path.realpath(base + '/current')
config = os.path.realpath(base + '/shared/.env')
if not os.path.isfile(config) or os.path.realpath(release + '/.env') != config:
    stop('Nada foi alterado. A configuração do Fokus Cloud não está onde eu esperava.')
if os.path.exists(release + '/bootstrap/cache/config.php'):
    problems.append('o Fokus Cloud está com a configuração em cache, e mudá-la quebraria o selo da versão')

current = settings(config)
old_callback = current.get('FOKUS_OIDC_REDIRECT_URI', '')
key_path = current.get('FOKUS_OIDC_PRIVATE_KEY_PATH', '')
has_key = bool(key_path) and os.path.isfile(key_path)
key_id = (current.get('FOKUS_OIDC_KEY_ID') or 'fokus-cloud-2026-01') if has_key else NEW_KEY_ID
wanted = {'FOKUS_OIDC_ISSUER': ISSUER, 'FOKUS_OIDC_CLIENT_ID': CLIENT, 'FOKUS_OIDC_REDIRECT_URI': CALLBACK,
          'FOKUS_OIDC_PRIVATE_KEY_PATH': key_path if has_key else base + '/shared/oidc/%s.pem' % NEW_KEY_ID,
          'FOKUS_OIDC_KEY_ID': key_id}
cloud_done = has_key and all(current.get(k) == v for k, v in wanted.items())
line('Login do Law no Cloud', 'cadastrado' if cloud_done else 'ainda não cadastrado')
line('Chave de assinatura', 'já existe' if has_key else 'ainda não existe')
if old_callback not in ('', CALLBACK):
    problems.append('o Cloud já tem outro sistema cadastrado neste login')

law_files = [LAW_SHARED + '/web.env', LAW_SHARED + '/api.env']
law_ready = all(os.path.isfile(f) for f in law_files)
law_done = law_ready and all(settings(f).get('CLOUD_OIDC_ISSUER') == ISSUER for f in law_files)
line('Law de produção', 'não preparado' if not law_ready else 'endereço certo' if law_done else 'endereço a corrigir')
if not law_ready:
    problems.append('falta a etapa 3 (site-producao.sh criar)')

# Etapa 7: uma senha para o Cloud avisar o Law das lotações e outra para o Law convidar pessoas pelo Cloud. As que já valem
# dos dois lados ficam.
link = {}
if MODE == 'ligar' and law_ready:
    api = settings(law_files[1])
    for name in ('LAW_UNIT_PROJECTION_SECRET', 'LAW_SERVICE_SECRET'):
        same = current.get(name) == api.get(name) and len(api.get(name, '')) >= 32
        link[name] = api[name] if same else secrets.token_hex(32)
    link_cloud = {'LAW_API_URL': LAW_API, 'LAW_OIDC_ISSUER': ISSUER, **link}
    link_law = {'LAW_CLOUD_SERVICE_URL': ISSUER, 'LAW_CLOUD_PORTAL_URL': ISSUER + '/portal/fokus-law', **link}
    link_done = all(current.get(k) == v for k, v in link_cloud.items()) and all(api.get(k) == v for k, v in link_law.items())
    line('Cloud e Law ligados', yes(link_done))
    if not cloud_done or not law_done:
        problems.append('falta a etapa 4 (login-producao.sh criar)')

# Com o login cadastrado, uma empresa já ligada ao Law novo iria para ele, que ainda não tem versão publicada.
count = ("require $argv[1].'/vendor/autoload.php'; $app = require $argv[1].'/bootstrap/app.php';"
         "$app->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap();"
         "echo 'LIGADAS='.Illuminate\\Support\\Facades\\DB::table('law_units')->whereNotNull('law_unit_id')"
         "->whereNotNull('law_organization_id')->where('status', 'ativo')->count();")
php = 'php' + pools[0][len(PHP_DIR):].split('/')[1]
PHP = ('sudo', '-u', pwd.getpwuid(os.stat(config).st_uid).pw_name, env.get('PHP_BIN') or (php if shutil.which(php) else 'php'),
       '-d', 'display_errors=0', '-r')
_, out = run(*PHP, count, release)
linked = re.search(r'LIGADAS=(\d+)', out)
line('Empresas no Law novo', linked[1] if linked else 'não consegui ler')
if not linked:
    problems.append('não consegui ler se há empresa ligada ao Law novo')
elif linked[1] != '0' and not cloud_done:
    problems.append('já há empresa ligada ao Law novo, e ela perderia o acesso até ele ser publicado')

before = health()
good = before['tela de login'] == 200 and before['lista de empresas'][0] == 200
line('Fokus Cloud no ar', yes(good))
line('Selo da versão', 'ok' if before['selo da versão'] == 200 else 'resposta %d' % before['selo da versão'])
if not good:
    problems.append('o Fokus Cloud não respondeu como esperado')
opened = page_open()
line('Página que o Law consulta', 'liberada' if opened else 'bloqueada pelo site')
if not opened:
    pending.append('liberar no CloudPanel a página que o Law consulta')

if problems:
    stop('Nada foi alterado. ' + '; '.join(problems) + '.')
if MODE == 'ligar' and link_done:
    print('\nRESULTADO: Cloud e Law já estavam ligados. Nada foi alterado.')
    sys.exit(0)
if MODE == 'conferir' or (MODE == 'criar' and cloud_done and law_done):
    if not cloud_done or not law_done:
        print('\nRESULTADO: pronto para criar.')
    else:
        good = signing(key_id) and known_client()
        outside = law_sees(key_id) if opened else 'não'
        line('Login do Law responde', yes(good))
        line('O Law enxerga o login', outside)
        if not good:
            stop('O login está cadastrado, mas não responde como esperado.')
        print('\nRESULTADO: ' + ('login do Law pronto.' if outside == 'sim' else 'login cadastrado.'))
        if outside == 'só sem cache':
            pending.append('publicar a versão do Cloud que tira do cache as páginas do login; se ela já está no ar, repita em 5 minutos')
        if opened and outside == 'não':
            pending.append('conferir por que o Law ainda não enxerga o login')
    for item in pending:
        print('Falta: ' + item + '.')
    sys.exit(0)

print('\nTudo pronto. Será mudada só a parte %s do\nLaw na configuração do Fokus Cloud, com cópia do\nque existe hoje. Se algo falhar, volta sozinho.'
      % ('da ligação' if link else 'do login'), flush=True)
if ask('Digite sim para mudar: ').lower() != 'sim':
    print('\nRESULTADO: cancelado. Nada foi alterado.')
    sys.exit(3 if link else 0)

backup = '%s/.fokus-etapa%d-%s' % (BACKUPS, STAGE, time.strftime('%Y%m%d-%H%M%S'))
os.mkdir(backup, 0o700)
originals = {}
for number, path in enumerate([config] + law_files):
    originals[path] = open(path, encoding='utf-8').read()
    shutil.copyfile(path, '%s/%d-%s' % (backup, number, os.path.basename(path).lstrip('.')))
line('\nCópia do que existia', 'feita')


written = {}


def change(path, values):
    """Só escreve se o arquivo ainda for o que foi lido: a mudança de outra pessoa nunca é apagada."""
    if open(path, encoding='utf-8').read() != originals[path]:
        raise RuntimeError('a configuração mudou durante a execução; rode de novo')
    text = with_values(originals[path], values)
    write(path, text, path)
    written[path] = text


def linked_up():
    """O Cloud enxerga a ligação? Só responde sim ou não; nenhum valor sai do PHP."""
    code = ("require $argv[1].'/vendor/autoload.php'; $app = require $argv[1].'/bootstrap/app.php';"
            "$app->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap(); $law = config('services.law_api');"
            "echo 'LIGACAO='.(int) ($law['url'] === $argv[2] && $law['issuer'] === $argv[3]"
            " && strlen($law['projection_secret']) >= 32 && strlen($law['service_secret']) >= 32"
            " && $law['projection_secret'] !== $law['service_secret']);")
    return 'LIGACAO=1' in run(*PHP, code, release, LAW_API, ISSUER)[1]


def restore():
    """Desfaz só o que esta execução escreveu, e só se ninguém mexeu depois."""
    kept = []
    for path, text in written.items():
        if open(path, encoding='utf-8').read() == text:
            write(path, originals[path], path)
        else:
            kept.append(path)
    return kept


try:
    if link:
        change(law_files[1], link_law)
        change(config, link_cloud)
    elif not has_key:
        folder = base + '/shared/oidc'
        os.makedirs(folder, exist_ok=True)
        os.chown(folder, php_user.pw_uid, php_user.pw_gid)
        os.chmod(folder, 0o700)
        target = wanted['FOKUS_OIDC_PRIVATE_KEY_PATH']
        if not os.path.isfile(target):
            code, _ = run('openssl', 'genpkey', '-quiet', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:3072', '-out', target)
            if code:
                raise RuntimeError('não consegui gerar a chave')
        os.chown(target, php_user.pw_uid, php_user.pw_gid)
        os.chmod(target, 0o600)
        # O PHP do site precisa conseguir ler a chave; confere só isso, sem mostrar nada.
        if run('sudo', '-u', php_user.pw_name, 'test', '-r', target)[0]:
            raise RuntimeError('o PHP do site não consegue ler a chave')
    if not link:
        line('Chave de assinatura', 'ok')
        change(config, wanted)
        for path in law_files:
            change(path, {'CLOUD_OIDC_ISSUER': ISSUER})
    time.sleep(1)
    after = health(before)
    changed = [name for name in before if after[name] != before[name]]
    if changed:
        raise RuntimeError('mudou o que não devia: ' + ', '.join(changed))
    line('Fokus Cloud como antes', 'sim')
    if link and not linked_up():
        raise RuntimeError('o Cloud não reconheceu a ligação')
    if not signing(key_id):
        raise RuntimeError('o Cloud não publicou a chave do login')
    if not known_client():
        raise RuntimeError('o Cloud não aceitou o login do Law')
    line('Login do Law responde', 'sim')
except BaseException as error:  # qualquer erro, até o cancelamento pelo teclado, desfaz a mudança
    kept = restore()
    time.sleep(1)
    back = health(before)
    line('Configuração anterior', 'de volta, tudo como antes' if back == before and not kept else 'DE VOLTA, MAS CONFIRA O SITE')
    stop('%s: %s.' % ('A mudança foi desfeita' if written else 'Nada foi alterado', error if isinstance(error, RuntimeError) else type(error).__name__))

if link:
    print('\nRESULTADO: Cloud e Law ligados.')
    sys.exit(0)
if opened:
    outside = law_sees(key_id)
    line('O Law enxerga o login', outside)
    if outside == 'só sem cache':
        pending.append('publicar a versão do Cloud que tira do cache as páginas do login; se ela já está no ar, repita em 5 minutos')
    if outside == 'não':
        pending.append('conferir por que o Law ainda não enxerga o login')
print('\nRESULTADO: login do Law cadastrado.')
for item in pending:
    print('Falta: ' + item + '.')
PY
