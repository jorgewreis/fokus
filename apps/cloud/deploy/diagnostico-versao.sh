#!/usr/bin/env bash
# Diz por que a verificação de identidade do Fokus Cloud em produção (/_deployment/release) responde 503.
# Só lê: não altera arquivo, serviço, banco nem configuração. Não mostra .env, senhas ou chaves.
# Uso no servidor: bash diagnostico-versao.sh. Pelo GitHub: "Read-only production server diagnostics", escopo versao.
set -euo pipefail
command -v python3 >/dev/null || { echo "Falta o python3 neste servidor."; exit 1; }
exec python3 - "${1:-/home}" "${2:-/etc/php}" <<'PY'
import glob, hashlib, json, os, pwd, re, shutil, socket, ssl, struct, subprocess, sys, time

HOME, PHP = sys.argv[1], sys.argv[2]
FOLDERS = ('app', 'bootstrap', 'config', 'routes', 'vendor', 'public')
print('=== Fokus Cloud: diagnóstico da versão em produção (só leitura) ===')

roots = set()
for depth in range(0, 7):
    for link in glob.glob(HOME + '/*' * depth + '/current'):
        real = os.path.realpath(link)
        if os.path.islink(link) and os.path.isfile(real + '/.release/manifest.json'):
            roots.add(real)
if not roots:
    print('RESULTADO: não encontrei a pasta "current" com versão selada em ' + HOME + '.')
    sys.exit(1)

causes = []
for root in sorted(roots):
    release = os.path.basename(root)
    print('\nPasta:  ' + root)
    print('Versão: ' + release[:9])
    raw = open(root + '/.release/manifest.json', 'rb').read()
    sealed = json.loads(raw)
    try:
        identity = open(root + '/.release/identity.php', encoding='utf-8').read()
    except OSError:
        identity = ''
        causes.append(release[:9] + ': falta o arquivo de identidade ou não dá para ler')
    if (identity and hashlib.sha256(raw).hexdigest() not in identity) or sealed.get('release') != release or sealed.get('root') != root:
        causes.append(release[:9] + ': o selo não corresponde a esta pasta')
    start = time.monotonic()
    changed = [p for p, h in sealed['files'].items() if os.path.isfile(root + '/' + p)
               and hashlib.sha256(open(root + '/' + p, 'rb').read()).hexdigest() != h]
    missing = [p for p in sealed['files'] if not os.path.isfile(root + '/' + p)]
    extra, links = [], []
    for folder in FOLDERS:
        for base, folders, files in os.walk(root + '/' + folder):
            for name in folders + files:
                full = base + '/' + name
                path = full[len(root) + 1:]
                if os.path.islink(full):
                    if path != 'public/storage':
                        links.append(path)
                elif name in files and path not in sealed['files'] and (folder != 'public' or name.endswith('.php')):
                    extra.append(path)
    seconds = time.monotonic() - start
    for label, paths in (('alterado', changed), ('faltando', missing), ('a mais', extra), ('atalho', links)):
        print('Arquivos %-9s %d' % (label + ':', len(paths)))
        for path in sorted(paths)[:8]:
            print('   ' + path)
        if paths:
            causes.append('%s: %d arquivo(s) %s' % (release[:9], len(paths), label))
    print('Tempo da conferência: %.1f s (limite de 4 s; 2 s até a versão 47034e64f) para %d arquivos' % (seconds, len(sealed['files'])))
    if seconds > 2:
        causes.append('%s: conferência lenta, %.1f s' % (release[:9], seconds))
    if not os.access(root + '/.release/verify.lock', os.R_OK):
        causes.append(release[:9] + ': falta o arquivo de trava ou não dá para ler')

print('\nOPcache do PHP (precisa estar desligado para o site do Cloud):')
found = False
for conf in sorted(glob.glob(PHP + '/8.5/fpm/php.ini') + glob.glob(PHP + '/8.5/fpm/conf.d/*.ini') + glob.glob(PHP + '/8.5/fpm/pool.d/*.conf')):
    for line in open(conf, encoding='utf-8', errors='replace'):
        if re.match(r'\s*(php_(admin_)?(value|flag)\[)?opcache\.(enable|enable_cli|preload)\]?\s*=', line):
            found = True
            print('   ' + conf.replace(PHP, '') + ': ' + line.strip())
if not found:
    print('   nenhuma linha encontrada: vale o padrão do PHP, que é LIGADO')

# O que o PHP em execução leu: configuração mudada depois da última carga não vale até recarregar.
def when(value):
    return time.strftime('%d/%m %H:%M', time.localtime(value))


def unit(name, prop):
    out = subprocess.run(['systemctl', 'show', name, '--property=' + prop, '--value', '--timestamp=unix'],
                         stdin=subprocess.DEVNULL, capture_output=True, text=True).stdout.strip()
    return out.lstrip('@')


def owner_name(path):
    uid = os.stat(path).st_uid
    try:
        return pwd.getpwuid(uid).pw_name
    except KeyError:
        return str(uid)


print('\nPHP em execução:')
pools = {}
for conf in sorted(glob.glob(PHP + '/*/fpm/pool.d/*.conf')):
    try:
        text = open(conf, encoding='utf-8', errors='replace').read()
    except OSError:
        continue
    if os.path.basename(conf) == 'global.conf':
        continue
    listen = re.search(r'^\s*listen\s*=\s*(\S+)', text, re.M)
    pools.setdefault(listen.group(1) if listen else '?', []).append(conf.replace(PHP + '/', ''))
    if 'fokus' in os.path.basename(conf):
        owner = re.search(r'^\s*user\s*=\s*(\S+)', text, re.M)
        version = conf.replace(PHP + '/', '').split('/')[0]
        started = unit('php' + version + '-fpm.service', 'ExecMainStartTimestamp')
        print('   %s: arquivo de %s; PHP iniciado em %s' % (conf.replace(PHP + '/', ''), when(os.path.getmtime(conf)),
              when(int(started)) if started.isdigit() else '?'))
        locks = [r + '/.release/verify.lock' for r in roots]
        if all(os.path.exists(lock) for lock in locks):
            same = owner and all(owner_name(lock) == owner.group(1) for lock in locks)
            print('      mesmo usuário dono da versão: ' + ('sim' if same else 'não'))
        else:
            print('      mesmo usuário dono da versão: sem arquivo de trava para comparar')
for names in pools.values():
    if len(names) > 1:
        print('   DOIS SITES NA MESMA PORTA: ' + ', '.join(names))
        causes.append('dois sites do PHP na mesma porta')
for root in sorted(roots):
    for label, flags in (('sem OPcache', ['-d', 'opcache.enable=0', '-d', 'opcache.enable_cli=0']), ('com a configuração geral', [])):
        code = ('require $argv[1]."/app/Support/Deployment/ReleaseIdentity.php"; $i = require $argv[1]."/.release/identity.php";'
                'try { (new App\\Support\\Deployment\\ReleaseIdentity($i, $argv[1]))->verifiedRelease(); echo "aprovada"; }'
                'catch (Throwable $e) { echo "recusada na linha ".$e->getLine(); }')
        for binary in ('php8.5', 'php'):
            if shutil.which(binary):
                out = subprocess.run([binary, *flags, '-r', code, root], stdin=subprocess.DEVNULL, capture_output=True, text=True)
                print('   conferência no terminal, %s: %s' % (label, (out.stdout or out.stderr).strip()[-120:]))
                break

print('\nServidor web (precisa usar $realpath_root, a pasta real da versão):')
seen = set()
for conf in sorted(glob.glob('/etc/nginx/sites-enabled/*fokuscloud.com.br*')):
    if os.path.basename(conf).startswith(('dev.', 'styles.', 'law.')) or os.path.realpath(conf) in seen:
        continue
    seen.add(os.path.realpath(conf))
    try:
        text = open(conf, encoding='utf-8', errors='replace').read()
    except OSError:
        print('   ' + os.path.basename(conf) + ': sem permissão de leitura para este usuário')
        continue
    print('   %s, alterado em %s' % (os.path.basename(conf), when(os.stat(conf).st_mtime)))
    for line in text.splitlines():
        if re.search(r'SCRIPT_FILENAME|DOCUMENT_ROOT|fastcgi_pass|^\s*root\s|_deployment|open_file_cache', line) and not line.strip().startswith('#'):
            print('      ' + line.strip())
print('\nPermissões do selo:')
for root in sorted(roots):
    for name in ('', '/.release', '/.release/identity.php', '/.release/manifest.json', '/.release/verify.lock'):
        try:
            info = os.stat(root + name)
        except OSError as error:
            print('   %-26s %s' % (name, 'não existe' if isinstance(error, FileNotFoundError) else 'sem permissão de leitura'))
            continue
        print('   %-26s %o, alterado em %s' % (name or '(pasta da versão)', info.st_mode & 0o777, when(info.st_ctime)))
    current = os.path.join(os.path.dirname(os.path.dirname(root)), 'current')
    if os.path.islink(current):
        print('   atalho current trocado em ' + when(os.lstat(current).st_mtime))

# A mesma consulta pública, feita direto ao PHP do site, sem passar pelo servidor web.
def ask_php(address, script, docroot):
    probe = os.urandom(24).hex()
    params = {'GATEWAY_INTERFACE': 'FastCGI/1.0', 'REQUEST_METHOD': 'GET', 'SCRIPT_FILENAME': script, 'SCRIPT_NAME': '/index.php',
              'REQUEST_URI': '/_deployment/release?deploy_probe=' + probe, 'QUERY_STRING': 'deploy_probe=' + probe,
              'DOCUMENT_ROOT': docroot, 'SERVER_PROTOCOL': 'HTTP/1.1', 'HTTP_HOST': 'www.fokuscloud.com.br', 'HTTPS': 'on',
              'SERVER_NAME': 'www.fokuscloud.com.br', 'SERVER_PORT': '443', 'REMOTE_ADDR': '127.0.0.1'}
    size = lambda n: bytes([n]) if n < 128 else struct.pack('>I', n | 0x80000000)
    body = b''.join(size(len(k)) + size(len(v)) + k.encode() + v.encode() for k, v in params.items())
    record = lambda kind, data: struct.pack('>BBHHBB', 1, kind, 1, len(data), 0, 0) + data
    if address.startswith('/'):
        link = socket.socket(socket.AF_UNIX)
    else:
        link = socket.socket()
        address = (address.rsplit(':', 1)[0].strip('[]') or '127.0.0.1', int(address.rsplit(':', 1)[1])) if ':' in address else ('127.0.0.1', int(address))
    link.settimeout(10)
    try:
        link.connect(address)
        link.sendall(record(1, struct.pack('>HB5x', 1, 0)) + record(4, body) + record(4, b'') + record(5, b''))
        raw, answer = b'', b''
        while True:
            chunk = link.recv(65536)
            if not chunk:
                break
            raw += chunk
        while len(raw) >= 8:
            _, kind, _, length, padding, _ = struct.unpack('>BBHHBB', raw[:8])
            if kind == 6:
                answer += raw[8:8 + length]
            raw = raw[8 + length + padding:]
        status = re.search(rb'^Status: (\d+)', answer, re.M)
        return status.group(1).decode() if status else ('200' if b'"ok"' in answer else 'sem resposta')
    except OSError as error:
        return type(error).__name__
    finally:
        link.close()


print('\nConsulta direta ao PHP do site:')
for listen, names in pools.items():
    if '8.5/fpm/pool.d/fokuscloud.com.br.conf' not in names:
        continue
    for root in sorted(roots):
        base = os.path.dirname(os.path.dirname(root))
        real = ask_php(listen, root + '/public/index.php', root + '/public')
        link = ask_php(listen, base + '/current/public/index.php', base + '/current/public')
        print('   pela pasta real da versão: ' + real)
        print('   pelo atalho current:       ' + link)
        if real == '200' and link != '200':
            causes.append('o PHP aprova pela pasta real e recusa pelo atalho: o servidor web deixou de usar $realpath_root')
        elif real != '200':
            causes.append('o PHP do site recusa mesmo pela pasta real')

def ask_web(host, port, address, secure):
    probe = os.urandom(24).hex()
    try:
        raw = socket.create_connection((address, port), 10)
        if secure:
            # Certificado de origem do Cloudflare: a consulta é local e não envia segredo.
            context = ssl.create_default_context()
            context.check_hostname, context.verify_mode = False, ssl.CERT_NONE
            raw = context.wrap_socket(raw, server_hostname=host)
        start = time.monotonic()
        raw.sendall(('GET /_deployment/release?deploy_probe=%s HTTP/1.1\r\nHost: %s\r\nX-Forwarded-Proto: https\r\nConnection: close\r\n\r\n' % (probe, host)).encode())
        answer = b''
        while True:
            chunk = raw.recv(65536)
            if not chunk:
                break
            answer += chunk
        return '%s em %.1f s' % (answer.split(b' ', 2)[1].decode(), time.monotonic() - start)
    except (OSError, IndexError) as error:
        return type(error).__name__


print('\nMesma consulta pelo servidor web local:')
for host in ('www.fokuscloud.com.br', 'fokuscloud.com.br'):
    for port, secure in ((443, True), (80, False), (8080, False)):
        print('   %s, porta %d: %s' % (host, port, ask_web(host, port, '127.0.0.1', secure)))
print('\nPHP do site em outras versões ou portas:')
for conf in sorted(glob.glob(PHP + '/*/fpm/pool.d/*fokuscloud*')):
    print('   ' + conf.replace(PHP + '/', ''))

print('\nRESULTADO: ' + ('; '.join(causes) if causes else 'arquivos íntegros e conferência rápida; a causa provável é o OPcache acima'))
PY
