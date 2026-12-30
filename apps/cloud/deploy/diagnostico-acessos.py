"""Quem estava no servidor perto de cada reinício. Só leitura.

O registro do GitHub é público: nome de conta, endereço, comando e mensagem original nunca são
impressos, só categorias, horários e contagens. Lê o registro de sessões (wtmp) e, se a conta da
publicação tiver acesso, o registro do sistema; quando não tem, diz isso em vez de supor.
Uso pelo GitHub: "Read-only production server diagnostics", escopo acessos.
"""
from collections import namedtuple
from datetime import datetime, timedelta, timezone
import ipaddress
import json
import os
import pwd
import re
import struct
import subprocess
import sys

ZONE = timezone(timedelta(hours=-3))  # Bahia, sem horário de verão
WTMP = ('/var/log/wtmp.1', '/var/log/wtmp')
RECORD = struct.Struct('<hxxi32s4s32s256shhiii16s20x')
RUN_LEVEL, BOOT, LOGIN, LOGOUT = 1, 2, 7, 8
PRIVATE = [ipaddress.ip_network(net) for net in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', 'fc00::/7', 'fe80::/10')]
BEFORE = 2 * 3600
RECENT_DAYS = 3
Session = namedtuple('Session', 'start end user line origin')
Entry = namedtuple('Entry', 'when source message')
UNITS = ('sshd', 'sshd-session', 'sudo', 'su', 'systemd-logind', 'systemd', 'qemu-ga', 'unattended-upgrade')


def clock(when, pattern='%d/%m %H:%M:%S'):
    return datetime.fromtimestamp(when, ZONE).strftime(pattern)


def text(raw):
    return raw.split(b'\0', 1)[0].decode('utf-8', 'replace')


def origin(host, packed=b''):
    """Endereço de origem, ou None quando a sessão não veio da rede."""
    try:
        return ipaddress.ip_address(host)
    except ValueError:
        pass
    if packed[4:].strip(b'\0'):
        return ipaddress.ip_address(packed)
    return ipaddress.ip_address(packed[:4]) if packed[:4].strip(b'\0') else None


def read_wtmp(paths):
    """Devolve (inícios, desligamentos, sessões, arquivos lidos)."""
    records, read = [], 0
    for path in paths:
        try:
            with open(path, 'rb') as handle:
                data = handle.read()
        except OSError:
            continue
        read += 1
        records += [RECORD.unpack_from(data, at) for at in range(0, len(data) - RECORD.size + 1, RECORD.size)]
    boots, downs, sessions, active = [], [], [], {}

    def close(line, when):
        if line in active:
            start, user, source = active.pop(line)
            sessions.append(Session(start, when, user, line, source))

    for kind, _pid, line, _id, user, host, _term, _exit, _session, when, _micro, packed in records:
        line, user = text(line), text(user)
        if kind == BOOT or (kind == RUN_LEVEL and user == 'shutdown'):
            for name in list(active):
                close(name, when)
            (boots if kind == BOOT else downs).append(when)
        elif kind == LOGIN and user:
            close(line, when)
            active[line] = (when, user, origin(text(host), packed))
        elif kind == LOGOUT:
            close(line, when)
    sessions += [Session(start, None, user, line, source) for line, (start, user, source) in active.items()]
    return boots, downs, sorted(sessions, key=lambda item: item.start), read


def journal(*args):
    try:
        out = subprocess.run(['journalctl', '--no-pager', '-q', '-o', 'json', *args], capture_output=True, timeout=60).stdout
    except (OSError, subprocess.TimeoutExpired):
        return []
    entries = []
    for row in out.splitlines():
        try:
            item = json.loads(row)
            message = item.get('MESSAGE')
            if isinstance(message, str):
                entries.append(Entry(int(item['__REALTIME_TIMESTAMP']) / 1e6, item.get('SYSLOG_IDENTIFIER', ''), message))
        except (ValueError, KeyError, TypeError):
            continue
    return entries


class Labels:
    """Troca contas e endereços por rótulos estáveis dentro da mesma consulta."""

    def __init__(self, own, sessions):
        self.own, self.accounts, self.addresses, self.days = own, {}, {}, {}
        for item in sessions:
            self.seen(item.origin, item.start)

    def seen(self, address, when):
        if address is not None:
            self.days.setdefault(address, set()).add(clock(when, '%Y-%m-%d'))

    def account(self, user):
        if user == 'root':
            return 'administrador do servidor'
        if user == self.own:
            return 'conta da publicação'
        if user.startswith('clp'):
            return 'conta do CloudPanel'
        return 'outra conta ' + self.accounts.setdefault(user, chr(ord('A') + len(self.accounts) % 26))

    def source(self, address, when):
        if address is None:
            return 'sem endereço de rede'
        if address.is_loopback:
            return 'do próprio servidor'
        if any(address in net for net in PRIVATE):
            return 'pela rede privada'
        name = f'origem {self.addresses.setdefault(address, len(self.addresses) + 1)} da internet'
        others = self.days.get(address, set()) - {clock(when, '%Y-%m-%d')}
        return f'{name}, vista em mais {len(others)} dia(s)' if others else f'{name}, sem outro dia nos registros'


def medium(line):
    return 'terminal remoto' if line.startswith('pts/') else 'console do servidor'


def describe(item, labels):
    end = 'ainda aberta' if item.end is None else 'até ' + clock(item.end)
    return f'{clock(item.start)} {end}: {medium(item.line)}, {labels.account(item.user)}, {labels.source(item.origin, item.start)}'


# O programa executado precisa ser o do reinício; citar a palavra num argumento, consultar ou
# cancelar não basta para atribuí-lo a alguém.
REBOOT = re.compile(r'(?!.*\s(?:-c|-k|-w|--show|--help|--wtmp-only|--dry-run)(?:\s|$))(?:\S*/)?(?:(?:reboot|poweroff|halt)(?=\s|$)|shutdown(?=\s|$)'
                    r'|systemctl(?:\s+-\S+)*\s+(?:reboot|poweroff|halt|kexec)(?=\s|$)|(?:tel)?init\s+[06](?=\s|$))')
ACCEPTED = re.compile(r'^Accepted \S+ for (\S+) from (\S+) port \d+')


def request(entry, labels):
    """Categoria de um pedido de reinício, ou None."""
    message = entry.message
    if entry.source == 'sudo':
        found = re.match(r'\s*(\S+) : .*?COMMAND=(.*)', message)
        return f'comando de reinício com sudo, por {labels.account(found[1])}' if found and REBOOT.match(found[2]) else None
    if entry.source == 'qemu-ga':
        return 'pedido do painel da hospedagem' if 'guest-shutdown' in message else None
    if entry.source == 'systemd-logind':
        if 'Power key' in message:
            return 'botão de energia, acionado pela hospedagem'
        return 'pedido aceito pelo sistema' if re.search(r'system will (reboot|power off)|System is (rebooting|powering)', message, re.I) else None
    if entry.source == 'unattended-upgrade':
        return 'reinício por atualização automática' if re.search(r'reboot', message, re.I) else None
    if entry.source == 'systemd':
        return 'sequência de reinício iniciada' if re.search(r'Reached target \S*(reboot|poweroff)', message, re.I) else None
    return None


def report(paths, own, now, write=print):
    write('=== Acessos perto dos reinícios (só leitura) ===')
    boots, downs, sessions, read = read_wtmp(paths)
    if not read:
        write('Registro de sessões sem acesso para esta conta: nada se pode concluir.')
        write('=== FIM ===')
        return
    labels = Labels(own, sessions)
    visible = bool(journal('_PID=1', '-n', '1'))
    write(f'Registro do sistema: {"lido" if visible else "sem acesso para esta conta; faltam as conexões sem terminal e a origem do pedido de reinício"}')
    starts = [item.start for item in sessions] + boots
    write(f'Registro de sessões: desde {clock(min(starts))}' if starts else 'Registro de sessões: vazio')
    for boot in boots[-3:]:
        previous = max([when for when in boots if when < boot], default=0)
        down = max([when for when in downs if previous < when <= boot], default=None)
        write(f'\n--- Início em {clock(boot)} ---')
        write(f'Desligamento normal às {clock(down)}' if down else 'Sem registro de desligamento: queda, corte de energia ou reinício forçado')
        until = down or boot
        since = max(previous, until - BEFORE)
        near = [item for item in sessions if item.start <= until and (item.end is None or item.end >= since)]
        write(f'Terminais abertos nas duas horas anteriores: {len(near)}')
        for item in near[-12:]:
            write('  ' + describe(item, labels) + ('; aberto na hora do reinício' if item.end is None or item.end >= until - 5 else ''))
        if not visible:
            continue
        entries = journal('--since', f'@{int(since)}', '--until', f'@{int(boot)}', *[part for unit in UNITS for part in ('-t', unit)])
        groups = {}
        for entry in entries:
            found = ACCEPTED.match(entry.message) if entry.source.startswith('sshd') else None
            if found:
                address = origin(found[2])
                labels.seen(address, entry.when)
                groups.setdefault((found[1], address), []).append(entry.when)
        write(f'Conexões aceitas nesse período, com ou sem terminal: {sum(map(len, groups.values()))}')
        for (user, address), times in sorted(groups.items(), key=lambda pair: max(pair[1]))[-12:]:
            write(f'  {len(times)} de {clock(min(times))} a {clock(max(times))}: {labels.account(user)}, {labels.source(address, times[0])}')
        requests = [(entry.when, kind) for entry in entries if (kind := request(entry, labels))]
        write('Quem pediu o reinício:' if requests else 'Quem pediu o reinício: nada no registro do sistema')
        for when, kind in requests[-8:]:
            write(f'  {clock(when)}: {kind}')
    recent = [item for item in sessions if item.start >= now - RECENT_DAYS * 86400]
    write(f'\n--- Terminais abertos nos últimos {RECENT_DAYS} dias: {len(recent)} ---')
    for item in recent[-20:]:
        write('  ' + describe(item, labels))
    write('=== FIM ===')


if __name__ == '__main__':
    os.environ['LC_ALL'] = 'C'
    try:
        report(WTMP, pwd.getpwuid(os.getuid()).pw_name, datetime.now(timezone.utc).timestamp())
    except Exception as error:  # a mensagem do erro pode citar conta ou endereço
        sys.exit(f'Consulta interrompida: {type(error).__name__}')
