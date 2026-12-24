"""REI-174: finalização fail-closed dos recursos Docker do harness, com Docker 100% simulado.

Nenhum teste aqui chama o Docker real: o executor injetado emula a CLI e registra
cada chamada, para provar a ordem (exportar antes de remover) e que nada fora da
execução é tocado.
"""
import ast
import hashlib
import json
import os
import pathlib
import re
import signal
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import release_resources as rr  # noqa: E402

APP = pathlib.Path(__file__).resolve().parents[2]


class FakeDocker:
    """Emulação mínima da CLI do Docker usada pela finalização."""

    def __init__(self):
        self.containers, self.volumes, self.networks = {}, {}, {}
        self.calls, self.failures, self.serial = [], [], 0

    def fail(self, prefix, result):
        """``result``: código de saída, 'timeout' ou uma exceção a levantar."""
        self.failures.append((tuple(prefix), result))

    def _id(self):
        self.serial += 1
        return ('%064x' % self.serial)

    def add_container(self, name, labels, mounts=(), running=False):
        identity = self._id()
        self.containers[identity] = {'name': name, 'labels': dict(labels), 'mounts': list(mounts), 'running': running}
        return identity

    def add_volume(self, name, labels):
        self.volumes[name] = {'labels': dict(labels)}
        return name

    def add_network(self, name, labels, members=()):
        identity = self._id()
        self.networks[identity] = {'name': name, 'labels': dict(labels), 'members': set(members)}
        return identity

    def _find(self, table, key):
        if key in table:
            return key
        return next((k for k, v in table.items() if v.get('name') == key), None)

    @staticmethod
    def _ok(stdout=''):
        return subprocess.CompletedProcess([], 0, stdout, '')

    @staticmethod
    def _err(code, stderr):
        return subprocess.CompletedProcess([], code, '', stderr)

    def _label(self, argv):
        value = argv[argv.index('--filter') + 1]
        return value if value.startswith('label=') else None

    def _has(self, labels, selector):
        key, _, value = selector[len('label='):].partition('=')
        return labels.get(key) == value

    def __call__(self, argv, timeout):
        assert argv[0] == 'docker' and timeout > 0
        args = argv[1:]
        self.calls.append(tuple(args))
        for prefix, result in self.failures:
            if tuple(args[:len(prefix)]) == prefix:
                if result == 'timeout':
                    raise subprocess.TimeoutExpired(argv, timeout)
                if isinstance(result, BaseException) or (isinstance(result, type) and issubclass(result, BaseException)):
                    raise result
                return self._err(result, 'falha simulada')
        assert 'prune' not in args and '-f' not in args and '--force' not in args, args
        head = args[0]
        if head in ('container', 'volume', 'network') and args[1] == 'inspect':
            return self._inspect(head, args[2])
        if head == 'image':
            return self._ok('{"/var/lib/mysql":{}}' if 'mysql' in args[-1] else 'null')
        if head == 'ps':
            selector = args[args.index('--filter') + 1]
            if selector.startswith('label='):
                ids = [k for k, v in self.containers.items() if self._has(v['labels'], selector)]
            else:
                volume = selector[len('volume='):]
                ids = [k for k, v in self.containers.items() if volume in v['mounts']]
            return self._ok(''.join(x + '\n' for x in ids))
        if head == 'logs':
            return self._ok('log de ' + self.containers[args[1]]['name'] + '\n') if args[1] in self.containers else self._err(1, 'No such container')
        if head == 'rm':
            key = self._find(self.containers, args[1])
            if key is None or self.containers[key]['running']:
                return self._err(1, 'recusado')
            del self.containers[key]
            for network in self.networks.values():
                network['members'].discard(key)
            return self._ok(args[1])
        if head == 'volume' and args[1] == 'ls':
            selector = self._label(args)
            return self._ok(''.join(k + '\n' for k, v in self.volumes.items() if self._has(v['labels'], selector)))
        if head == 'volume' and args[1] == 'rm':
            if args[2] not in self.volumes or any(args[2] in c['mounts'] for c in self.containers.values()):
                return self._err(1, 'volume is in use')
            del self.volumes[args[2]]
            return self._ok(args[2])
        if head == 'network' and args[1] == 'ls':
            selector = self._label(args)
            return self._ok(''.join(k + '\n' for k, v in self.networks.items() if self._has(v['labels'], selector)))
        if head == 'network' and args[1] == 'rm':
            key = self._find(self.networks, args[2])
            if key is None or self.networks[key]['members']:
                return self._err(1, 'has active endpoints')
            del self.networks[key]
            return self._ok(args[2])
        raise AssertionError('comando inesperado: ' + ' '.join(args))

    def _inspect(self, kind, key):
        if kind == 'container':
            found = self._find(self.containers, key)
            if found is None:
                return self._err(1, 'Error: No such container: ' + key)
            c = self.containers[found]
            obj = {'Id': found, 'Name': '/' + c['name'], 'Config': {'Labels': c['labels'], 'Env': ['MYSQL_ROOT_PASSWORD=segredo']},
                   'State': {'Status': 'running' if c['running'] else 'exited', 'Running': c['running'], 'ExitCode': 0},
                   'Mounts': [{'Type': 'volume', 'Name': m, 'Destination': '/x', 'RW': True} for m in c['mounts']],
                   'HostConfig': {'NetworkMode': 'none'}}
        elif kind == 'volume':
            if key not in self.volumes:
                return self._err(1, 'Error response from daemon: get ' + key + ': no such volume')
            obj = {'Name': key, 'Driver': 'local', 'Labels': self.volumes[key]['labels']}
        else:
            found = self._find(self.networks, key)
            if found is None:
                return self._err(1, 'Error response from daemon: network ' + key + ' not found')
            n = self.networks[found]
            obj = {'Id': found, 'Name': n['name'], 'Internal': True, 'Labels': n['labels'], 'Containers': {m: {} for m in n['members']}}
        return self._ok(json.dumps([obj]))


FOREIGN = {'com.docker.compose.project': 'immich'}


class Scenario(unittest.TestCase):
    """Uma execução produtora (backend) e, opcionalmente, uma consumidora (host-browser)."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='rei174-fake-')
        self.addCleanup(self.temp.cleanup)
        self.fake = FakeDocker()
        self.docker = rr.Docker(self.fake, timeout=5)
        self.messages = []
        # Recursos alheios (Immich/Seafile) que nunca podem ser tocados.
        self.fake.add_volume('immich_pgdata', FOREIGN)
        self.foreign_container = self.fake.add_container('immich_server', FOREIGN, ['immich_pgdata'], running=True)
        self.foreign_network = self.fake.add_network('immich_default', FOREIGN, [self.foreign_container])

    def report(self, name):
        path = pathlib.Path(self.temp.name) / name
        path.mkdir()
        return path

    def own(self, ledger, kind, name, **extra):
        def invoke():
            if kind == 'container':
                self.fake.add_container(name, ledger.labels, **extra)
            elif kind == 'volume':
                self.fake.add_volume(name, ledger.labels)
            else:
                self.fake.add_network(name, ledger.labels)
            return 0
        return rr.create_resource(ledger, self.docker, kind, name, invoke)

    def complete(self, report, ledger, gate_file, outcome='passed', passed=True, commands=None):
        (report / gate_file).write_text(json.dumps({'passed': passed, 'run_id': ledger.run_id}))
        (report / 'commands.json').write_text(json.dumps(commands or [{'name': 'stop-tests', 'exit_code': 0}]))
        for name in ledger.data['required_evidence']:
            if name not in (gate_file, 'commands.json'):
                (report / name).mkdir(exist_ok=True)
                (report / name / 'evidence.txt').write_text('evidência')
        if outcome:
            ledger.record_outcome(outcome)

    def backend(self, outcome='passed', **kwargs):
        report = self.report('backend')
        ledger = rr.Ledger.start(report, rr.new_run_id(), 'backend', 'gate.json', ['gate.json', 'commands.json', 'container-evidence'])
        tag = 'fokus-law-linux-' + ledger.run_id[:12]
        self.files = tag + '-files'
        self.own(ledger, 'volume', self.files)
        self.own(ledger, 'network', tag + '-internal')
        self.own(ledger, 'volume', tag + '-mysql-data')
        self.own(ledger, 'container', tag + '-setup', mounts=[self.files])
        self.own(ledger, 'container', tag + '-mysql', mounts=[tag + '-mysql-data'])
        self.own(ledger, 'container', tag + '-tests', mounts=[self.files])
        self.complete(report, ledger, 'gate.json', outcome, **kwargs)
        return report, ledger

    def host(self, backend_ledger, outcome='passed', running=False, **kwargs):
        report = self.report('host')
        ledger = rr.Ledger.start(report, rr.new_run_id(), 'host-browser', 'release-gate.json',
                                 ['release-gate.json', 'commands.json', 'linux-evidence'],
                                 consumes=[{'run_id': backend_ledger.run_id, 'volume': self.files}])
        tag = 'fokus-law-hosthttp-' + ledger.run_id[:10]
        self.own(ledger, 'volume', tag + '-files')
        self.own(ledger, 'container', tag + '-app', mounts=[tag + '-files', self.files], running=running)
        self.complete(report, ledger, 'release-gate.json', outcome, **kwargs)
        return report, ledger

    def finalize(self, report, **kwargs):
        return rr.finalize(report, docker=self.docker, out=self.messages.append, **kwargs)

    def owned_left(self, ledger):
        run = ledger.run_id
        return ([k for k, v in self.fake.containers.items() if v['labels'].get(rr.LABEL_RUN) == run]
                + [k for k, v in self.fake.volumes.items() if v['labels'].get(rr.LABEL_RUN) == run]
                + [k for k, v in self.fake.networks.items() if v['labels'].get(rr.LABEL_RUN) == run])

    def assert_retained_intact(self, result, ledger, reason, unrecorded=0):
        self.assertEqual(result['decision'], 'retained')
        self.assertTrue(any(x.startswith(reason) for x in result['reasons']), result['reasons'])
        self.assertEqual(result['removed'], [])
        self.assertEqual(len(self.owned_left(ledger)), unrecorded + len([x for x in ledger.resources if x['status'] == 'created']))
        self.assertFalse(any(c[0] == 'rm' or c[1:2] == ('rm',) for c in self.fake.calls))
        self.assertIn('docker ps -a --filter label=' + rr.LABEL_RUN + '=' + ledger.run_id, self.messages[-1])
        self.assertIn('RETIDOS', self.messages[-1])

    def tearDown(self):
        # Nenhum cenário pode tocar recursos alheios.
        self.assertIn(self.foreign_container, self.fake.containers)
        self.assertIn('immich_pgdata', self.fake.volumes)
        self.assertIn(self.foreign_network, self.fake.networks)
        touched = {c[-1] for c in self.fake.calls if c[0] == 'rm' or c[1:2] == ('rm',)}
        self.assertFalse(touched & {self.foreign_container, 'immich_pgdata', self.foreign_network})


class Success(Scenario):
    def test_full_success_exports_before_removing_everything_owned(self):
        report, ledger = self.backend()
        result = self.finalize(report)
        self.assertEqual(result['decision'], 'removed', result['reasons'])
        self.assertTrue(rr.acceptable(result))
        self.assertEqual(self.owned_left(ledger), [])
        self.assertTrue(all(x['status'] == 'removed' for x in rr.Ledger.load(report).resources))
        first_removal = next(i for i, c in enumerate(self.fake.calls) if c[0] == 'rm')
        self.assertTrue(all(i < first_removal for i, c in enumerate(self.fake.calls) if c[0] == 'logs'))
        evidence = report / rr.EVIDENCE / ledger.run_id
        self.assertEqual(len(list(evidence.glob('*.log'))), 3)
        inventory = (evidence / 'inventory.json').read_text(encoding='utf-8')
        self.assertNotIn('segredo', inventory)
        self.assertNotIn('Env', inventory)
        manifest = json.loads((evidence / 'evidence-sha256.json').read_text(encoding='utf-8'))
        paths = {x['path'] for x in manifest['files']}
        self.assertTrue({'gate.json', 'commands.json', 'container-evidence/evidence.txt'} <= paths)
        # O livro-razão é regravado depois do manifesto, a cada remoção: fica fora, declarado, e cada hash
        # do manifesto confere com o arquivo que vai para o upload.
        self.assertNotIn(rr.LEDGER, paths)
        self.assertEqual(manifest['excluded'], [rr.LEDGER, rr.RESULT])
        for item in manifest['files']:
            self.assertEqual(hashlib.sha256((report / item['path']).read_bytes()).hexdigest(), item['sha256'], item['path'])
        # Contêineres antes dos volumes e da rede; sem -f nem prune (verificado pelo fake).
        removals = [c for c in self.fake.calls if c[0] == 'rm' or c[1:2] == ('rm',)]
        self.assertEqual([c[0] for c in removals[:3]], ['rm'] * 3)
        saved = json.loads((report / rr.RESULT).read_text(encoding='utf-8'))
        self.assertEqual(saved['decision'], 'removed')

    def test_second_finalization_is_idempotent(self):
        report, ledger = self.backend()
        self.assertEqual(self.finalize(report)['decision'], 'removed')
        again = self.finalize(report)
        self.assertEqual(again['decision'], 'removed', again['reasons'])
        self.assertEqual(again['removed'], [])

    def test_image_declared_volumes_are_reported_for_named_mounts(self):
        self.assertEqual(self.docker.declared_volumes('mysql@sha256:x'), ['/var/lib/mysql'])
        self.assertEqual(self.docker.declared_volumes('fokus-law-linux-qa'), [])


class ExportFailure(Scenario):
    def test_log_export_failure_retains_everything(self):
        report, ledger = self.backend()
        self.fake.fail(['logs'], 1)
        self.assert_retained_intact(self.finalize(report), ledger, 'export-failed')
        self.assertFalse(rr.acceptable(json.loads((report / rr.RESULT).read_text(encoding='utf-8'))))

    def test_hash_manifest_failure_retains_everything(self):
        report, ledger = self.backend()
        with patch.object(rr, '_sha', side_effect=OSError('disco cheio')):
            self.assert_retained_intact(self.finalize(report), ledger, 'export-failed')

    def test_missing_container_evidence_retains_everything(self):
        report, ledger = self.backend()
        for path in (report / 'container-evidence').iterdir():
            path.unlink()
        self.assert_retained_intact(self.finalize(report), ledger, 'evidence-missing: container-evidence')


class Consumer(Scenario):
    def test_backend_refuses_while_host_consumer_holds_volume(self):
        report, ledger = self.backend()
        self.host(ledger)
        self.assert_retained_intact(self.finalize(report), ledger, 'volume-in-use: ' + self.files)

    def test_foreign_container_on_owned_volume_is_never_removed(self):
        report, ledger = self.backend()
        stranger = self.fake.add_container('alheio', {}, [self.files])
        self.assert_retained_intact(self.finalize(report), ledger, 'volume-in-use')
        self.assertIn(stranger, self.fake.containers)

    def test_foreign_member_on_owned_network_refuses(self):
        report, ledger = self.backend()
        network = next(x for x in ledger.resources if x['kind'] == 'network')
        self.fake.networks[network['id']]['members'].add(self.foreign_container)
        self.assert_retained_intact(self.finalize(report), ledger, 'network-in-use')

    def test_coordinated_chain_removes_host_then_backend(self):
        backend_report, backend = self.backend()
        host_report, host = self.host(backend)
        results = rr.finalize_chain([host_report, backend_report], docker=self.docker, out=self.messages.append)
        self.assertEqual([x['decision'] for x in results], ['removed', 'removed'], [x['reasons'] for x in results])
        self.assertEqual(self.owned_left(host) + self.owned_left(backend), [])
        host_rm = max(i for i, c in enumerate(self.fake.calls) if c[0] == 'rm' and c[1] == host.resources[1]['id'])
        backend_rm = min(i for i, c in enumerate(self.fake.calls) if c[0] == 'rm' and c[1] in {x['id'] for x in backend.resources})
        self.assertLess(host_rm, backend_rm)

    def test_failed_consumer_retains_backend_in_chain(self):
        backend_report, backend = self.backend()
        host_report, host = self.host(backend, outcome='failed')
        results = rr.finalize_chain([host_report, backend_report], docker=self.docker, out=self.messages.append)
        self.assertEqual([x['decision'] for x in results], ['retained', 'retained'])
        self.assertIn('consumer-run-retained: ' + host.run_id, results[1]['reasons'])
        self.assertEqual(len(self.owned_left(backend)), 6)

    def test_missing_consumer_ledger_retains_backend_in_chain(self):
        backend_report, backend = self.backend()
        results = rr.finalize_chain([pathlib.Path(self.temp.name) / 'host-nunca-executou', backend_report],
                                    docker=self.docker, out=self.messages.append)
        self.assertTrue(results[0]['reasons'][0].startswith('ledger-unreadable'))
        self.assertEqual(results[1]['decision'], 'retained')
        self.assertEqual(len(self.owned_left(backend)), 6)


class UncertainCreation(Scenario):
    def test_failed_create_command_is_uncertain_and_retains(self):
        report, ledger = self.backend()
        with self.assertRaises(RuntimeError):
            rr.create_resource(ledger, self.docker, 'container', 'meio-criado', lambda: 125)
        self.assertEqual(ledger.entry('meio-criado')['status'], 'uncertain')
        self.assert_retained_intact(self.finalize(report), ledger, 'uncertain-creation: meio-criado')
        self.assertIn('Criação incerta', self.messages[-1])

    def test_interrupt_during_create_is_uncertain(self):
        report, ledger = self.backend()
        def interrupted():
            raise KeyboardInterrupt
        with self.assertRaises(KeyboardInterrupt):
            rr.create_resource(ledger, self.docker, 'volume', 'interrompido', interrupted)
        self.assertEqual(ledger.entry('interrompido')['status'], 'uncertain')
        self.assert_retained_intact(self.finalize(report), ledger, 'uncertain-creation')

    def test_created_without_run_labels_is_uncertain(self):
        report, ledger = self.backend()
        def unlabeled():
            self.fake.add_volume('sem-rotulo', {rr.LABEL_DISPOSABLE: 'true'})
            return 0
        with self.assertRaisesRegex(RuntimeError, 'não comprovada'):
            rr.create_resource(ledger, self.docker, 'volume', 'sem-rotulo', unlabeled)
        self.assert_retained_intact(self.finalize(report), ledger, 'uncertain-creation: sem-rotulo')
        self.assertIn('sem-rotulo', self.fake.volumes)

    def test_pending_entry_from_killed_process_retains(self):
        report, ledger = self.backend()
        ledger.begin('container', 'processo-morto')
        self.assert_retained_intact(self.finalize(report), ledger, 'uncertain-creation: processo-morto')

    def test_labelled_resource_missing_from_ledger_retains(self):
        report, ledger = self.backend()
        orphan = self.fake.add_container('orfao', ledger.labels)
        self.assert_retained_intact(self.finalize(report), ledger, 'unrecorded-resource: container ' + orphan[:12], unrecorded=1)
        self.assertIn(orphan, self.fake.containers)

    def test_recreated_resource_with_other_id_is_not_owned(self):
        report, ledger = self.backend()
        entry = next(x for x in ledger.resources if x['kind'] == 'container')
        self.fake.containers[self.fake._id()] = self.fake.containers.pop(entry['id'])
        self.assert_retained_intact(self.finalize(report), ledger, 'ownership-unproven: ' + entry['name'])

    def test_unowned_or_anonymous_mount_retains(self):
        report, ledger = self.backend()
        entry = next(x for x in ledger.resources if x['kind'] == 'container')
        self.fake.containers[entry['id']]['mounts'].append('a' * 64)
        self.assert_retained_intact(self.finalize(report), ledger, 'unowned-mount')


class TimeoutAndInterrupt(Scenario):
    def test_timeout_during_audit_retains_everything(self):
        report, ledger = self.backend()
        self.fake.fail(['ps'], 'timeout')
        self.assert_retained_intact(self.finalize(report), ledger, 'timeout')

    def test_timeout_during_removal_retains_the_rest(self):
        report, ledger = self.backend()
        containers = [x for x in ledger.resources if x['kind'] == 'container']
        self.fake.fail(['rm', containers[1]['id']], 'timeout')
        result = self.finalize(report)
        self.assertEqual(result['decision'], 'retained')
        self.assertTrue(any(x.startswith('timeout') for x in result['reasons']))
        self.assertEqual(result['removed'], [containers[0]['name']])
        self.assertEqual(len(self.owned_left(ledger)), 5)
        self.assertFalse(rr.acceptable(result))

    def test_interrupted_run_outcome_retains(self):
        report, ledger = self.backend(outcome='interrupted')
        self.assert_retained_intact(self.finalize(report), ledger, 'run-interrupted')

    def test_missing_outcome_after_kill_retains(self):
        report, ledger = self.backend(outcome=None)
        self.assert_retained_intact(self.finalize(report), ledger, 'run-outcome-missing')

    def test_interrupt_during_finalization_propagates_after_recording(self):
        report, ledger = self.backend()
        self.fake.fail(['logs'], KeyboardInterrupt)
        with self.assertRaises(KeyboardInterrupt):
            self.finalize(report)
        saved = json.loads((report / rr.RESULT).read_text(encoding='utf-8'))
        self.assertEqual(saved['decision'], 'retained')
        self.assertIn('finalization-interrupted', saved['reasons'])
        self.assertEqual(len(self.owned_left(ledger)), 6)

    def test_sigterm_handler_raises_interrupted(self):
        previous = signal.getsignal(signal.SIGTERM)
        self.addCleanup(signal.signal, signal.SIGTERM, previous)
        handler = rr.install_interrupt_handlers()
        self.assertIs(signal.getsignal(signal.SIGTERM), handler)
        with self.assertRaises(rr.Interrupted):
            handler(signal.SIGTERM, None)

    def test_container_still_running_after_parent_exit_retains(self):
        # O cliente docker exec (processo pai) saiu, mas o contêiner segue ativo.
        report, ledger = self.backend()
        entry = next(x for x in ledger.resources if x['kind'] == 'container')
        self.fake.containers[entry['id']]['running'] = True
        self.assert_retained_intact(self.finalize(report), ledger, 'container-active: ' + entry['name'])


class NonZeroExit(Scenario):
    def test_failed_run_outcome_retains(self):
        report, ledger = self.backend(outcome='failed', passed=False)
        result = self.finalize(report)
        self.assert_retained_intact(result, ledger, 'run-failed')
        self.assertIn('gate-not-passed', result['reasons'])

    def test_nonzero_stop_command_retains_even_if_gate_passed(self):
        report, ledger = self.backend(commands=[{'name': 'suite-mysql', 'exit_code': 0}, {'name': 'stop-mysql', 'exit_code': 1}])
        self.assert_retained_intact(self.finalize(report), ledger, 'nonzero-exit: stop-mysql')

    def test_gate_from_previous_run_is_not_trusted(self):
        report, ledger = self.backend()
        (report / 'gate.json').write_text(json.dumps({'passed': True, 'run_id': rr.new_run_id()}))
        self.assert_retained_intact(self.finalize(report), ledger, 'gate-from-other-run')

    def test_docker_error_retains(self):
        report, ledger = self.backend()
        self.fake.fail(['volume', 'ls'], 1)
        self.assert_retained_intact(self.finalize(report), ledger, 'finalizer-error')

    def test_cli_exit_codes(self):
        report, ledger = self.backend(outcome='failed', passed=False)
        with patch.object(rr, 'Docker', return_value=self.docker), patch('builtins.print'):
            self.assertEqual(rr.main(['finalize', '--report', str(report)]), 1)
        self.assertEqual(len(self.owned_left(ledger)), 6)


class RetentionFlag(Scenario):
    def test_flag_retains_successful_run_and_is_acceptable(self):
        report, ledger = self.backend()
        result = self.finalize(report, keep=True)
        self.assert_retained_intact(result, ledger, rr.REQUESTED)
        self.assertEqual(result['reasons'], [rr.REQUESTED])
        self.assertTrue(rr.acceptable(result))
        # Evidência exportada mesmo na retenção.
        self.assertTrue((report / rr.EVIDENCE / ledger.run_id / 'evidence-sha256.json').is_file())

    def test_environment_flag_and_chain(self):
        backend_report, backend = self.backend()
        host_report, host = self.host(backend)
        with patch.dict(os.environ, {rr.KEEP_ENV: '1'}):
            self.assertTrue(rr.keep_requested())
            results = rr.finalize_chain([host_report, backend_report], docker=self.docker, keep=rr.keep_requested(), out=self.messages.append)
        self.assertTrue(all(rr.acceptable(x) for x in results))
        self.assertEqual(len(self.owned_left(backend)) + len(self.owned_left(host)), 8)
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(rr.keep_requested())

    def test_cli_keep_flag_exits_zero(self):
        report, ledger = self.backend()
        with patch.object(rr, 'Docker', return_value=self.docker), patch('builtins.print'):
            self.assertEqual(rr.main(['finalize', '--report', str(report), '--keep-resources']), 0)
        self.assertEqual(len(self.owned_left(ledger)), 6)


class LedgerContract(unittest.TestCase):
    def test_reused_report_preserves_previous_ledger(self):
        with tempfile.TemporaryDirectory() as directory:
            first = rr.Ledger.start(directory, rr.new_run_id(), 'backend', 'gate.json', [])
            second = rr.Ledger.start(directory, rr.new_run_id(), 'backend', 'gate.json', [])
            self.assertTrue((pathlib.Path(directory) / ('owned-resources-' + first.run_id + '.json')).is_file())
            self.assertEqual(rr.Ledger.load(directory).run_id, second.run_id)

    def test_tampered_ledger_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            ledger = rr.Ledger.start(directory, rr.new_run_id(), 'backend', 'gate.json', [])
            ledger.data['labels'][rr.LABEL_RUN] = 'outro'
            ledger.save()
            result = rr.finalize(directory, docker=rr.Docker(FakeDocker()), out=lambda _: None)
            self.assertEqual(result['decision'], 'retained')
            self.assertTrue(result['reasons'][0].startswith('ledger-unreadable'))

    def test_labels_carry_owner_run_and_role(self):
        run = rr.new_run_id()
        self.assertEqual(rr.label_args(run, 'backend'), ['--label', 'fokus.release.disposable=true', '--label', 'fokus.release.owner=' + rr.OWNER,
                                                         '--label', 'fokus.release.run=' + run, '--label', 'fokus.release.role=backend'])


def _creations(path):
    """Chamadas que criam recursos ('run', 'volume create', 'network create').

    ``docker(...)`` no backend (palavras a partir do 1º argumento); ``own(...)`` no
    host-browser (a partir do 4º); ``docker(rótulo, ...)`` restante no host (a partir do 2º).
    """
    tree = ast.parse(path.read_text(encoding='utf-8'))
    found = []
    for node in ast.walk(tree):
        if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Name)):
            continue
        for offset in {'docker': (0, 1), 'own': (3,)}.get(node.func.id, ()):
            words = [x.value for x in node.args[offset:offset + 2] if isinstance(x, ast.Constant)]
            if words[:1] == ['run'] or words == ['volume', 'create'] or words == ['network', 'create']:
                found.append(node)
    return found


class WiringContract(unittest.TestCase):
    def assert_owned_creations(self, path, expected):
        calls = _creations(path)
        self.assertEqual(len(calls), expected, path.name)
        for call in calls:
            self.assertTrue(any(isinstance(x, ast.Starred) and ast.unparse(x.value) == 'LABELS' for x in call.args), ast.unparse(call))
        source = path.read_text(encoding='utf-8')
        self.assertNotIn('prune', source)
        self.assertNotRegex(source, r"'rm'|docker rm|volume','rm|network','rm")
        self.assertIn('ownership.Ledger.start(', source)
        self.assertIn('ownership.install_interrupt_handlers()', source)
        self.assertIn("ownership.finalize(", source)
        self.assertNotIn("'--label','fokus.release.disposable=true'", source)

    def test_backend_harness_labels_and_registers_every_creation(self):
        path = APP / 'tests/Deployment/linux-release.py'
        # volume e rede exclusivos, volumes de dados declarados e o docker run comum.
        self.assert_owned_creations(path, 4)
        source = path.read_text(encoding='utf-8')
        self.assertIn("own('volume',volume,'create-volume'", source)
        self.assertIn("own('network',network,'create-network'", source)
        self.assertIn("own('container',name,", source)
        self.assertIn("},run_id=run_id),indent=2))", source)
        self.assertIn('if args.defer_finalization:', source)
        self.assertLess(source.index("(args.report/'containers-after.txt')"), source.index('ledger.record_outcome('))

    def test_host_harness_labels_and_registers_every_creation(self):
        path = APP / 'tests/Deployment/host-browser/run-ci-host.py'
        self.assert_owned_creations(path, 6)
        source = path.read_text(encoding='utf-8')
        self.assertIn("consumes=[{'run_id':resources.get('run_id'),'volume':source_volume}]", source)
        self.assertLess(source.index("write(R/'release-gate.json'"), source.index('ledger.record_outcome('))
        for name in ('mysql', 'redis', 'app'):
            self.assertIn("containers.append(" + name + ");own('container'," + name, source)

    def test_workflow_defers_then_finalizes_host_before_backend(self):
        text = (APP / '.github/workflows/security-homologation.yml').read_text(encoding='utf-8')
        backend = text.index('python3 tests/Deployment/linux-release.py')
        host = text.index('python3 tests/Deployment/host-browser/run-ci-host.py')
        final = text.index('python3 tests/Deployment/release_resources.py finalize')
        scan = text.index('python3 tests/Deployment/scan-release-canaries.py')
        self.assertLess(backend, host)
        self.assertLess(host, final)
        self.assertLess(final, scan)
        self.assertIn('--defer-finalization', text[backend:text.index('\n', backend)])
        self.assertIn('--defer-finalization', text[host:text.index('\n', host)])
        step = text[text.rindex('- name:', 0, final):final]
        self.assertIn('if: ${{ always() }}', step)
        line = text[final:text.index('\n', final)]
        self.assertLess(line.index('linux-release-host-browser'), line.index('linux-release-evidence'))
        self.assertNotIn('--keep-resources', text)
        self.assertIn('-p test_release_resources.py', text)

    def test_finalizer_never_forces_or_prunes(self):
        source = (APP / 'tests/Deployment/release_resources.py').read_text(encoding='utf-8')
        code = re.sub(r'(?s)""".*?"""', '', source)
        self.assertNotIn("'prune'", code)
        self.assertNotIn("'-f'", code)
        self.assertNotIn("'--force'", code)



class IdempotencyLabContract(unittest.TestCase):
    """O lab de idempotência roda dentro do backend e cria recursos fora do livro-razão (REI-174)."""

    APP = pathlib.Path(__file__).resolve().parents[2]

    def test_every_lab_resource_carries_the_run_labels(self):
        script = (self.APP / 'tests/Isolated/run-company-idempotency-api-mysql-lab.sh').read_text(encoding='utf-8')
        creations = re.findall(r'docker (?:run|volume create)\b[^\n]*', script)
        self.assertGreaterEqual(len(creations), 5)
        for line in creations:
            self.assertIn('${release_labels[@]+"${release_labels[@]}"}', line, line)
        self.assertIn('read -r -a release_labels <<< "${FOKUS_RELEASE_LAB_LABELS:-}"', script)

    def test_harness_passes_the_run_labels_to_the_lab(self):
        harness = (self.APP / 'tests/Deployment/linux-release.py').read_text(encoding='utf-8')
        self.assertIn("FOKUS_RELEASE_LAB_LABELS=' '.join(ownership.label_args(run_id,'idempotency-lab'))", harness)

if __name__ == '__main__':
    unittest.main(verbosity=2)
