import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// O componente é TSX e o tsconfig do Next mantém `jsx: preserve`, então este guarda lê a fonte; a renderização real do
// iframe (origem, título, sandbox em vigor) é coberta pelos testes ponta a ponta do círculo "Antigo".
const source = readFileSync(join(import.meta.dirname, 'legacy-frame.tsx'), 'utf8');

describe('tela antiga embutida', () => {
  it('declara um sandbox que não deixa a tela do site antigo tomar a janela sozinha (REI-688)', () => {
    const sandbox = /<iframe[\s\S]*?\ssandbox="([^"]*)"/.exec(source)?.[1]?.split(' ') ?? [];
    expect(sandbox).toEqual(expect.arrayContaining(['allow-scripts', 'allow-same-origin', 'allow-forms', 'allow-popups', 'allow-popups-to-escape-sandbox', 'allow-downloads', 'allow-top-navigation-by-user-activation']));
    expect(sandbox).not.toContain('allow-top-navigation');
    expect(source).toContain('referrerPolicy="strict-origin-when-cross-origin"');
  });

  it('não repete o endereço do site antigo: vem só de legacyOrigin', () => {
    expect(source).not.toMatch(/ios1vcrime\.com\.br/);
    expect(source).toContain("import { legacyFrameUrl, legacyOrigin } from '../legacy'");
  });
});
