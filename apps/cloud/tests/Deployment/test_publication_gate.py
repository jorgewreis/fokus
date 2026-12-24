"""Synthetic GitHub responses only. Never contacts GitHub, SSH or production."""
import contextlib
import io
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'deploy'))
import publication_gate as gate


def deploy_workflow():
    """No monorepo, o arquivo em uso; no ensaio isolado, que só recebe o app, a fonte revisada dele."""
    promoted = ROOT.parent.parent / '.github/workflows/cloud-deploy.yml'
    return (promoted if promoted.is_file() else ROOT / '.github/workflows/deploy.yml').read_text()


SHA = 'a' * 40
ENV = dict(EXPECTED_CANDIDATE=SHA, GITHUB_SHA=SHA, GITHUB_WORKFLOW_SHA=SHA,
           GITHUB_EVENT_NAME='push', GITHUB_REF='refs/heads/main',
           GITHUB_REPOSITORY='fixture/repository', GITHUB_REPOSITORY_ID='123',
           GITHUB_RUN_ID='987', GITHUB_RUN_ATTEMPT='2', GH_TOKEN='synthetic-token')


class FakeAPI:
    def __init__(self, sha=SHA):
        self.sha = sha
        self.reads = 0

    def main_sha(self):
        self.reads += 1
        return self.sha


class PublicationProof(unittest.TestCase):
    def test_push_and_manual_dispatch_bind_candidate_to_same_main_sha(self):
        for event in ('push', 'workflow_dispatch'):
            env = {**ENV, 'GITHUB_EVENT_NAME': event}
            ctx = gate.context(env, SHA)
            api = FakeAPI()
            self.assertEqual(gate.verify(ctx, api), (987, 2))
            self.assertEqual(api.reads, 1)

    def test_stale_main_ref_fails_closed(self):
        with self.assertRaises(gate.GateError):
            gate.verify(gate.context(ENV, SHA), FakeAPI('b' * 40))

    def test_wrong_event_branch_sha_or_repository_fails_before_api_read(self):
        mutations = (
            ('GITHUB_EVENT_NAME', 'pull_request'),
            ('GITHUB_REF', 'refs/heads/candidate'),
            ('EXPECTED_CANDIDATE', ''),
            ('EXPECTED_CANDIDATE', 'A' * 40),
            ('GITHUB_SHA', 'b' * 40),
            ('GITHUB_WORKFLOW_SHA', 'b' * 40),
            ('GITHUB_REPOSITORY', '../invalid'),
        )
        for key, value in mutations:
            with self.subTest(key=key, value=value):
                with self.assertRaises(gate.GateError):
                    gate.context({**ENV, key: value}, SHA)
        with self.assertRaises(gate.GateError):
            gate.context(ENV, 'b' * 40)

    def test_concurrency_keeps_pr_isolation_and_serializes_prod_pushes(self):
        source = deploy_workflow()
        group = source.split('concurrency:\n')[1].split('jobs:\n')[0]
        self.assertIn("github.event_name == 'pull_request'", group)
        self.assertIn("github.event_name == 'workflow_dispatch'", group)
        self.assertIn("'production-deploy'", group)

    def test_deploy_waits_for_same_run_application_and_isolated_release_validation(self):
        source = deploy_workflow()
        self.assertIn('isolated-release-validation:', source)
        self.assertRegex(source, r'uses: \./\.github/workflows/(cloud-)?security-homologation\.yml\n')
        deploy = source.split('  deploy:\n')[1]
        self.assertIn('needs: [validate, classify, isolated-release-validation]', deploy)
        self.assertIn("needs.isolated-release-validation.result == 'success'", deploy)
        self.assertIn('EXPECTED_CANDIDATE: ${{ inputs.candidate_sha || github.sha }}', deploy)
        self.assertNotIn('continue-on-error', deploy)
        self.assertEqual(deploy.count('always()'), 2)
        # Nenhum segredo de conexão antes do portão; o túnel só sobe depois dele e sempre é encerrado.
        before, after = deploy.split('      - name: Require exact main revision and latest successful Linux validation\n')
        self.assertNotIn('secrets.', before)
        local, rest = after.split('      - name: Reach the server through WireGuard\n')
        self.assertNotIn('secrets.DEPLOY_SSH', local)
        self.assertIn('WG_CLIENT_PRIVATE_KEY: ${{ secrets.WG_CLIENT_PRIVATE_KEY }}', rest)
        self.assertIn('if: ${{ always() }}', deploy.split('- name: Tear down WireGuard')[1])

    def test_entry_point_refuses_without_exact_main_and_github_confirmation(self):
        with patch.dict(os.environ, ENV, clear=True), \
             patch.object(gate.subprocess, 'check_output', return_value=SHA), \
             patch.object(gate, 'GitHub', return_value=FakeAPI('b' * 40)):
            output = io.StringIO()
            with contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
                self.assertEqual(gate.main(), 1)
            self.assertNotIn('synthetic-token', output.getvalue())

    def test_github_transport_is_get_only_fixed_origin_and_rejects_redirects(self):
        ctx = gate.context(ENV, SHA)
        client = gate.GitHub(ctx, 'synthetic-token')
        self.assertEqual(client.url, 'https://api.github.com/repos/fixture/repository/git/ref/heads/main')
        self.assertEqual(client.token, 'synthetic-token')
        self.assertFalse(any(name for name in dir(client) if name.lower().startswith(('post', 'put', 'delete'))))


if __name__ == '__main__':
    unittest.main()
