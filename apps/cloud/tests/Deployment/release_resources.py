#!/usr/bin/env python3
"""Propriedade exclusiva e finalização fail-closed dos recursos Docker de uma execução (REI-174).

Cada execução do harness recebe um UUID próprio. Todo contêiner, volume nomeado e
rede que ela cria leva os rótulos ``fokus.release.*`` e entra, antes da criação, no
livro-razão ``owned-resources.json`` do relatório (``--report``). A finalização:

1. só considera remover quando a execução terminou com sucesso comprovado (desfecho
   registrado, gate da própria execução aprovado, nenhum comando com saída diferente
   de zero e evidências obrigatórias presentes);
2. comprova a propriedade de cada recurso (ID registrado e rótulos da execução) e
   recusa se houver criação incerta, recurso rotulado fora do livro-razão, contêiner
   ativo, montagem de volume que não é da execução ou consumidor externo de volume
   ou rede;
3. exporta as evidências (logs, inventário sem variáveis de ambiente e hashes de todo
   o relatório) ANTES de qualquer remoção; se a exportação falhar, nada é removido;
4. remove somente pelos IDs comprovados, sem ``-f`` e sem ``prune``, e confere por
   rótulo que nada da execução restou.

Qualquer dúvida (timeout, interrupção, erro do Docker, saída diferente de zero)
retém os recursos e imprime como limpá-los pelo rótulo da execução. Não é ferramenta
de limpeza histórica: nunca lista por prefixo nem remove o que a execução não criou.

Finalização coordenada (CI): o consumidor (host-browser) é finalizado primeiro; o
produtor (backend) só é finalizado se o consumidor tiver sido removido, e ainda
assim recusa enquanto qualquer contêiner que não seja dele referenciar o volume::

    python3 tests/Deployment/release_resources.py finalize \\
        --report <relatório host-browser> --report <relatório backend>
"""
import argparse
import contextlib
import hashlib
import json
import os
import pathlib
import signal
import subprocess
import sys
import uuid

OWNER = 'fokus-release-harness'
LABEL_DISPOSABLE = 'fokus.release.disposable'
LABEL_OWNER = 'fokus.release.owner'
LABEL_RUN = 'fokus.release.run'
LABEL_ROLE = 'fokus.release.role'
LEDGER = 'owned-resources.json'
RESULT = 'finalization.json'
EVIDENCE = 'finalization-evidence'
KEEP_ENV = 'FOKUS_RELEASE_KEEP_RESOURCES'
TIMEOUT = 120
SCHEMA = 1
KINDS = ('container', 'volume', 'network')
OUTCOMES = ('passed', 'failed', 'interrupted')
ACTIVE_STATES = {'running', 'paused', 'restarting', 'removing'}
# Motivos que não indicam defeito do harness: a execução falhou (o job já falha) ou a
# retenção foi pedida. Os demais motivos são anomalias e tornam a finalização inaceitável.
REQUESTED = 'retention-requested'


class Interrupted(BaseException):
    """Sinal de término recebido; tratado como interrupção, nunca como sucesso."""


class DockerError(RuntimeError):
    pass


class DockerTimeout(DockerError):
    pass


def new_run_id():
    return uuid.uuid4().hex


def labels(run_id, role):
    return {LABEL_DISPOSABLE: 'true', LABEL_OWNER: OWNER, LABEL_RUN: run_id, LABEL_ROLE: role}


def label_args(run_id, role):
    out = []
    for key, value in labels(run_id, role).items():
        out += ['--label', key + '=' + value]
    return out


def keep_requested(flag=False):
    return bool(flag) or os.environ.get(KEEP_ENV) == '1'


def install_interrupt_handlers():
    """SIGTERM/SIGHUP viram ``Interrupted`` para que o ``finally`` registre a interrupção."""
    def handler(signum, frame):
        raise Interrupted('sinal ' + str(signum))
    for name in ('SIGTERM', 'SIGHUP'):
        sig = getattr(signal, name, None)
        if sig is not None:
            with contextlib.suppress(ValueError, OSError):
                signal.signal(sig, handler)
    return handler


def _subprocess_runner(argv, timeout):
    return subprocess.run(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=timeout)


class Docker:
    """CLI do Docker com timeout em toda chamada; o executor é injetável nos testes."""

    def __init__(self, runner=None, timeout=TIMEOUT):
        self.runner = runner or _subprocess_runner
        self.timeout = timeout

    def call(self, *argv):
        try:
            return self.runner(['docker', *argv], self.timeout)
        except subprocess.TimeoutExpired as error:
            raise DockerTimeout('docker ' + ' '.join(argv[:3]) + ' excedeu ' + str(self.timeout) + 's') from error
        except OSError as error:
            raise DockerError('docker indisponível: ' + str(error)) from error

    def checked(self, *argv):
        result = self.call(*argv)
        if result.returncode:
            detail = (result.stderr or '').strip()[:300]
            raise DockerError('docker ' + ' '.join(argv[:3]) + ' saiu com ' + str(result.returncode) + ': ' + detail)
        return result.stdout or ''

    def inspect(self, kind, name):
        """Objeto inspecionado, ``None`` só quando o Docker afirma que não existe."""
        result = self.call(kind, 'inspect', name)
        if result.returncode:
            text = (result.stderr or '').lower()
            if 'no such' in text or 'not found' in text:
                return None
            raise DockerError('docker ' + kind + ' inspect ' + name + ' saiu com ' + str(result.returncode))
        try:
            data = json.loads(result.stdout)
        except ValueError as error:
            raise DockerError('inspeção ilegível de ' + name) from error
        if not isinstance(data, list) or len(data) != 1 or not isinstance(data[0], dict):
            raise DockerError('inspeção ambígua de ' + name)
        return data[0]

    def lines(self, *argv):
        return [x.strip() for x in self.checked(*argv).splitlines() if x.strip()]

    def declared_volumes(self, image):
        """Caminhos ``VOLUME`` da imagem: viram volumes nomeados e rotulados, nunca anônimos."""
        text = self.checked('image', 'inspect', '--format', '{{json .Config.Volumes}}', image).strip()
        try:
            data = json.loads(text) if text else None
        except ValueError as error:
            raise DockerError('volumes declarados ilegíveis em ' + image) from error
        if data is None:
            return []
        if not isinstance(data, dict):
            raise DockerError('volumes declarados ambíguos em ' + image)
        return sorted(data)


def _labels_of(kind, obj):
    found = (obj.get('Config') or {}).get('Labels') if kind == 'container' else obj.get('Labels')
    return found or {}


def _identity(kind, obj):
    return obj.get('Name') if kind == 'volume' else obj.get('Id')


def _owned(kind, obj, expected):
    found = _labels_of(kind, obj)
    return all(found.get(key) == value for key, value in expected.items())


def _write_json(path, data):
    path = pathlib.Path(path)
    temporary = path.with_name(path.name + '.tmp')
    temporary.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
    os.replace(temporary, path)


class Ledger:
    """Livro-razão da execução: a intenção é gravada antes de cada criação."""

    def __init__(self, path, data):
        self.path = pathlib.Path(path)
        self.data = data

    @classmethod
    def start(cls, report, run_id, role, gate_file, required_evidence, consumes=()):
        report = pathlib.Path(report)
        path = report / LEDGER
        if path.exists():
            # Relatório reaproveitado (padrão local): preserva o registro anterior, que
            # pode descrever recursos retidos, em vez de sobrescrevê-lo.
            try:
                previous = json.loads(path.read_text(encoding='utf-8')).get('run_id') or 'desconhecida'
            except (OSError, ValueError, AttributeError):
                previous = 'desconhecida'
            target = report / ('owned-resources-' + str(previous) + '.json')
            suffix = 1
            while target.exists():
                suffix += 1
                target = report / ('owned-resources-' + str(previous) + '-' + str(suffix) + '.json')
            os.replace(path, target)
        data = {'schema': SCHEMA, 'owner': OWNER, 'run_id': run_id, 'role': role, 'labels': labels(run_id, role),
                'gate_file': gate_file, 'required_evidence': list(required_evidence), 'consumes': list(consumes),
                'resources': [], 'outcome': None}
        ledger = cls(path, data)
        ledger.save()
        return ledger

    @classmethod
    def load(cls, report):
        path = pathlib.Path(report) / LEDGER
        data = json.loads(path.read_text(encoding='utf-8'))
        if not isinstance(data, dict) or data.get('schema') != SCHEMA or data.get('owner') != OWNER:
            raise ValueError('livro-razão com esquema ou dono inesperado')
        run_id = data.get('run_id')
        if not isinstance(run_id, str) or len(run_id) != 32 or any(c not in '0123456789abcdef' for c in run_id):
            raise ValueError('UUID da execução inválido')
        if data.get('labels') != labels(run_id, data.get('role')):
            raise ValueError('rótulos do livro-razão inconsistentes')
        for entry in data.get('resources'):
            if entry.get('kind') not in KINDS or not isinstance(entry.get('name'), str):
                raise ValueError('recurso inválido no livro-razão')
        return cls(path, data)

    @property
    def run_id(self):
        return self.data['run_id']

    @property
    def role(self):
        return self.data['role']

    @property
    def labels(self):
        return self.data['labels']

    @property
    def resources(self):
        return self.data['resources']

    def save(self):
        _write_json(self.path, self.data)

    def entry(self, name):
        return next((x for x in self.resources if x['name'] == name), None)

    def begin(self, kind, name):
        if kind not in KINDS:
            raise ValueError('tipo de recurso desconhecido: ' + str(kind))
        if self.entry(name):
            raise RuntimeError('recurso já registrado: ' + name)
        self.resources.append({'kind': kind, 'name': name, 'id': None, 'status': 'pending'})
        self.save()

    def mark(self, name, status, identity=None):
        entry = self.entry(name)
        entry['status'] = status
        if identity is not None:
            entry['id'] = identity
        self.save()

    def record_outcome(self, status, detail=None):
        if status not in OUTCOMES:
            raise ValueError('desfecho inválido: ' + str(status))
        self.data['outcome'] = {'status': status, 'detail': detail}
        self.save()


def create_resource(ledger, docker, kind, name, invoke):
    """Cria um recurso registrado; só vira ``created`` com ID e rótulos comprovados.

    ``invoke`` executa o comando de criação (com os rótulos) e devolve o código de
    saída ou levanta exceção. Falha, exceção, interrupção ou inspeção inconclusiva
    deixam o registro como ``uncertain``: o recurso pode existir e será retido.
    """
    ledger.begin(kind, name)
    try:
        code = invoke()
        if code:
            raise RuntimeError('criação de ' + name + ' saiu com ' + str(code))
        found = docker.inspect(kind, name)
    except BaseException:
        ledger.mark(name, 'uncertain')
        raise
    if found is None or not _owned(kind, found, ledger.labels) or not _identity(kind, found):
        ledger.mark(name, 'uncertain')
        raise RuntimeError('criação de ' + name + ' não comprovada pelos rótulos da execução')
    ledger.mark(name, 'created', _identity(kind, found))
    return _identity(kind, found)


def cleanup_commands(run_id):
    selector = 'label=' + LABEL_RUN + '=' + run_id
    return ['docker ps -a --filter ' + selector,
            'docker volume ls --filter ' + selector,
            'docker network ls --filter ' + selector,
            'docker rm -f $(docker ps -aq --filter ' + selector + ')',
            'docker volume rm $(docker volume ls -q --filter ' + selector + ')',
            'docker network rm $(docker network ls -q --filter ' + selector + ')']


def acceptable(result):
    """Removido, ou retido apenas porque a retenção foi pedida (nesta execução ou na consumidora)."""
    if result['decision'] == 'removed':
        return True
    # Com a retenção pedida, o consumidor retido continua montando o volume do produtor.
    benign = ('consumer-run-retained: ', 'volume-in-use: ')
    reasons = result['reasons']
    return REQUESTED in reasons and all(x == REQUESTED or x.startswith(benign) for x in reasons)


def _read_json(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf-8'))


def _has_evidence(path):
    if path.is_file():
        return path.stat().st_size > 0
    return path.is_dir() and any(x.is_file() for x in path.rglob('*'))


def _preconditions(ledger, report, keep, upstream_retained, reasons):
    if keep:
        reasons.append(REQUESTED)
    outcome = ledger.data.get('outcome')
    if not isinstance(outcome, dict):
        reasons.append('run-outcome-missing')
    elif outcome.get('status') != 'passed':
        reasons.append('run-' + str(outcome.get('status')))
    try:
        gate = _read_json(report / ledger.data['gate_file'])
        if gate.get('run_id') != ledger.run_id:
            reasons.append('gate-from-other-run')
        elif gate.get('passed') is not True:
            reasons.append('gate-not-passed')
    except (OSError, ValueError, AttributeError, TypeError):
        reasons.append('gate-unreadable')
    try:
        commands = _read_json(report / 'commands.json')
        failed = [x.get('name') for x in commands if x.get('exit_code') != 0]
        if not commands:
            reasons.append('commands-empty')
        elif failed:
            reasons.append('nonzero-exit: ' + ', '.join(map(str, failed)))
    except (OSError, ValueError, AttributeError, TypeError):
        reasons.append('commands-unreadable')
    for name in ledger.data.get('required_evidence', []):
        if not _has_evidence(report / name):
            reasons.append('evidence-missing: ' + name)
    if upstream_retained:
        reasons.append('consumer-run-retained: ' + str(upstream_retained))
    for entry in ledger.resources:
        if entry['status'] in ('pending', 'uncertain'):
            reasons.append('uncertain-creation: ' + entry['name'])


def _audit(ledger, docker, reasons):
    """Comprova a propriedade e a ausência de uso; devolve o inventário inspecionado."""
    inventory = {}
    live = [x for x in ledger.resources if x['status'] == 'created']
    for entry in live:
        obj = docker.inspect(entry['kind'], entry['name'])
        if obj is None:
            reasons.append('missing: ' + entry['name'])
            continue
        if _identity(entry['kind'], obj) != entry['id'] or not _owned(entry['kind'], obj, ledger.labels):
            reasons.append('ownership-unproven: ' + entry['name'])
            continue
        inventory[entry['name']] = (entry, obj)
    containers = {e['id'] for e in live if e['kind'] == 'container'}
    volumes = {e['name'] for e in live if e['kind'] == 'volume'}
    networks = {e['id'] for e in live if e['kind'] == 'network'}
    consumed = {x.get('volume') for x in ledger.data.get('consumes', []) if isinstance(x, dict)}
    selector = 'label=' + LABEL_RUN + '=' + ledger.run_id
    for found in docker.lines('ps', '-a', '--no-trunc', '--filter', selector, '--format', '{{.ID}}'):
        if found not in containers:
            reasons.append('unrecorded-resource: container ' + found[:12])
    for found in docker.lines('volume', 'ls', '--filter', selector, '--format', '{{.Name}}'):
        if found not in volumes:
            reasons.append('unrecorded-resource: volume ' + found)
    for found in docker.lines('network', 'ls', '--no-trunc', '--filter', selector, '--format', '{{.ID}}'):
        if found not in networks:
            reasons.append('unrecorded-resource: network ' + found[:12])
    for name, (entry, obj) in inventory.items():
        if entry['kind'] == 'container':
            state = obj.get('State') or {}
            # O fim do processo pai (docker exec/cliente) não prova que os filhos
            # terminaram: só o estado do contêiner, que encerra todo o namespace PID.
            if state.get('Running') or state.get('Paused') or state.get('Restarting') or state.get('Status') in ACTIVE_STATES:
                reasons.append('container-active: ' + name)
            for mount in obj.get('Mounts') or []:
                if mount.get('Type') == 'volume' and mount.get('Name') not in volumes and mount.get('Name') not in consumed:
                    reasons.append('unowned-mount: ' + name + ' -> ' + str(mount.get('Name')))
        elif entry['kind'] == 'volume':
            for user in docker.lines('ps', '-a', '--no-trunc', '--filter', 'volume=' + name, '--format', '{{.ID}}'):
                if user not in containers:
                    reasons.append('volume-in-use: ' + name + ' by ' + user[:12])
        else:
            for user in (obj.get('Containers') or {}):
                if user not in containers:
                    reasons.append('network-in-use: ' + name + ' by ' + user[:12])
    return inventory


def _redact(kind, obj):
    """Inventário auditável sem variáveis de ambiente nem configuração sensível."""
    if kind == 'container':
        state = obj.get('State') or {}
        return {'Id': obj.get('Id'), 'Name': obj.get('Name'), 'Created': obj.get('Created'), 'Image': obj.get('Image'),
                'State': {k: state.get(k) for k in ('Status', 'Running', 'ExitCode', 'OOMKilled', 'StartedAt', 'FinishedAt')},
                'Mounts': [{k: m.get(k) for k in ('Type', 'Name', 'Destination', 'RW')} for m in obj.get('Mounts') or []],
                'NetworkMode': (obj.get('HostConfig') or {}).get('NetworkMode'), 'Labels': _labels_of(kind, obj)}
    if kind == 'volume':
        return {k: obj.get(k) for k in ('Name', 'Driver', 'CreatedAt', 'Labels')}
    return {'Id': obj.get('Id'), 'Name': obj.get('Name'), 'Internal': obj.get('Internal'), 'Labels': obj.get('Labels'),
            'Containers': sorted(obj.get('Containers') or {})}


def _sha(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as handle:
        for block in iter(lambda: handle.read(1 << 20), b''):
            digest.update(block)
    return digest.hexdigest()


def _export(ledger, report, docker, inventory, reasons):
    """Logs, inventário e hashes gravados e relidos antes de qualquer remoção."""
    target = report / EVIDENCE / ledger.run_id
    manifest_path = target / 'evidence-sha256.json'
    try:
        target.mkdir(parents=True, exist_ok=True)
        for name, (entry, obj) in inventory.items():
            if entry['kind'] != 'container':
                continue
            result = docker.call('logs', entry['id'])
            if result.returncode:
                reasons.append('export-failed: logs ' + name)
                continue
            (target / (name + '.log')).write_text((result.stdout or '') + (result.stderr or ''), encoding='utf-8', newline='\n')
        _write_json(target / 'inventory.json', {'run_id': ledger.run_id, 'role': ledger.role,
                                                'resources': [_redact(e['kind'], o) for e, o in inventory.values()]})
        # O livro-razão é regravado a cada remoção, depois deste manifesto: o hash dele não valeria para o
        # arquivo final. O estado final dos recursos fica no próprio owned-resources.json.
        skip = {manifest_path.resolve(), (report / RESULT).resolve(), (report / LEDGER).resolve()}
        files = []
        for path in sorted(report.rglob('*')):
            if path.is_file() and not path.is_symlink() and path.resolve() not in skip and not path.name.endswith('.tmp'):
                files.append({'path': path.relative_to(report).as_posix(), 'sha256': _sha(path)})
        _write_json(manifest_path, {'run_id': ledger.run_id, 'files': files, 'excluded': [LEDGER, RESULT]})
        if _read_json(manifest_path)['files'] != files or not files:
            reasons.append('export-failed: manifesto de hashes não confere')
    except (OSError, ValueError) as error:
        reasons.append('export-failed: ' + type(error).__name__ + ': ' + str(error)[:200])


def _remove(ledger, docker, reasons, removed):
    order = [x for kind in KINDS for x in ledger.resources if x['kind'] == kind and x['status'] == 'created']
    for entry in order:
        if entry['kind'] == 'volume':
            users = docker.lines('ps', '-a', '--no-trunc', '--filter', 'volume=' + entry['name'], '--format', '{{.ID}}')
            if users:
                reasons.append('volume-in-use-after-container-removal: ' + entry['name'])
                return
        # Sem -f: o próprio Docker recusa contêiner ativo, volume em uso e rede com membros.
        argv = {'container': ['rm', entry['id']], 'volume': ['volume', 'rm', entry['name']], 'network': ['network', 'rm', entry['id']]}[entry['kind']]
        result = docker.call(*argv)
        if result.returncode:
            reasons.append('removal-failed: ' + entry['name'])
            return
        ledger.mark(entry['name'], 'removed')
        removed.append(entry['name'])
    selector = 'label=' + LABEL_RUN + '=' + ledger.run_id
    residual = (docker.lines('ps', '-a', '--no-trunc', '--filter', selector, '--format', '{{.ID}}')
                + docker.lines('volume', 'ls', '--filter', selector, '--format', '{{.Name}}')
                + docker.lines('network', 'ls', '--no-trunc', '--filter', selector, '--format', '{{.ID}}'))
    if residual:
        reasons.append('residual-resource: ' + ', '.join(x[:12] for x in residual))


def _message(result):
    head = 'Recursos da execução ' + str(result['run_id']) + ' (' + str(result['role']) + ')'
    if result['decision'] == 'removed':
        return head + ' removidos: ' + (', '.join(result['removed']) or 'nenhum pendente') + '.'
    lines = [head + ' RETIDOS: ' + '; '.join(result['reasons']) + '.',
             'Retidos: ' + (', '.join(result['retained']) or 'nenhum registrado') + '.']
    if result['run_id']:
        lines.append('Para limpar manualmente, só por rótulo desta execução (finalize antes a execução consumidora, se houver):')
        lines += ['  ' + x for x in result['cleanup']]
    uncertain = [x for x in result['reasons'] if x.startswith('uncertain-creation: ')]
    if uncertain:
        lines.append('Criação incerta: confira com "docker inspect <nome>" se o recurso existe e tem o rótulo ' + LABEL_RUN + '.')
    return '\n'.join(lines)


def finalize(report, docker=None, keep=False, upstream_retained=None, out=None):
    """Finaliza a execução descrita em ``report``; devolve e grava ``finalization.json``."""
    report = pathlib.Path(report).resolve()
    docker = docker or Docker()
    out = out or print
    reasons, removed = [], []
    try:
        ledger = Ledger.load(report)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        result = {'schema': SCHEMA, 'report': str(report), 'run_id': None, 'role': None, 'decision': 'retained',
                  'reasons': ['ledger-unreadable: ' + type(error).__name__], 'removed': [], 'retained': [], 'cleanup': []}
        if report.is_dir():
            with contextlib.suppress(OSError):
                _write_json(report / RESULT, result)
        out(_message(result))
        return result
    interrupted = None
    try:
        _preconditions(ledger, report, keep, upstream_retained, reasons)
        inventory = _audit(ledger, docker, reasons)
        _export(ledger, report, docker, inventory, reasons)
        if not reasons:
            _remove(ledger, docker, reasons, removed)
    except (KeyboardInterrupt, Interrupted) as error:
        reasons.append('finalization-interrupted')
        interrupted = error
    except DockerTimeout as error:
        reasons.append('timeout: ' + str(error))
    except Exception as error:
        reasons.append('finalizer-error: ' + type(error).__name__ + ': ' + str(error)[:200])
    retained = [x['name'] for x in ledger.resources if x['status'] != 'removed']
    result = {'schema': SCHEMA, 'report': str(report), 'run_id': ledger.run_id, 'role': ledger.role,
              'decision': 'removed' if not reasons and not retained else 'retained', 'reasons': reasons,
              'removed': removed, 'retained': retained, 'cleanup': cleanup_commands(ledger.run_id)}
    with contextlib.suppress(OSError):
        _write_json(report / RESULT, result)
    out(_message(result))
    if interrupted is not None:
        raise interrupted
    return result


def finalize_chain(reports, docker=None, keep=False, out=None):
    """Finaliza na ordem dada (consumidores primeiro); um retido retém os seguintes."""
    docker = docker or Docker()
    results, upstream = [], None
    for report in reports:
        result = finalize(report, docker=docker, keep=keep, upstream_retained=upstream, out=out)
        if result['decision'] != 'removed' and upstream is None:
            upstream = result['run_id'] or str(report)
        results.append(result)
    return results


def main(argv=None):
    parser = argparse.ArgumentParser(description='Finalização fail-closed dos recursos Docker de execuções do harness.')
    sub = parser.add_subparsers(dest='command', required=True)
    final = sub.add_parser('finalize', help='Finaliza execuções na ordem dada: consumidores antes dos produtores.')
    final.add_argument('--report', type=pathlib.Path, action='append', required=True)
    final.add_argument('--keep-resources', action='store_true', help='Retém tudo para depuração (ou ' + KEEP_ENV + '=1).')
    args = parser.parse_args(argv)
    install_interrupt_handlers()
    results = finalize_chain(args.report, keep=keep_requested(args.keep_resources))
    return 0 if all(acceptable(x) for x in results) else 1


if __name__ == '__main__':
    sys.exit(main())
