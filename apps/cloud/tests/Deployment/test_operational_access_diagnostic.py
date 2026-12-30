"""Consulta de acessos: conclui pelos registros e nunca imprime conta, endereço ou comando."""
import importlib.util
import ipaddress
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

SOURCE = Path(__file__).resolve().parents[2] / 'deploy' / 'diagnostico-acessos.py'
spec = importlib.util.spec_from_file_location('diagnostico_acessos', SOURCE)
acessos = importlib.util.module_from_spec(spec)
spec.loader.exec_module(acessos)

DAY = 86400
T = 1798585629  # 29/12/2026, 20:07:09, na Bahia


def record(kind, when, line='', user='', host=''):
    try:
        packed = ipaddress.ip_address(host).packed.ljust(16, b'\0')
    except ValueError:
        packed = bytes(16)
    return struct.pack('<hxxi32s4s32s256shhiii16s20x', kind, 1, line.encode(), b'', user.encode(), host.encode(), 0, 0, 0, when, 0, packed)


class AccessDiagnosticTest(unittest.TestCase):
    def run_report(self, records, entries=None):
        def journal(*args):
            if entries is None:
                return []
            if args[0] == '_PID=1':
                return [acessos.Entry(T, 'systemd', 'x')]
            since, until = int(args[1][1:]), int(args[3][1:])
            return [item for item in entries if since <= item.when <= until]

        with tempfile.NamedTemporaryFile() as handle:
            handle.write(b''.join(records))
            handle.flush()
            lines = []
            with mock.patch.object(acessos, 'journal', journal):
                acessos.report((handle.name,), 'conta-site', T + 3600, lines.append)
        return '\n'.join(lines)

    def test_requested_reboot_names_who_was_connected_without_identifying(self):
        out = self.run_report([
            record(2, T - 9 * DAY, '~', 'reboot'),
            record(7, T - 5 * DAY, 'pts/0', 'root', '203.0.113.7'),
            record(8, T - 5 * DAY + 60, 'pts/0'),
            record(7, T - 600, 'pts/0', 'root', '203.0.113.7'),
            record(1, T, '~', 'shutdown'),
            record(2, T + 32, '~', 'reboot'),
        ], [
            acessos.Entry(T - 600, 'sshd', 'Accepted publickey for root from 203.0.113.7 port 5000 ssh2'),
            acessos.Entry(T - 300, 'sshd-session', 'Accepted publickey for conta-site from 198.51.100.4 port 5000 ssh2'),
            acessos.Entry(T - 2, 'sudo', '  maria : TTY=pts/0 ; PWD=/segredo ; USER=root ; COMMAND=/usr/sbin/reboot'),
            acessos.Entry(T - 1, 'systemd-logind', 'The system will reboot now!'),
        ])
        self.assertIn('Desligamento normal às 29/12 20:07:09', out)
        self.assertIn('terminal remoto, administrador do servidor, origem 1 da internet, vista em mais 1 dia(s); aberto na hora do reinício', out)
        self.assertIn('conta da publicação, origem 2 da internet, sem outro dia nos registros', out)
        self.assertIn('comando de reinício com sudo, por outra conta A', out)
        self.assertIn('pedido aceito pelo sistema', out)
        for private in ('203.0.113', '198.51.100', 'maria', 'conta-site', '/segredo', '/usr/sbin', 'root'):
            self.assertNotIn(private, out)

    def test_abrupt_stop_and_hosting_panel(self):
        out = self.run_report([record(2, T, '~', 'reboot')], [acessos.Entry(T - 5, 'qemu-ga', 'info: guest-shutdown called, mode: reboot')])
        self.assertIn('Sem registro de desligamento', out)
        self.assertIn('Terminais abertos nas duas horas anteriores: 0', out)
        self.assertIn('pedido do painel da hospedagem', out)

    def test_sessions_of_a_previous_start_are_not_attributed_to_the_next(self):
        out = self.run_report([
            record(2, T - 7200, '~', 'reboot'),
            record(7, T - 7100, 'tty1', 'root'),
            record(1, T - 3600, '~', 'shutdown'),
            record(2, T - 3500, '~', 'reboot'),
            record(1, T, '~', 'shutdown'),
            record(2, T + 30, '~', 'reboot'),
        ])
        first, second = out.split('--- Início em ')[2:4]
        self.assertIn('console do servidor, administrador do servidor, sem endereço de rede', first)
        self.assertIn('anteriores: 0', second)

    def test_common_commands_are_not_a_reboot_request(self):
        labels = acessos.Labels('conta-site', [])
        for command in ('/usr/bin/systemctl reload nginx', '/usr/bin/apt update', '/usr/sbin/nginx -t', '/usr/bin/grep reboot /var/log/syslog',
                        '/usr/bin/cat /var/run/reboot-required', '/usr/sbin/shutdown -c', '/usr/sbin/shutdown --show',
                        '/usr/sbin/shutdown -k now', '/usr/sbin/reboot --help', '/usr/sbin/reboot -w', '/usr/bin/systemctl status reboot.target'):
            self.assertIsNone(acessos.request(acessos.Entry(T, 'sudo', f'  a : USER=root ; COMMAND={command}'), labels))

    def test_every_way_to_restart_is_a_request(self):
        labels = acessos.Labels('conta-site', [])
        for command in ('/usr/sbin/reboot', '/sbin/shutdown -r now', '/usr/bin/systemctl reboot', '/usr/bin/systemctl --force reboot', '/sbin/init 6'):
            self.assertIsNotNone(acessos.request(acessos.Entry(T, 'sudo', f'  a : USER=root ; COMMAND={command}'), labels), command)

    def test_says_when_records_are_not_readable(self):
        self.assertIn('Registro do sistema: sem acesso', self.run_report([record(2, T, '~', 'reboot')]))
        lines = []
        acessos.report(('/nao/existe',), 'conta-site', T, lines.append)
        self.assertIn('nada se pode concluir', '\n'.join(lines))

    def test_reads_the_journal_format_and_ignores_broken_rows(self):
        with tempfile.TemporaryDirectory() as folder:
            fake = Path(folder) / 'journalctl'
            rows = [json.dumps({'__REALTIME_TIMESTAMP': str(T * 10**6), 'SYSLOG_IDENTIFIER': 'sudo', 'MESSAGE': 'oi'}), 'quebrada',
                    json.dumps({'__REALTIME_TIMESTAMP': '1', 'MESSAGE': [1, 2]})]
            fake.write_text('#!/bin/sh\ncat <<"X"\n' + '\n'.join(rows) + '\nX\n')
            fake.chmod(0o755)
            with mock.patch.dict(os.environ, {'PATH': folder + os.pathsep + os.environ['PATH']}):
                self.assertEqual(acessos.journal('-n', '1'), [acessos.Entry(float(T), 'sudo', 'oi')])

    def test_runs_from_standard_input_like_the_workflow(self):
        done = subprocess.run([sys.executable, '-I', '-'], input=SOURCE.read_bytes(), capture_output=True, timeout=120)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn('=== FIM ===', done.stdout.decode())


if __name__ == '__main__':
    unittest.main()
