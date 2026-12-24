#!/usr/bin/env bash
# Diz por que a verificação de identidade do Fokus Cloud em produção (/_deployment/release) responde 503.
# Só lê: não altera arquivo, serviço, banco nem configuração. Não mostra .env, senhas ou chaves.
# Uso no servidor: bash diagnostico-versao.sh. Pelo GitHub: "Read-only production server diagnostics", escopo versao.
set -euo pipefail
command -v python3 >/dev/null || { echo "Falta o python3 neste servidor."; exit 1; }
exec python3 - "${1:-/home}" "${2:-/etc/php}" <<'PY'
import glob, hashlib, json, os, pwd, re, shutil, subprocess, sys, time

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
    identity = open(root + '/.release/identity.php', encoding='utf-8').read()
    if hashlib.sha256(raw).hexdigest() not in identity or sealed.get('release') != release or sealed.get('root') != root:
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
    print('Tempo da conferência: %.1f s (limite de 2 s) para %d arquivos' % (seconds, len(sealed['files'])))
    if seconds > 1.5:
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
        same = owner and roots and all(pwd.getpwuid(os.stat(r + '/.release/verify.lock').st_uid).pw_name == owner.group(1) for r in roots)
        print('      mesmo usuário dono da versão: ' + ('sim' if same else 'não'))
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
        info = os.stat(root + name)
        print('   %-26s %o, alterado em %s' % (name or '(pasta da versão)', info.st_mode & 0o777, when(info.st_ctime)))
    current = os.path.join(os.path.dirname(os.path.dirname(root)), 'current')
    if os.path.islink(current):
        print('   atalho current trocado em ' + when(os.lstat(current).st_mtime))

print('\nRESULTADO: ' + ('; '.join(causes) if causes else 'arquivos íntegros e conferência rápida; a causa provável é o OPcache acima'))
PY
