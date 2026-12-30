import { describe, expect, it } from 'vitest';
import { LAW_PROCESS_PERSON_ROLES } from '@fokus/contracts';
import { comparableName, formerDefendantsNotLinked, reusAddonRequired } from '../src/process-people.js';

const former = (id: string, fullName: string) => ({ id, fullName, cpfLast4: null, alternativeId: 'RG', createdAt: '2026-12-01T00:00:00.000Z' });
const linked = (fullName: string, role: 'defendant' | 'victim') => ({ personId: fullName, fullName, nature: 'natural' as const, role, hasTaxId: true, provisionalId: null, createdAt: '2026-12-01T00:00:00.000Z' });

describe('pessoas do processo (REI-707)', () => {
  it('tem os nove papéis decididos e o de autor, do processo cível', () => {
    expect(LAW_PROCESS_PERSON_ROLES).toHaveLength(10);
    expect(new Set(LAW_PROCESS_PERSON_ROLES).size).toBe(10);
  });
  it('compara nomes sem acento, caixa nem espaços repetidos', () => {
    expect(comparableName('  JOSÉ   da  Silva ')).toBe('jose da silva');
  });
  it('não repete o réu antigo que já foi vinculado de novo como réu, mas mantém quem tem outro papel', () => {
    const olds = [former('1', 'José da Silva'), former('2', 'Maria Souza')];
    expect(formerDefendantsNotLinked(olds, [linked('JOSE DA SILVA', 'defendant')]).map((item) => item.id)).toEqual(['2']);
    expect(formerDefendantsNotLinked(olds, [linked('José da Silva', 'victim')]).map((item) => item.id)).toEqual(['1', '2']);
  });
  it('só exige o adicional Réus quando LAW_REUS_ADDON_REQUIRED=1', () => {
    expect(reusAddonRequired({} as NodeJS.ProcessEnv)).toBe(false);
    expect(reusAddonRequired({ LAW_REUS_ADDON_REQUIRED: '1' } as unknown as NodeJS.ProcessEnv)).toBe(true);
  });
});
