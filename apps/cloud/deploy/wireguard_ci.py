#!/usr/bin/env python3
"""Bring up a disposable WireGuard peer for GitHub Actions deploys.

Public SSH (TCP 22) on the VPS is restricted by UFW to a small allowlist and the
WireGuard subnet. GitHub-hosted runners are not on that allowlist, so publication
must reach the server through UDP 51820 and then SSH to the tunnel address.

Defaults match the peer layout already used by the Vara production deploy on the
same host (server 10.222.231.1, endpoint :51820). Focus Cloud uses client
10.222.231.4 so it does not collide with the Vara CI peer (.3). Overrides stay in
secrets; nothing here prints private key material.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

# Server-side WireGuard identity (public). Same peer as the Vara production tunnel.
DEFAULT_PEER_PUBLIC_KEY = '83ZQWbfYaFvwvemWMrnmRLO9V5tGfisfapOFFTBtgEs='
DEFAULT_WG_HOST = '10.222.231.1'
DEFAULT_WG_ADDRESS = '10.222.231.4/32'
DEFAULT_WG_PORT = '51820'
# wg-quick requires the interface basename to match [a-zA-Z0-9_=+.-]{1,15}.
CONFIG_NAME = 'fokus-ci-wg'
assert re.fullmatch(r'[a-zA-Z0-9_=+.-]{1,15}', CONFIG_NAME), CONFIG_NAME


class WireGuardError(ValueError):
    pass


def require(condition: bool, message: str) -> None:
    if not condition:
        raise WireGuardError(message)


def normalize_private_key(raw: str) -> str:
    key = raw.strip().replace('\r', '').replace('\n', '').replace(' ', '')
    for prefix in ('PrivateKey=', 'PRIVATE_KEY=', 'WG_CLIENT_PRIVATE_KEY='):
        if key.startswith(prefix):
            key = key[len(prefix):]
    if len(key) >= 2 and key[0] == key[-1] and key[0] in ('"', "'"):
        key = key[1:-1]
    require(bool(re.fullmatch(r'[A-Za-z0-9+/]{43}=', key)),
            'WG_CLIENT_PRIVATE_KEY must be a base64 WireGuard private key')
    return key


def validate_host(value: str, label: str) -> str:
    require(bool(re.fullmatch(r'[A-Za-z0-9.-]{1,253}', value)), f'Invalid {label}')
    require('..' not in value and not value.startswith('-'), f'Invalid {label}')
    return value


def validate_address(value: str) -> str:
    require(bool(re.fullmatch(r'\d{1,3}(?:\.\d{1,3}){3}/\d{1,2}', value)),
            'DEPLOY_WG_ADDRESS must look like 10.222.231.4/32')
    return value


def validate_peer_key(value: str) -> str:
    require(bool(re.fullmatch(r'[A-Za-z0-9+/]{43}=', value)),
            'DEPLOY_WG_PEER_PUBLIC_KEY must be a base64 WireGuard public key')
    return value


def run(command: list[str], *, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(command, check=check, text=True, capture_output=True)


def ensure_tools() -> None:
    if shutil.which('wg') and shutil.which('wg-quick'):
        return
    run(['sudo', '-n', 'apt-get', 'update'])
    run(['sudo', '-n', 'apt-get', 'install', '-y', 'wireguard-tools'])
    require(bool(shutil.which('wg') and shutil.which('wg-quick')),
            'wireguard-tools could not be installed on the runner')


def append_github_env(path: Path, mapping: dict[str, str]) -> None:
    with path.open('a', encoding='utf-8') as handle:
        for key, value in mapping.items():
            handle.write(f'{key}={value}\n')


def remap_known_hosts(known_hosts: Path, public_host: str, tunnel_host: str) -> None:
    if public_host == tunnel_host or not known_hosts.is_file():
        return
    # ssh-keygen -F also matches hashed entries (HashKnownHosts), which a text comparison would miss.
    def pins(host: str) -> list[str]:
        found = subprocess.run(['ssh-keygen', '-F', host, '-f', str(known_hosts)],
                               text=True, capture_output=True, check=False)
        return [line.split(' ', 1)[1] for line in found.stdout.splitlines()
                if line and not line.startswith(('#', '@')) and ' ' in line]

    port = os.environ.get('DEPLOY_PORT', '').strip()
    names = [(public_host, tunnel_host)]
    if port.isdigit() and port != '22':
        names.append((f'[{public_host}]:{port}', f'[{tunnel_host}]:{port}'))
    extras: list[str] = []
    for source, target in names:
        known = set(pins(target))
        extras += [f'{target} {key}' for key in dict.fromkeys(pins(source)) if key not in known]
    if extras:
        with known_hosts.open('a', encoding='utf-8') as handle:
            handle.write('\n'.join(extras) + '\n')


def bring_up() -> dict[str, str]:
    private_key = os.environ.get('WG_CLIENT_PRIVATE_KEY', '')
    require(bool(private_key.strip()),
            'WG_CLIENT_PRIVATE_KEY is required: public SSH on port 22 is restricted; '
            'deploys must use the WireGuard tunnel (UDP 51820).')
    private_key = normalize_private_key(private_key)

    public_host = validate_host(os.environ.get('DEPLOY_HOST', ''), 'DEPLOY_HOST')
    tunnel_host = validate_host(os.environ.get('DEPLOY_WG_HOST') or DEFAULT_WG_HOST, 'DEPLOY_WG_HOST')
    address = validate_address(os.environ.get('DEPLOY_WG_ADDRESS') or DEFAULT_WG_ADDRESS)
    peer_key = validate_peer_key(os.environ.get('DEPLOY_WG_PEER_PUBLIC_KEY') or DEFAULT_PEER_PUBLIC_KEY)
    endpoint_host = validate_host(os.environ.get('DEPLOY_WG_ENDPOINT') or public_host, 'DEPLOY_WG_ENDPOINT')
    endpoint = f'{endpoint_host}:{DEFAULT_WG_PORT}'

    ensure_tools()
    # Validate the private key without echoing it.
    probe = subprocess.run(['wg', 'pubkey'], input=private_key + '\n', text=True,
                           capture_output=True, check=False)
    require(probe.returncode == 0 and bool(probe.stdout.strip()),
            'WG_CLIENT_PRIVATE_KEY could not be validated by wg pubkey')

    runner_temp = Path(os.environ.get('RUNNER_TEMP') or tempfile.gettempdir())
    tmp_config = runner_temp / f'{CONFIG_NAME}.conf'
    config = Path('/etc/wireguard') / f'{CONFIG_NAME}.conf'
    body = (
        '[Interface]\n'
        f'PrivateKey = {private_key}\n'
        f'Address = {address}\n'
        '\n'
        '[Peer]\n'
        f'PublicKey = {peer_key}\n'
        f'AllowedIPs = {tunnel_host}/32\n'
        f'Endpoint = {endpoint}\n'
        'PersistentKeepalive = 25\n'
    )
    tmp_config.write_text(body, encoding='utf-8')
    tmp_config.chmod(0o600)
    private_key = ''
    run(['sudo', '-n', 'install', '-d', '-m', '700', '/etc/wireguard'])
    run(['sudo', '-n', 'install', '-m', '600', '-o', 'root', '-g', 'root',
         str(tmp_config), str(config)])
    tmp_config.unlink(missing_ok=True)

    strip = run(['sudo', '-n', 'wg-quick', 'strip', str(config)], check=False)
    require(strip.returncode == 0, 'WireGuard configuration rejected by wg-quick strip')
    up = run(['sudo', '-n', 'wg-quick', 'up', str(config)], check=False)
    require(up.returncode == 0, 'wg-quick up failed; confirm the Focus peer exists on the VPS')

    github_env = Path(os.environ['GITHUB_ENV'])
    mapping = {
        'DEPLOY_HOST_PUBLIC': public_host,
        'DEPLOY_HOST': tunnel_host,
    }
    append_github_env(github_env, mapping)
    print(f'WireGuard up: SSH target {tunnel_host} via {endpoint} (public host kept as HostKeyAlias source).')
    return mapping


def tear_down() -> None:
    # /etc/wireguard is root:700 after bring_up; unprivileged Path.exists() can
    # raise PermissionError on the runner. Always clean up via sudo.
    config = Path('/etc/wireguard') / f'{CONFIG_NAME}.conf'
    run(['sudo', '-n', 'wg-quick', 'down', str(config)], check=False)
    run(['sudo', '-n', 'rm', '-f', str(config)], check=False)


def main(argv: list[str]) -> int:
    require(len(argv) == 2 and argv[1] in {'up', 'down', 'remap-known-hosts'},
            'usage: wireguard_ci.py up|down|remap-known-hosts')
    try:
        if argv[1] == 'up':
            bring_up()
        elif argv[1] == 'down':
            tear_down()
        else:
            known_hosts = Path(os.environ.get('HOME', ''), '.ssh/known_hosts')
            public_host = os.environ.get('DEPLOY_HOST_PUBLIC', '')
            tunnel_host = os.environ.get('DEPLOY_HOST', '')
            require(bool(public_host and tunnel_host), 'DEPLOY_HOST_PUBLIC and DEPLOY_HOST required')
            remap_known_hosts(known_hosts, public_host, tunnel_host)
    except WireGuardError as error:
        print(str(error), file=sys.stderr)
        return 1
    except subprocess.CalledProcessError as error:
        detail = (error.stderr or error.stdout or str(error)).strip()
        detail = re.sub(r'(PrivateKey|PresharedKey)\s*=\s*.*', r'\1=[redacted]', detail)
        detail = re.sub(r'[A-Za-z0-9+/]{40,}={0,2}', '[redacted-base64]', detail)
        print(f'WireGuard command failed: {detail[:300]}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
