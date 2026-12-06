import assert from 'node:assert/strict';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const rootPackage = readJson(join(root, 'package.json'));
const workspaces = rootPackage.workspaces;

describe('monorepo workspace graph', () => {
  it('declares only workspaces that exist and have a package.json', () => {
    assert.ok(workspaces.length >= 7, 'expected the Fokus Law workspaces to be declared');
    for (const dir of workspaces) {
      assert.ok(existsSync(join(root, dir, 'package.json')), `${dir} has no package.json`);
    }
  });

  it('gives every workspace a scoped name and a unique name', () => {
    const names = workspaces.map((dir) => readJson(join(root, dir, 'package.json')).name);
    for (const name of names) {
      assert.match(name, /^@fokus\//, `${name} is outside the @fokus scope`);
    }
    assert.equal(new Set(names).size, names.length, 'duplicated workspace name');
  });

  it('links every workspace in node_modules to its own directory', () => {
    for (const dir of workspaces) {
      const { name } = readJson(join(root, dir, 'package.json'));
      const link = join(root, 'node_modules', name);
      assert.ok(existsSync(link), `${name} is not installed in node_modules`);
      assert.ok(lstatSync(link).isSymbolicLink(), `${name} is not a workspace link`);
      assert.equal(realpathSync(link), realpathSync(join(root, dir)), `${name} points to the wrong directory`);
    }
  });

  it('keeps the reserved workspace free of runtime code until it is used', () => {
    const reserved = readJson(join(root, 'packages/workspace/package.json'));
    assert.equal(reserved.name, '@fokus/workspace');
    assert.equal(existsSync(join(root, 'packages/workspace/src')), false,
      'packages/workspace/src exists; add its tests before relying on it');
  });
});
