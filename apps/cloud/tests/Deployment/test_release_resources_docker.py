"""REI-174: prova mínima com Docker real, opt-in (RELEASE_RESOURCES_DOCKER_PROOF=1).

Só usa ``alpine:latest`` já presente localmente (``--pull=never``), sem portas, sem
montagens do host e sem rede externa. Os recursos têm o prefixo ``rei174-`` e os
rótulos da execução; a limpeza de emergência (mesmo em falha) filtra pelo rótulo do
UUID de cada execução criada aqui e nunca toca recursos preexistentes.
"""
import json
import os
import pathlib
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import release_resources as rr  # noqa: E402

PROOF_ENV = 'RELEASE_RESOURCES_DOCKER_PROOF'
IMAGE = 'alpine:latest'
PREFIX = 'rei174-'


@unittest.skipUnless(os.environ.get(PROOF_ENV) == '1', 'prova com Docker real é opt-in: ' + PROOF_ENV + '=1')
class RealDockerCoordinatedFinalization(unittest.TestCase):
    def setUp(self):
        self.docker = rr.Docker(timeout=60)
        if self.docker.call('image', 'inspect', IMAGE).returncode:
            self.skipTest(IMAGE + ' ausente localmente; a prova não faz pull')
        self.temp = tempfile.TemporaryDirectory(prefix='rei174-proof-')
        self.addCleanup(self.temp.cleanup)
        self.messages = []

    def inventory(self):
        containers = {}
        for line in self.docker.lines('ps', '-a', '--no-trunc', '--format', '{{.ID}} {{.Names}} {{.State}}'):
            identity, name, state = line.split(' ', 2)
            containers[identity] = (name, state)
        volumes = set(self.docker.lines('volume', 'ls', '--format', '{{.Name}}'))
        networks = dict(x.split(' ', 1) for x in self.docker.lines('network', 'ls', '--no-trunc', '--format', '{{.ID}} {{.Name}}'))
        return {'containers': containers, 'volumes': volumes, 'networks': networks}

    def mine(self, inventory):
        return ([n for n, _ in inventory['containers'].values() if n.startswith(PREFIX)]
                + [v for v in inventory['volumes'] if v.startswith(PREFIX)]
                + [n for n in inventory['networks'].values() if n.startswith(PREFIX)])

    def purge(self, run_id):
        """Limpeza de emergência só por rótulo desta execução e prefixo rei174-."""
        selector = 'label=' + rr.LABEL_RUN + '=' + run_id
        for line in self.docker.lines('ps', '-a', '--no-trunc', '--filter', selector, '--format', '{{.ID}} {{.Names}}'):
            identity, name = line.split(' ', 1)
            if name.startswith(PREFIX):
                self.docker.call('rm', '-f', identity)
        for name in self.docker.lines('volume', 'ls', '--filter', selector, '--format', '{{.Name}}'):
            if name.startswith(PREFIX):
                self.docker.call('volume', 'rm', name)
        for line in self.docker.lines('network', 'ls', '--no-trunc', '--filter', selector, '--format', '{{.ID}} {{.Name}}'):
            identity, name = line.split(' ', 1)
            if name.startswith(PREFIX):
                self.docker.call('network', 'rm', identity)

    def start_run(self, name, role, consumes=()):
        report = pathlib.Path(self.temp.name) / name
        report.mkdir()
        ledger = rr.Ledger.start(report, rr.new_run_id(), role, 'gate.json', ['gate.json', 'commands.json', 'evidence'], consumes)
        self.addCleanup(self.purge, ledger.run_id)
        return report, ledger, PREFIX + ledger.run_id[:12]

    def own(self, ledger, kind, name, *argv):
        labels = rr.label_args(ledger.run_id, ledger.role)
        command = {'volume': ['volume', 'create', *labels, name],
                   'network': ['network', 'create', '--internal', *labels, name],
                   'container': ['run', '-d', '--pull=never', '--name', name, *labels, *argv]}[kind]
        return rr.create_resource(ledger, self.docker, kind, name, lambda: self.docker.call(*command).returncode)

    def succeed(self, report, ledger, commands):
        (report / 'gate.json').write_text(json.dumps({'passed': True, 'run_id': ledger.run_id}))
        (report / 'commands.json').write_text(json.dumps(commands))
        (report / 'evidence').mkdir()
        (report / 'evidence' / 'proof.txt').write_text('prova sintética')
        ledger.record_outcome('passed')

    def test_refuses_while_consumer_holds_volume_then_removes_after_coordination(self):
        before = self.inventory()
        self.assertEqual(self.mine(before), [], 'recursos rei174- preexistentes; abortando sem tocar em nada')
        preserved = {k: v for k, v in before['containers'].items() if v[0].startswith(('immich', 'seafile'))}

        producer_report, producer, ptag = self.start_run('producer', 'backend')
        volume = ptag + '-files'
        self.own(producer, 'volume', volume)
        network = ptag + '-internal'
        self.own(producer, 'network', network)
        writer = ptag + '-writer'
        self.own(producer, 'container', writer, '--network', network, '--mount', 'type=volume,src=' + volume + ',dst=/work',
                 IMAGE, 'sh', '-c', 'echo evidencia > /work/evidence.txt')
        self.assertEqual(self.docker.checked('wait', writer).strip(), '0')
        self.succeed(producer_report, producer, [{'name': 'writer', 'exit_code': 0}])

        consumer_report, consumer, ctag = self.start_run('consumer', 'host-browser', [{'run_id': producer.run_id, 'volume': volume}])
        reader = ctag + '-reader'
        self.own(consumer, 'container', reader, '--network', 'none', '--mount', 'type=volume,src=' + volume + ',dst=/input,readonly',
                 IMAGE, 'sleep', '600')

        # 1) Produtor sozinho: o consumidor ativo segura o volume; nada é removido.
        alone = rr.finalize(producer_report, docker=self.docker, out=self.messages.append)
        self.assertEqual(alone['decision'], 'retained')
        self.assertIn('volume-in-use: ' + volume, ' '.join(alone['reasons']))
        self.assertEqual(alone['removed'], [])
        for kind, name in [('volume', volume), ('network', network), ('container', writer)]:
            self.assertIsNotNone(self.docker.inspect(kind, name), name)

        # 2) Cadeia com o consumidor ainda ativo e sem desfecho: ambos retidos.
        early = rr.finalize_chain([consumer_report, producer_report], docker=self.docker, out=self.messages.append)
        self.assertEqual([x['decision'] for x in early], ['retained', 'retained'])
        self.assertIn('container-active: ' + reader, early[0]['reasons'])
        self.assertIsNotNone(self.docker.inspect('container', reader))

        # 3) O consumidor para (como o harness faz no finally) e conclui com sucesso.
        self.docker.checked('stop', '-t', '2', reader)
        self.succeed(consumer_report, consumer, [{'name': 'reader', 'exit_code': 0}])
        final = rr.finalize_chain([consumer_report, producer_report], docker=self.docker, out=self.messages.append)
        self.assertEqual([x['decision'] for x in final], ['removed', 'removed'], [x['reasons'] for x in final])
        self.assertEqual(final[0]['removed'], [reader])
        self.assertEqual(sorted(final[1]['removed']), sorted([writer, volume, network]))
        self.assertTrue((producer_report / rr.EVIDENCE / producer.run_id / 'evidence-sha256.json').is_file())

        after = self.inventory()
        self.assertEqual(self.mine(after), [])
        for identity, (name, state) in preserved.items():
            self.assertEqual(after['containers'].get(identity), (name, state), name)
        vanished = (set(before['containers']) - set(after['containers'])) | (before['volumes'] - after['volumes'])
        print('\nINVENTARIO antes: %d contêineres, %d volumes, %d redes; depois: %d, %d, %d; rei174- depois: %s; '
              'Immich/Seafile preservados: %d; preexistentes ausentes depois (de outras sessões): %s'
              % (len(before['containers']), len(before['volumes']), len(before['networks']), len(after['containers']),
                 len(after['volumes']), len(after['networks']), self.mine(after), len(preserved), sorted(vanished)))
        print('\n'.join(self.messages))


if __name__ == '__main__':
    unittest.main(verbosity=2)
