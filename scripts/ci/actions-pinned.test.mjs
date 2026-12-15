import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

// Etapa 5 (REI-777): uma tag de action pode ser movida para outro código; o SHA de commit não.
// O comentário com a versão exata deixa o Dependabot atualizar o SHA e a versão juntos.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const folder = join(root, '.github', 'workflows');
// Os cloud-* são gerados de apps/cloud/.github/workflows e têm o texto travado pelos testes de
// contrato de publicação do Cloud: a fixação deles fica para uma mudança revisada à parte.
const files = readdirSync(folder).filter((name) => /\.ya?ml$/.test(name) && !name.startsWith('cloud-'));
const uses = files.flatMap((name) => readFileSync(join(folder, name), 'utf8').split(/\r?\n/)
  .map((line, index) => ({ where: `${name}:${index + 1}`, line: line.trim() }))
  .filter(({ line }) => /^(-\s*)?uses:/.test(line)));

describe('actions dos workflows', () => {
  it('encontra os workflows', () => assert.ok(uses.length > 20, 'nenhum uses: encontrado'));

  it('fixa cada action externa pelo SHA completo, com a versão no comentário', () => {
    const loose = uses
      .filter(({ line }) => !/uses:\s*\.\//.test(line))
      .filter(({ line }) => !/uses:\s*[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v?\d+\.\d+\.\d+$/.test(line));
    assert.deepEqual(loose.map(({ where, line }) => `${where} ${line}`), []);
  });
});
