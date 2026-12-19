"""Fail-closed identity check for automatic Cloud production publication.

The workflow itself waits for application CI and the reusable isolated Linux
release validation on the exact push SHA before this read-only branch check.
"""
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request

SHA = re.compile(r'[0-9a-f]{40}')
REPOSITORY = re.compile(r'[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.-]*')


class GateError(RuntimeError):
    pass


def require(condition, message):
    if not condition:
        raise GateError(message)


class Context:
    def __init__(self, repository, sha):
        self.repository = repository
        self.sha = sha


def context(environment, checkout_sha):
    require(environment.get('GITHUB_EVENT_NAME') in ('push', 'workflow_dispatch'),
            'Automatic push or manual dispatch required')
    require(environment.get('GITHUB_REF') == 'refs/heads/main', 'Main ref required')
    candidate = environment.get('EXPECTED_CANDIDATE', '')
    require(bool(SHA.fullmatch(candidate)), 'Full lowercase candidate SHA required')
    require(candidate == environment.get('GITHUB_SHA') == environment.get('GITHUB_WORKFLOW_SHA')
            == checkout_sha, 'Candidate, workflow and checkout revisions must match')
    repository = environment.get('GITHUB_REPOSITORY', '')
    require(bool(REPOSITORY.fullmatch(repository)), 'Invalid repository identity')
    return Context(repository, candidate)


class GitHub:
    """Read-only GitHub lookup with a fixed API origin and no redirects."""
    def __init__(self, ctx, token):
        require(isinstance(token, str) and bool(token.strip()), 'GitHub read token required')
        self.url = f'https://api.github.com/repos/{ctx.repository}/git/ref/heads/main'
        self.token = token
        self.opener = urllib.request.build_opener(_NoRedirect())

    def main_sha(self):
        request = urllib.request.Request(self.url, headers={
            'Accept': 'application/vnd.github+json',
            'Authorization': 'Bearer ' + self.token,
            'X-GitHub-Api-Version': '2022-11-28',
        }, method='GET')
        try:
            with self.opener.open(request, timeout=20) as response:
                require(response.status == 200, 'Unexpected GitHub response status')
                require(response.headers.get_content_type() == 'application/json', 'Non-JSON GitHub response')
                data = response.read(64 * 1024 + 1)
                require(len(data) <= 64 * 1024, 'Oversized GitHub response')
            result = json.loads(data)
            require(isinstance(result, dict), 'Expected GitHub response object')
            return result.get('object', {}).get('sha') if result.get('ref') == 'refs/heads/main' else None
        except (urllib.error.URLError, OSError, TimeoutError, ValueError, UnicodeError):
            raise GateError('GitHub main ref could not be verified; no deployment permitted') from None


def verify(ctx, api):
    require(api.main_sha() == ctx.sha, 'Current main differs from the validated deployment revision')
    return ctx.sha


def main():
    try:
        checkout = subprocess.check_output(['git', 'rev-parse', '--verify', 'HEAD'],
                                           text=True, stderr=subprocess.DEVNULL).strip()
        ctx = context(os.environ, checkout)
        verify(ctx, GitHub(ctx, os.environ.get('GH_TOKEN', '')))
    except (GateError, OSError, subprocess.SubprocessError) as error:
        message = str(error) if isinstance(error, GateError) else 'Local revision could not be verified'
        print('Publication gate refused deployment: ' + message, file=sys.stderr)
        return 1
    print(f'Publication gate passed for exact main revision {ctx.sha}.')
    return 0


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        return None


if __name__ == '__main__':
    sys.exit(main())
