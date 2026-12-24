#!/usr/bin/env bash
# Diz por que a verificação de identidade do Fokus Cloud em produção (/_deployment/release) responde 503.
# Só lê: não altera arquivo, serviço, banco nem configuração. Não mostra .env, senhas ou chaves.
# Uso no servidor: bash diagnostico-versao.sh. Pelo GitHub: "Read-only production server diagnostics", escopo versao.
set -euo pipefail
command -v python3 >/dev/null || { echo "Falta o python3 neste servidor."; exit 1; }
exec python3 - "${1:-/home}" "${2:-/etc/php}" <<'PY'
import glob, hashlib, json, os, re, sys, time

HOME, PHP = sys.argv[1], sys.argv[2]
FOLDERS = ('app', 'bootstrap', 'config', 'routes', 'vendor', 'public')
print('=== Fokus Cloud: diagnóstico da versão em produção (só leitura) ===')

roots = set()
for depth in range(1, 7):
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

print('\nRESULTADO: ' + ('; '.join(causes) if causes else 'arquivos íntegros e conferência rápida; a causa provável é o OPcache acima'))
PY
