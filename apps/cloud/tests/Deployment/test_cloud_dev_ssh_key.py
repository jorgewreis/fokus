import base64
import importlib.util
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[4] / 'deploy/cloud-dev/read_ssh_key.py'
spec = importlib.util.spec_from_file_location('read_ssh_key', SCRIPT)
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)


class CloudDevSshKeyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'key'
            subprocess.run(['ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-C', 'cloud-dev-github-actions', '-f', path],
                           check=True)
            cls.key = path.read_text()
        cls.b64 = base64.b64encode(cls.key.encode()).decode()

    def test_accepts_terminal_leftovers(self):
        lines = [self.b64[i:i + 60] for i in range(0, len(self.b64), 60)]
        wrapped = '\n'.join(lines)
        cases = {
            'linha única': self.b64,
            'linhas curtas': wrapped,
            'espaços e CRLF': '   \r\n'.join(lines),
            'invisíveis': '\u200b\u00a0\n'.join(lines) + '\ufeff',
            'comando e prompt': f'root@srv:~# base64 -w 60 /root/ssh.key\n{wrapped}\nroot@srv1053508:~# ',
            'nome do secret': f'Valor (copie a linha inteira):\n{self.b64}\n\nCadastrou? Enter para o próximo.',
            'espaço no começo': f'{self.b64[:8]} {self.b64[8:]}',
            'aspas': f'"{self.b64}"',
            'chave sem base64': self.key,
            'chave em uma linha': self.key.replace('\n', ' '),
        }
        for name, value in cases.items():
            with self.subTest(name):
                self.assertEqual(reader.parse(value), self.key)

    def test_restores_the_fixed_start_when_the_copy_lost_it(self):
        self.assertTrue(self.b64.startswith(reader.FIXED_START))
        for lost in (1, 8, 14, 15, 16, 30, 60):
            with self.subTest(lost):
                self.assertEqual(reader.parse('\n'.join(re.findall('.{1,200}', self.b64[lost:]))), self.key)

    def test_rejects_incomplete_or_wrong_value_without_leaking_it(self):
        for value in ('', self.b64[:300], self.b64[200:], 'ssh-ed25519 AAAAC3Nza outro valor'):
            with self.subTest(len(value)):
                with self.assertRaises(reader.KeyFormatError) as caught:
                    reader.parse(value)
                message = f'{caught.exception} {reader.describe(value)}'
                self.assertFalse(any(value[i:i + 12] in message for i in range(0, max(len(value) - 12, 0))))


if __name__ == '__main__':
    unittest.main()
