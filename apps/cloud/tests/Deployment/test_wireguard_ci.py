"""Offline WireGuard CI helper tests. No network, sudo or real keys are used."""

from __future__ import annotations

import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('wireguard_ci', ROOT / 'deploy/wireguard_ci.py')
wg = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(wg)


class WireGuardCi(unittest.TestCase):
    def test_config_name_fits_wg_quick_interface_limit(self):
        self.assertRegex(wg.CONFIG_NAME, r'^[a-zA-Z0-9_=+.-]{1,15}$')
        self.assertLessEqual(len(wg.CONFIG_NAME), 15)

    def test_normalize_private_key_accepts_labeled_base64(self):
        key = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
        self.assertEqual(wg.normalize_private_key(f'PrivateKey={key}'), key)
        self.assertEqual(wg.normalize_private_key(f'"{key}"'), key)

    def test_normalize_private_key_rejects_garbage(self):
        with self.assertRaises(wg.WireGuardError):
            wg.normalize_private_key('not-a-key')

    def test_remap_known_hosts_copies_public_identity_to_tunnel(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'known_hosts'
            path.write_text('72.60.250.46 ssh-ed25519 AAAATEST comment\n', encoding='utf-8')
            wg.remap_known_hosts(path, '72.60.250.46', '10.222.231.1')
            text = path.read_text(encoding='utf-8')
            self.assertIn('72.60.250.46 ssh-ed25519 AAAATEST comment', text)
            self.assertIn('10.222.231.1 ssh-ed25519 AAAATEST comment', text)

    def test_bring_up_requires_private_key(self):
        with mock.patch.dict('os.environ', {}, clear=True):
            with self.assertRaisesRegex(wg.WireGuardError, 'WG_CLIENT_PRIVATE_KEY'):
                wg.bring_up()

    def test_bring_up_writes_github_env_and_uses_focus_peer(self):
        key = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            github_env = root / 'github.env'
            github_env.write_text('', encoding='utf-8')
            tmp_conf = root / 'tmp'
            tmp_conf.mkdir()
            env = {
                'WG_CLIENT_PRIVATE_KEY': key,
                'DEPLOY_HOST': '72.60.250.46',
                'GITHUB_ENV': str(github_env),
                'RUNNER_TEMP': str(tmp_conf),
            }
            commands: list[list[str]] = []

            def fake_which(name):
                return f'/usr/bin/{name}'

            def fake_run(command, check=True, text=True, capture_output=True):
                commands.append(command)
                return mock.Mock(returncode=0, stdout='', stderr='')

            def fake_pubkey(*args, **kwargs):
                return mock.Mock(returncode=0, stdout='PUBLIC=\n', stderr='')

            with mock.patch.dict('os.environ', env, clear=True), \
                    mock.patch.object(wg.shutil, 'which', side_effect=fake_which), \
                    mock.patch.object(wg, 'run', side_effect=fake_run), \
                    mock.patch.object(wg.subprocess, 'run', side_effect=fake_pubkey):
                mapping = wg.bring_up()

            self.assertEqual(mapping['DEPLOY_HOST'], '10.222.231.1')
            self.assertEqual(mapping['DEPLOY_HOST_PUBLIC'], '72.60.250.46')
            env_text = github_env.read_text(encoding='utf-8')
            self.assertIn('DEPLOY_HOST=10.222.231.1\n', env_text)
            self.assertIn('DEPLOY_HOST_PUBLIC=72.60.250.46\n', env_text)
            self.assertTrue(any(cmd[:3] == ['sudo', '-n', 'wg-quick'] and 'up' in cmd for cmd in commands))
            installed = [cmd for cmd in commands if cmd[:4] == ['sudo', '-n', 'install', '-m']]
            self.assertTrue(any(f'{wg.CONFIG_NAME}.conf' in ' '.join(cmd) for cmd in installed))

    def test_tear_down_always_uses_sudo_without_unprivileged_exists(self):
        commands: list[list[str]] = []

        def fake_run(command, check=True, text=True, capture_output=True):
            commands.append(command)
            return mock.Mock(returncode=0, stdout='', stderr='')

        with mock.patch.object(wg, 'run', side_effect=fake_run), \
                mock.patch.object(Path, 'exists', side_effect=PermissionError('blocked')):
            wg.tear_down()

        config = f'/etc/wireguard/{wg.CONFIG_NAME}.conf'
        self.assertEqual(commands, [
            ['sudo', '-n', 'wg-quick', 'down', config],
            ['sudo', '-n', 'rm', '-f', config],
        ])


if __name__ == '__main__':
    unittest.main()
