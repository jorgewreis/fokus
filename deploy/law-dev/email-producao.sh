#!/usr/bin/env bash
# Liga o envio de e-mail do Fokus Law de produção com a mesma conta que o Fokus Cloud já usa (Jorge, 30/12/2026).
#
# Rodar como root, a partir de uma cópia do repositório:
#   bash email-producao.sh conferir   só lê: diz o que falta, sem alterar nem reiniciar nada
#   bash email-producao.sh ligar      confere, pede a confirmação, grava, reinicia a API do Law e confere de novo
#   bash email-producao.sh desligar   volta o envio para "off", apaga a cópia da senha e reinicia a API do Law
#
# A conta, a senha e o remetente vêm da configuração do Fokus Cloud, que só é lida. Nada precisa ser digitado, e nenhuma senha
# é mostrada: a tela traz só o endereço do remetente. Antes de gravar, o script entra na conta de e-mail e sai, sem mandar
# mensagem. Nenhum e-mail é enviado por este comando.
#
# Se a senha da conta mudar no Cloud, rode "ligar" de novo: o Law guarda uma cópia dela.
#
# A cópia do que havia antes fica em /root/.fokus-email-<data> (só root). Se o Law não voltar a atender, a configuração
# anterior volta sozinha.
#
# Pelo celular (Jorge, 31/12/2026), sem root e sem terminal: o workflow law-email-envio.yml roda este mesmo arquivo como o
# usuário do site do Law, que é o dono da configuração. Como esse usuário não lê a do Cloud, a conta chega cifrada:
#   chave     cria uma chave descartável e uma pasta de passagem; a parte privada nunca sai do Law
#   receber   abre a conta que o Cloud deixou na pasta (email-conta-cloud.php), liga o envio e apaga a chave e a pasta
#   parar     o mesmo que "desligar"
# Quem declara a autorização do tribunal é quem aciona o workflow e digita a palavra; "receber" só roda depois dela.
set -euo pipefail

MODE="${1:-}"
case "$MODE" in
  conferir|ligar|desligar) [ "$(id -u)" -eq 0 ] || { echo "ERRO: rode como root." >&2; exit 1; } ;;
  chave|receber|parar) [ "$(id -u)" -ne 0 ] || { echo "ERRO: este modo é do usuário do site do Law, não do root." >&2; exit 1; } ;;
  *) echo "Uso: bash $0 conferir|ligar|desligar" >&2; exit 2 ;;
esac
export PASSAGE="${2:-}" CHECK="${3:-}" DECLARED="${4:-}"
command -v python3 >/dev/null || { echo "ERRO: python3 não encontrado." >&2; exit 1; }
export MODE
exec python3 - <<'PY'
import atexit, base64, glob, hashlib, json, os, pwd, re, shutil, signal, smtplib, ssl, stat, subprocess, sys, tempfile, time

env = os.environ
BY_PHONE = env['MODE'] in ('chave', 'receber', 'parar')
MODE = {'receber': 'ligar', 'parar': 'desligar'}.get(env['MODE'], env['MODE'])
SITE = env.get('CLOUD_SITE', 'fokuscloud.com.br')
HOMES, PHP_DIR = env.get('HOMES', '/home'), env.get('PHP_DIR', '/etc/php')
LAW_USER = env.get('SITE_USER', 'law-fokus-prod')
SHARED = '%s/%s/law-modulo/shared' % (HOMES, LAW_USER)
API_FILE = SHARED + '/api.env'
PASSAGES = env.get('PASSAGE_PARENT', '/tmp')
BACKUPS = SHARED if BY_PHONE else env.get('BACKUP_PARENT', '/root')
TLS_PORT = int(env.get('SMTP_TLS_PORT', '465'))  # muda só nos testes
WAIT = int(env.get('READY_SECONDS', '40'))
os.umask(0o077)


def run(*args, stdin=None, timeout=60):
    try:
        out = subprocess.run(args, input=stdin, stdin=None if stdin is not None else subprocess.DEVNULL,
                             capture_output=True, encoding='utf-8', errors='replace', timeout=timeout, cwd='/')
        return out.returncode, out.stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return 127, ''


def line(label, value):
    print('%-26s %s' % (label + ':', value), flush=True)


def stop(message):
    print('\nRESULTADO: PAROU. ' + message, flush=True)
    sys.exit(1)


def unexpected(kind, error, trace):
    """Erro não previsto antes de qualquer mudança: diz onde foi, sem despejar o rastro, que poderia trazer um valor."""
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


def write(path, text):
    """Troca o arquivo de uma vez, com o mesmo dono e as mesmas permissões."""
    info = os.stat(path)
    handle, temporary = tempfile.mkstemp(dir=os.path.dirname(path), prefix='.fokus-')
    try:
        with os.fdopen(handle, 'w', encoding='utf-8') as out:
            out.write(text)
            out.flush()
            # Pelo arquivo já aberto, nunca pelo caminho: a pasta é do usuário do site.
            os.fchown(out.fileno(), info.st_uid, info.st_gid)
            os.fchmod(out.fileno(), stat.S_IMODE(info.st_mode))
            os.fsync(out.fileno())
        os.replace(temporary, path)
    except BaseException:
        if os.path.exists(temporary):
            os.unlink(temporary)
        raise


def with_values(text, values):
    """Troca o valor das chaves dadas e acrescenta as que faltam; nenhuma outra linha muda."""
    kept, done = [], set()
    for row in text.split('\n'):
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


def quoted(value):
    """Entre aspas, de um jeito que o Node e o shell leem igual. Sem jeito seguro, devolve None."""
    if re.search(r'[\x00-\x1f\x7f]', value):
        return None
    if "'" not in value:
        return "'%s'" % value
    return '"%s"' % value if not re.search(r'["\\$`]', value) else None


def as_law(command, *args, stdin=None, timeout=60):
    if BY_PHONE:
        return run('bash', '-lc', command, '-', *args, stdin=stdin, timeout=timeout)
    return run('sudo', '-u', LAW_USER, '-H', 'bash', '-lc', command, '-', *args, stdin=stdin, timeout=timeout)


def law_reads(expected):
    """O Node do Law lê do arquivo exatamente estes valores? Eles vão pela entrada, nunca pela linha de comando."""
    code = ("let text = ''; process.stdin.on('data', (part) => { text += part; }).on('end', () => {"
            "const wanted = JSON.parse(text); console.log(Object.keys(wanted).every((name) => process.env[name] === wanted[name]) ? 'IGUAL' : 'DIFERENTE'); });")
    clean = 'env -i PATH="$PATH" HOME="$HOME" node --env-file="$1" -e "$2"'
    return as_law(clean, API_FILE, code, stdin=json.dumps(expected))[1].endswith('IGUAL')


def deploy_value(name, default):
    if os.path.isfile(SHARED + '/deploy.env'):
        for row in open(SHARED + '/deploy.env', encoding='utf-8'):
            found = re.match(r'\s*%s\s*=\s*["\']?([A-Za-z0-9-]+)["\']?\s*$' % name, row)
            if found:
                return found[1]
    return default


APP = 'fokus-law-api-' + deploy_value('LAW_PM2_SUFFIX', 'prod')
READY = 'http://127.0.0.1:%s/health/ready' % deploy_value('LAW_API_PORT', '3411')


def ready(seconds=0):
    limit = time.time() + seconds
    while True:
        if run('curl', '-s', '-o', '/dev/null', '-m', '5', '-w', '%{http_code}', READY)[1] == '200':
            return True
        if time.time() >= limit:
            return False
        time.sleep(1)


def process():
    """Número do processo da API no PM2, ou vazio. A lista traz a configuração inteira: só o número sai daqui."""
    out = as_law('pm2 jlist')[1]
    try:
        apps = json.loads(out[out.index('['):])
        return [str(app['pid']) for app in apps if app.get('name') == APP and app.get('pm2_env', {}).get('status') == 'online'][0]
    except (ValueError, IndexError, KeyError, TypeError):
        return ''


def reload():
    before = process()
    code, _ = as_law('pm2 reload "$1"', APP, timeout=120)
    return code == 0 and ready(WAIT) and process() not in ('', before)


def key_file(passage):
    return '%s/.fokus-email-chave-%s' % (SHARED, passage.rsplit('-', 1)[1])


def forget(passage):
    """Apaga a chave e a pasta de passagem. A pasta é do Law, mesmo com o arquivo escrito pelo Cloud."""
    for path in (key_file(passage), passage + '/conta'):
        if os.path.lexists(path):
            os.unlink(path)
    if os.path.isdir(passage) and not os.path.islink(passage):
        shutil.rmtree(passage, ignore_errors=True)


def new_passage():
    """Cria a chave descartável. Só a parte pública e o nome da pasta aparecem."""
    # Sobras de uma tentativa que parou no meio: sem a chave, a conta cifrada não serve a ninguém.
    for old in glob.glob(SHARED + '/.fokus-email-chave-*'):
        forget('%s/fokus-email-%s' % (PASSAGES, old.rsplit('-', 1)[1]))
    passage = tempfile.mkdtemp(prefix='fokus-email-', dir=PASSAGES)
    if not re.fullmatch(r'[a-z0-9_]+', passage.rsplit('-', 1)[1]):
        stop('Nada foi alterado. Não consegui criar a pasta de passagem.')
    code = ("const { publicKey, privateKey } = require('node:crypto').generateKeyPairSync('rsa', { modulusLength: 4096,"
            "publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });"
            "require('node:fs').writeFileSync(process.argv[1], privateKey, { mode: 0o600, flag: 'wx' });"
            "console.log('PUBLICA=' + Buffer.from(publicKey).toString('base64'));")
    status, out = as_law('node -e "$1" "$2"', code, key_file(passage))
    public = re.search(r'PUBLICA=([A-Za-z0-9+/=]+)', out)
    if status != 0 or not public:
        forget(passage)
        stop('Nada foi alterado. Não consegui criar a chave descartável.')
    # O Cloud só precisa escrever: a pasta não pode ser listada por outro usuário.
    os.chmod(passage, 0o733)
    print('PASTA=%s\nCHAVE=%s\nRESULTADO: chave criada. O envio não mudou.' % (passage, public[1]), flush=True)


def passed_account():
    """A conta que o Cloud deixou cifrada. Confere o arquivo e o abre só na memória."""
    passage = env['PASSAGE']
    try:
        with open(os.open(passage + '/conta', os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as sent:
            sealed = sent.read(4096)
    except OSError:
        stop('Nada foi alterado. A conta do Fokus Cloud não chegou; recomece pelo botão.')
    if hashlib.sha256(sealed).hexdigest() != env['CHECK']:
        stop('Nada foi alterado. A conta recebida não é a que o Fokus Cloud enviou.')
    code = ("const { constants, privateDecrypt } = require('node:crypto'); const key = require('node:fs').readFileSync(process.argv[1]);"
            "let text = ''; process.stdin.on('data', (part) => { text += part; }).on('end', () => { console.log('CONTA=' +"
            "privateDecrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' }, Buffer.from(text, 'base64')).toString('base64')); });")
    return as_law('node -e "$1" "$2"', code, key_file(passage), stdin=base64.b64encode(sealed).decode())[1]


print('=== Fokus Law, e-mail de produção: %s ===' % MODE, flush=True)
if not os.path.isfile(API_FILE):
    stop('Nada foi alterado. Não encontrei o Law de produção neste servidor.')
if BY_PHONE and os.stat(API_FILE).st_uid != os.getuid():
    stop('Nada foi alterado. Este usuário não é o dono da configuração do Law.')
if MODE == 'chave':
    new_passage()
    sys.exit(0)
if env['MODE'] == 'receber':
    if not re.fullmatch(re.escape(PASSAGES) + r'/fokus-email-[a-z0-9_]+', env['PASSAGE']):
        stop('Nada foi alterado. A pasta de passagem não foi informada.')
    atexit.register(forget, env['PASSAGE'])  # Dê certo ou não, a chave e a conta cifrada não ficam no servidor.
original = open(API_FILE, encoding='utf-8').read()


def now(name):
    found = re.findall(r'^\s*(?:export\s+)?%s\s*=\s*(.*?)\s*$' % name, original, re.M)
    return found[-1].strip('"\'') if found else ''


live = now('LAW_MESSAGING_MODE') == 'live'
authorized = now('LAW_MESSAGING_COURT_AUTHORIZATION') == 'confirmed'
complete = live and authorized and bool(now('SMTP_HOST') and now('SMTP_FROM'))
line('Envio de e-mail do Law', 'ligado' if complete else 'incompleto' if live else 'desligado')
if not process() or not ready():
    stop('Nada foi alterado. O Law de produção não está atendendo; resolva isso antes.')
line('Law no ar', 'sim')


SIGNALS = (signal.SIGHUP, signal.SIGTERM, signal.SIGINT)


def interrupted(number, frame):
    raise RuntimeError('o comando foi interrompido')


def show(label, value):
    """Com a conexão caída não há mais tela, e isso não pode parar a restauração."""
    try:
        line(label, value)
    except OSError:
        pass


def undo(text):
    """Devolve o arquivo anterior, se ninguém mexeu depois, e reinicia. Diz o que conseguiu."""
    try:
        if open(API_FILE, encoding='utf-8').read() != text:
            return 'Outra pessoa mudou o arquivo, e ele ficou como está', False
        write(API_FILE, original)
    except OSError:
        return 'NÃO CONSEGUI DESFAZER A MUDANÇA', False
    return 'A mudança foi desfeita', reload()


def change(values, expected, done):
    """Grava, reinicia e confere. Qualquer falha, até a queda da conexão, devolve o arquivo anterior e reinicia de novo."""
    backup = tempfile.mkdtemp(prefix=time.strftime('.fokus-email-%Y%m%d-%H%M%S-'), dir=BACKUPS)
    shutil.copyfile(API_FILE, backup + '/api.env')
    line('\nCópia do que existia', 'feita')
    text, written = with_values(original, values), False
    for number in SIGNALS:
        signal.signal(number, interrupted)
    try:
        if open(API_FILE, encoding='utf-8').read() != original:
            raise RuntimeError('a configuração mudou durante a execução; rode de novo')
        written = True
        write(API_FILE, text)
        if not law_reads(expected):
            raise RuntimeError('o Law não leu a configuração como foi gravada')
        if not reload():
            raise RuntimeError('o Law não voltou a atender com a configuração nova')
        line('Law no ar', 'sim')
        if BY_PHONE:  # A cópia antiga fica na pasta do site; com o Law no ar, ela só repetiria segredos.
            shutil.rmtree(backup, ignore_errors=True)
    except BaseException as error:
        for number in SIGNALS:
            signal.signal(number, signal.SIG_IGN)
        reason = error if isinstance(error, RuntimeError) else type(error).__name__
        if not written or open(API_FILE, encoding='utf-8').read() == original:
            stop('Nada foi alterado: %s.' % reason)
        outcome, back = undo(text)
        show('Configuração anterior', 'de volta, com o Law no ar' if back else 'CONFIRA O LAW AGORA')
        if back and BY_PHONE:
            shutil.rmtree(backup, ignore_errors=True)
        if not back:
            show('Cópia do que existia', backup)
        stop('%s: %s.' % (outcome, reason))
    print('\nRESULTADO: ' + done, flush=True)


if MODE == 'desligar':
    if not live:
        print('\nRESULTADO: o envio já estava desligado. Nada foi alterado.')
        sys.exit(0)
    if not BY_PHONE and ask('Digite sim para desligar o envio de e-mail do Law: ').lower() != 'sim':
        print('\nRESULTADO: cancelado. Nada foi alterado.')
        sys.exit(0)
    # A cópia da senha sai junto; "ligar" a lê de novo no Cloud.
    change({'LAW_MESSAGING_MODE': 'off', 'SMTP_PASSWORD': ''}, {'LAW_MESSAGING_MODE': 'off', 'SMTP_PASSWORD': ''}, 'envio de e-mail do Law desligado.')
    sys.exit(0)

if BY_PHONE and env['DECLARED'] != 'autorizado':
    stop('Nada foi alterado. Falta a declaração de que o tribunal autorizou o envio.')


def cloud_account():
    """A conta de e-mail do Fokus Cloud, lida pelo próprio Cloud (o painel pode mudar o que está no arquivo). Fica só na memória."""
    bases = set()
    for depth in range(0, 7):
        for link in glob.glob(HOMES + '/*' * depth + '/current'):
            real = os.path.realpath(link)
            if os.path.islink(link) and os.path.isfile(real + '/.release/manifest.json') and os.path.isfile(real + '/public/auth/entrar.js'):
                bases.add(os.path.dirname(os.path.abspath(link)))
    pools = [p for p in glob.glob(PHP_DIR + '/*/fpm/pool.d/*.conf') if os.path.basename(p) in (SITE + '.conf', 'www.' + SITE + '.conf')]
    if len(bases) != 1 or len(pools) != 1:
        stop('Nada foi alterado. Não reconheci a instalação do Fokus Cloud.')
    base = bases.pop()
    release, config = os.path.realpath(base + '/current'), os.path.realpath(base + '/shared/.env')
    if not os.path.isfile(config) or os.path.realpath(release + '/.env') != config:
        stop('Nada foi alterado. A configuração do Fokus Cloud não está onde eu esperava.')
    code = ("require $argv[1].'/vendor/autoload.php'; $app = require $argv[1].'/bootstrap/app.php';"
            "$app->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap(); $smtp = config('mail.mailers.smtp');"
            "echo 'CONTA='.base64_encode(json_encode(['default' => config('mail.default'), 'url' => $smtp['url'] ?? null, 'host' => $smtp['host'] ?? null,"
            "'port' => $smtp['port'] ?? null, 'user' => $smtp['username'] ?? null, 'password' => $smtp['password'] ?? null, 'from' => config('mail.from.address')]));")
    php = 'php' + pools[0][len(PHP_DIR):].split('/')[1]
    _, out = run('sudo', '-u', pwd.getpwuid(os.stat(config).st_uid).pw_name, env.get('PHP_BIN') or (php if shutil.which(php) else 'php'),
                 '-d', 'display_errors=0', '-r', code, release)
    return out


out = passed_account() if BY_PHONE else cloud_account()
found = re.search(r'CONTA=([A-Za-z0-9+/=]+)', out)
try:
    account = json.loads(base64.b64decode(found[1])) if found else {}
except ValueError:
    account = {}
text_of = lambda name: str(account.get(name) or '')
host, port, user, password, sender = (text_of(name) for name in ('host', 'port', 'user', 'password', 'from'))
if account.get('default') != 'smtp' or account.get('url'):
    stop('Nada foi alterado. O Fokus Cloud não envia e-mail do jeito que eu esperava (conta comum, por SMTP).')
if not (re.fullmatch(r'[A-Za-z0-9.-]+', host) and re.fullmatch(r'\d{2,5}', port) and user and password
        and re.fullmatch(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', sender)):
    stop('Nada foi alterado. A conta de e-mail do Fokus Cloud está incompleta.')
line('Conta do Fokus Cloud', 'encontrada')
line('Remetente', 'Fokus Law <%s>' % sender)


def signs_in():
    """Entra na conta com conexão cifrada e sai, sem mandar mensagem. Devolve o motivo da falha, em palavras nossas."""
    context = ssl.create_default_context()
    try:
        if int(port) == TLS_PORT:
            client = smtplib.SMTP_SSL(host, int(port), timeout=20, context=context)
        else:
            client = smtplib.SMTP(host, int(port), timeout=20)
        with client:
            if int(port) != TLS_PORT:
                client.starttls(context=context)
            client.login(user, password)
        return ''
    except smtplib.SMTPAuthenticationError:
        return 'o servidor de e-mail recusou a conta ou a senha do Fokus Cloud'
    except ssl.SSLError:
        return 'a conexão cifrada com o servidor de e-mail falhou'
    except (OSError, smtplib.SMTPException):
        return 'não consegui conversar com o servidor de e-mail'


# Ligar o modo de envio ligaria também estes canais, que não foram pedidos.
others = [label for name, label in (('TELEGRAM_BOT_TOKEN', 'Telegram'), ('LAW_WHATSAPP_ACCESS_TOKEN', 'WhatsApp')) if now(name)]
if others and not live:
    stop('Nada foi alterado. O Law também tem dados de %s, que seriam ligados junto com o e-mail.' % ' e '.join(others))
failure = signs_in()
line('Entrada na conta', 'aceita' if not failure else 'recusada')
if failure:
    stop('Nada foi alterado: %s.' % failure)

expected = {'LAW_MESSAGING_MODE': 'live', 'LAW_MESSAGING_COURT_AUTHORIZATION': 'confirmed', 'SMTP_HOST': host, 'SMTP_PORT': port,
            'SMTP_USER': user, 'SMTP_PASSWORD': password, 'SMTP_FROM': 'Fokus Law <%s>' % sender}
values = {name: value if re.fullmatch(r'[A-Za-z0-9.-]+', value) else quoted(value) for name, value in expected.items()}
if None in values.values():
    stop('Nada foi alterado. A senha da conta tem uma combinação de símbolos que não dá para gravar com segurança; troque-a no Cloud por outra.')
if complete and law_reads(expected):
    print('\nRESULTADO: o e-mail do Law já está ligado com a conta do Fokus Cloud. Nada foi alterado.')
    sys.exit(0)
if MODE == 'conferir':
    print('\nRESULTADO: ' + ('ligado, mas com dados diferentes dos do Fokus Cloud. Rode "ligar" para igualar.' if complete else 'pronto para ligar.'))
    sys.exit(0)

print('\nO Law vai enviar por esta conta os avisos a quem\ncadastrou o e-mail e as relações aprovadas aos\ndestinatários das listas, como o Cejusc.', flush=True)
if not authorized and not BY_PHONE:
    # A declaração é de quem responde: o comando nunca a grava sem a palavra inteira.
    print('\nIsso exige que o tribunal autorize a transmissão\ndesses dados por e-mail. Ao responder, você declara\nque essa autorização existe.', flush=True)
answer = 'sim' if authorized else 'autorizado'
if not BY_PHONE and ask('Digite %s para ligar: ' % answer).lower() != answer:
    print('\nRESULTADO: cancelado. Nada foi alterado.')
    sys.exit(0)
change(values, expected, 'e-mail do Law ligado. Nenhuma mensagem foi enviada por este comando.')
PY
