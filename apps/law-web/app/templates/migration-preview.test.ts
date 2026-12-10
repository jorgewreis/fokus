import { describe, expect, it } from 'vitest';
import { migrationChangesAnything, previewMigration } from './migration-preview';

const expedition = { id: 'e', processCnj: '0000832-36.1997.8.19.0001', version: 1, tasks: [
  { position: 1, title: 'Intimar', dueInDays: 5, done: true }, { position: 2, title: 'Certificar', dueInDays: 2, done: false },
  { position: 4, title: 'Extra', dueInDays: 1, done: false },
] };

describe('migration preview', () => {
  it('follows the server rule by position', () => {
    const changes = previewMigration(expedition, [
      { position: 1, title: 'Intimar', dueInDays: 7 }, { position: 2, title: 'Publicar', dueInDays: 3 },
      { position: 3, title: 'Arquivar', dueInDays: 2 }, { position: 5, title: 'Opcional', dueInDays: 2, entry: 'optional' },
    ]);
    expect(changes.map((change) => change.kind)).toEqual(['preserved', 'updated', 'added', 'kept', 'skipped']);
    expect(changes[0]).toMatchObject({ dueInDays: 5 });
    expect(migrationChangesAnything(changes)).toBe(true);
  });
  it('reports nothing to do when the open tasks already match', () => {
    const changes = previewMigration({ ...expedition, tasks: [{ position: 1, title: 'A', dueInDays: 1, done: false }] }, [{ position: 1, title: 'A', dueInDays: 1 }]);
    expect(changes.map((change) => change.kind)).toEqual(['unchanged']);
    expect(migrationChangesAnything(changes)).toBe(false);
  });
});
