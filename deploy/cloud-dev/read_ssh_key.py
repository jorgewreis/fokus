#!/usr/bin/env python3
"""Lê a chave SSH do secret CLOUD_DEV_SSH_KEY_B64 mesmo colada com sobras do terminal.

Aceita base64 em uma ou várias linhas, com espaços, caracteres invisíveis, comando ou prompt em volta, e também a
chave OpenSSH sem base64 e a forma curta (os 32 bytes da chave ed25519, 44 caracteres), a mais fácil de copiar. Em erro, descreve só o formato do que chegou (tamanho, começo e fim), nunca o conteúdo.
"""
import base64
import os
import re
import struct
import subprocess
import sys
from pathlib import Path

BEGIN = '-----BEGIN OPENSSH PRIVATE KEY-----'
END = '-----END OPENSSH PRIVATE KEY-----'
MARKER = 'LS0tLS1CRUdJTi'  # base64 de "-----BEGIN"
# Começo igual em toda chave ed25519 sem senha gerada pelo ssh-keygen: não é segredo. Vai até antes da parte pública.
FIXED_BODY = base64.b64encode(
    b'openssh-key-v1\0' + b'\0\0\0\x04none' * 2 + b'\0' * 4 + b'\0\0\0\x01' + b'\0\0\0\x33' + b'\0\0\0\x0bssh-ed25519' + b'\0\0\0\x20'
).decode()[:80]
FIXED_START = base64.b64encode(f'{BEGIN}\n{FIXED_BODY[:70]}\n{FIXED_BODY[70:]}'.encode()).decode().rstrip('=')[:-2]


class KeyFormatError(ValueError):
    pass


def rebuild(text: str) -> str:
    """Refaz a chave a partir do texto entre os marcadores, sem depender das quebras de linha."""
    start, end = text.find(BEGIN), text.find(END)
    if start < 0 or end < start:
        raise KeyFormatError('faltam o começo ou o fim da chave')
    body = re.sub(r'[^A-Za-z0-9+/=]', '', text[start + len(BEGIN):end])
    return '\n'.join([BEGIN, *re.findall('.{1,70}', body), END, ''])


def from_seed(seed: bytes) -> str:
    """Monta a chave OpenSSH a partir dos 32 bytes da chave privada ed25519."""
    der = bytes.fromhex('302e020100300506032b657004220420') + seed
    public = subprocess.run(['openssl', 'pkey', '-inform', 'DER', '-pubout', '-outform', 'DER'],
                            input=der, capture_output=True, check=True).stdout[-32:]

    def field(data: bytes) -> bytes:
        return struct.pack('>I', len(data)) + data

    kind = field(b'ssh-ed25519') + field(public)
    check = os.urandom(4)
    private = check + check + kind + field(seed + public) + field(b'cloud-dev-github-actions')
    private += bytes(range(1, 8 - len(private) % 8 + 1)) if len(private) % 8 else b''
    blob = b'openssh-key-v1\0' + field(b'none') * 2 + field(b'') + struct.pack('>I', 1) + field(kind) + field(private)
    return rebuild(f'{BEGIN}{base64.b64encode(blob).decode()}{END}')


def restore_start(clean: str) -> str:
    """Completa o começo fixo quando a cópia perdeu os primeiros caracteres. O ssh-keygen confere a chave depois."""
    for lost in range(1, len(FIXED_START) - 23):
        at = clean.find(FIXED_START[lost:lost + 24])
        if at >= 0:
            return FIXED_START[:lost] + clean[at:]
    return ''


def parse(value: str) -> str:
    if BEGIN in value:
        return rebuild(value)
    # Limpa antes de procurar o começo: a sobra pode estar dentro dele.
    clean = re.sub(r'[^A-Za-z0-9+/]', '', value)
    if len(clean) == 43:
        return from_seed(base64.b64decode(clean + '='))
    start = clean.find(MARKER)
    clean = clean[start:] if start >= 0 else restore_start(clean)
    if not clean:
        raise KeyFormatError('não começa como a chave gerada no servidor; parece outro valor')
    decoded = base64.b64decode(clean[:len(clean) // 4 * 4])
    tail = clean[len(clean) // 4 * 4:]
    if len(tail) > 1:
        decoded += base64.b64decode(tail + '=' * (4 - len(tail)))
    return rebuild(decoded.decode('latin-1'))


def parse_host_key(value: str, host: str) -> str:
    """Linha do known_hosts a partir da chave pública ed25519 do servidor (68 caracteres), com ou sem o resto da linha."""
    pattern = r'AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43}(?![A-Za-z0-9+/=])'
    found = re.search(pattern, value) or re.search(pattern, re.sub(r'\s', '', value))
    if not found:
        raise KeyFormatError('não traz a chave pública inteira do servidor (68 caracteres, começando por AAAAC3NzaC1lZDI1NTE5AAAAI)')
    return f'{host} ssh-ed25519 {found.group(0)}\n'


def describe(value: str) -> str:
    clean = re.sub(r'[^A-Za-z0-9+/=]', '', value)
    return (f'chegaram {len(clean)} caracteres úteis (o esperado é 44) em {len(value.splitlines())} linha(s); '
            f'começo esperado: {"sim" if MARKER in clean or BEGIN in value else "não"}')


def write_known_hosts(target: Path) -> int:
    try:
        line = parse_host_key(os.environ.get('DEPLOY_KNOWN_HOSTS', ''), os.environ['DEPLOY_SSH_HOST_PUBLIC'].strip())
    except KeyFormatError as error:
        print(f'::error::CLOUD_DEV_SSH_KNOWN_HOSTS {error}.', file=sys.stderr)
        return 1
    target.write_text(line, encoding='ascii')
    print('CLOUD_DEV_SSH_KNOWN_HOSTS: formato correto.')
    return 0


def main() -> int:
    if sys.argv[1] == '--known-hosts':
        return write_known_hosts(Path(sys.argv[2]))
    value = os.environ.get('DEPLOY_SSH_KEY_B64', '')
    try:
        key = parse(value)
    except KeyFormatError as error:
        print(f'::error::CLOUD_DEV_SSH_KEY_B64: {error}; {describe(value)}.', file=sys.stderr)
        return 1
    target = Path(sys.argv[1])
    descriptor = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, 'w', encoding='ascii') as handle:
        handle.write(key)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
