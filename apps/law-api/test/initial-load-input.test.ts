import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  canonicalRules, canonicalTemplate, emptyCounts, INITIAL_LOAD_OUT_OF_SCOPE, InitialLoadInputError, parseInitialLoadInput, prepareInitialLoad,
  processRegistration, renderInitialLoadSummary, resolveProfileRoles, sameTerms, sampleOf, taskModelTerms, type InitialLoadInput, type InitialLoadReport,
} from '../src/initial-load-input.js';

const example = readFileSync(new URL('../scripts/initial-load.example.json', import.meta.url), 'utf8');
const cnjFor = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const base = (): InitialLoadInput => parseInitialLoadInput(JSON.parse(example));

const problemsOf = (raw: unknown): readonly string[] => {
  try { parseInitialLoadInput(raw); } catch (error) { if (error instanceof InitialLoadInputError) return error.problems; throw error; }
  return [];
};

describe('initial load input (REI-693)', () => {
  it('accepts the committed synthetic example with nothing skipped', () => {
    const input = base();
    expect(input.members).toHaveLength(6);
    expect(prepareInitialLoad(input).skipped).toEqual([]);
    expect(input.processes.map((process) => process.cnj)).toContain(cnjFor('9069301'));
  });

  it('fills absent lists and keeps only the registration fields of a process', () => {
    const input = parseInitialLoadInput({ version: 1, issuer: 'https://cloud.synthetic.test', organizationId: 'org', unitId: 'unit' });
    expect(input).toMatchObject({ members: [], spaces: [], sectors: [], taskModels: [], expeditionTemplates: [], processes: [] });
    expect(processRegistration({ cnj: cnjFor('1'), confidentialityLevel: 0, sector: 'Gabinete', cnjDigits: '1' })).toEqual({ cnj: cnjFor('1'), confidentialityLevel: 0 });
  });

  it('rejects a malformed file with the path and the rule, never the value', () => {
    const problems = problemsOf({
      version: 2, issuer: 'http://insecure.test', organizationId: 'Org Errada', unitId: 'unit', extra: true,
      members: [{ subject: ' 123.456.789-09 ', profiles: 'server' }],
      processes: [{ cnj: 12, confidentialityLevel: 9, sector: 'Secretaria' }],
      spaces: {}, sectors: [{ spaceId: 's', name: 'Cartório', responsible: 1 }],
    });
    expect(problems).toEqual(expect.arrayContaining([
      'extra: campo desconhecido',
      expect.stringMatching(/^version: deve ser um de 1/),
      'issuer: deve ser a URL https do emissor do Fokus Cloud',
      'organizationId: deve ter letras minúsculas, números e hífen',
      'members[0].subject: não pode começar nem terminar com espaço',
      'members[0].profiles: esperado lista, veio texto',
      'processes[0].cnj: esperado texto, veio número',
      'processes[0].confidentialityLevel: deve estar entre 0 e 5',
      expect.stringMatching(/^processes\[0\]\.sector: deve ser um de/),
      'spaces: esperado lista, veio objeto',
      'sectors[0].responsible: esperado texto ou nulo, veio número',
      'sectors[0].deputy: obrigatório',
    ]));
    expect(problems.join('\n')).not.toContain('123.456.789-09');
    expect(problemsOf(null)).toEqual(['raiz: esperado objeto, veio nulo']);
    expect(problemsOf({ version: 1, issuer: 'https://x.test', organizationId: 'o', unitId: 'u', members: [{ subject: '', profiles: [true] }] }))
      .toEqual(['members[0].subject: deve ter de 1 a 255 caracteres', 'members[0].profiles[0]: esperado texto, veio booleano']);
    expect(() => parseInitialLoadInput({})).toThrow(/Arquivo de carga inicial inválido/);
  });

  it('caps the problem list so a broken spreadsheet stays readable', () => {
    const processes = Array.from({ length: 80 }, () => ({ cnj: 1, confidentialityLevel: 0 }));
    expect(problemsOf({ version: 1, issuer: 'https://x.test', organizationId: 'o', unitId: 'u', processes })).toHaveLength(50);
    expect(problemsOf({ version: 1, issuer: 'https://x.test', organizationId: 'o', unitId: 'u', processes: Array.from({ length: 100_001 }, () => 0) }))
      .toEqual(['processes: no máximo 100000 itens']);
  });

  it('skips record by record: invalid CNJ, duplicates, service rules', () => {
    const input = base();
    input.members.push({ subject: 'USR.with.dots', profiles: ['server'] }, { subject: input.members[0]!.subject, profiles: ['server'] },
      { subject: 'USRnoprofile', profiles: [] }, { subject: 'USRtwice', profiles: ['server', 'server'] });
    input.spaces.push({ spaceId: 'Bad Space', code: 'x', name: 'X' }, { ...input.spaces[0]! });
    input.sectors.push({ spaceId: input.spaces[0]!.spaceId, name: 'Secretaria', responsible: 'USRa', deputy: 'USRa' },
      { ...input.sectors[0]!, name: 'CARTORIO' });
    input.taskModels.push({ spaceId: input.spaces[0]!.spaceId, name: 'Zero pontos', points: 0, minimumPriority: 'low', maximumDays: 1 },
      { ...input.taskModels[0]!, name: 'expedir mandado de citacao' });
    input.expeditionTemplates.push({ spaceId: input.spaces[0]!.spaceId, name: 'Só opcional', tasks: [{ title: 'Talvez', dueInDays: 1, entry: 'optional' }] },
      { ...input.expeditionTemplates[0]! });
    input.processes.push({ cnj: '9069301-00.2026.8.05.0001', confidentialityLevel: 0 }, { cnj: input.processes[0]!.cnj.replace(/\D/g, ''), confidentialityLevel: 0 },
      { cnj: cnjFor('9069399'), confidentialityLevel: 0, legalPriorities: ['not_a_priority' as never] });
    const prepared = prepareInitialLoad(input);
    expect(prepared.skipped.map((item) => `${item.ref}:${item.reason}`).sort()).toEqual([
      'expeditionTemplates[2]:invalid_expedition_template', 'expeditionTemplates[3]:duplicate',
      'members[6]:invalid_subject', 'members[7]:duplicate', 'members[8]:no_profile', 'members[9]:duplicate',
      'processes[6]:invalid_cnj', 'processes[7]:duplicate', 'processes[8]:invalid_process',
      'sectors[2]:invalid_sector', 'sectors[3]:duplicate',
      'spaces[1]:invalid_space', 'spaces[2]:duplicate',
      'taskModels[3]:invalid_task_model', 'taskModels[4]:duplicate',
    ].sort());
    expect(prepared.sectors[0]!.value.headTitle).toBe('Diretor de Secretaria');
    expect(prepared.processes[0]!.value.cnjDigits).toBe(input.processes[0]!.cnj.replace(/\D/g, ''));
  });

  it('compares task models and expedition templates in canonical form', () => {
    const terms = taskModelTerms({ points: 3, minimumPriority: 'medium', maximumDays: 10, rules: [{ criterion: 'least_loaded', role: 'server', conditions: {} }] });
    expect(sameTerms(terms, taskModelTerms({ points: 3, minimumPriority: 'medium', maximumDays: 10, overdueDaysPerLevel: 5, rules: [{ criterion: 'least_loaded', role: 'server' }] }))).toBe(true);
    expect(sameTerms(terms, taskModelTerms({ points: 3, minimumPriority: 'high', maximumDays: 10, rules: [{ criterion: 'least_loaded', role: 'server' }] }))).toBe(false);
    expect(canonicalRules([{ criterion: 'user', assigneeSubject: 'a', conditions: { actClasses: ['Mandado'], priorities: ['high'], maxOpenTasks: 3 } }]))
      .toBe(JSON.stringify([{ criterion: 'user', assigneeSubject: 'a', role: null, actClasses: ['Mandado'], priorities: ['high'], maxOpenTasks: 3 }]));
    const legacy = canonicalTemplate([{ title: 'A', dueInDays: 1 }, { title: 'B', dueInDays: 2, entry: 'conditional', question: 1 }], ['Q?']);
    expect(legacy).toBe(canonicalTemplate([{ title: 'A', dueInDays: 1, entry: 'always' }, { title: 'B', dueInDays: 2, entry: 'conditional', conditions: [{ question: 1, answer: 'yes' }] }], ['Q?']));
    expect(canonicalTemplate([{ title: 'B', dueInDays: 2, entry: 'conditional', conditions: [{ question: 1, answer: 'yes' }, { question: 2, answer: 'no', join: 'or' }] }]))
      .toContain('"join":"or"');
    expect(canonicalTemplate([{ title: 'B', dueInDays: 2, entry: 'conditional' }])).toContain('"conditions":[]');
  });

  it('resolves base and custom profiles, and samples without repeating', () => {
    expect(resolveProfileRoles(['lead', 'oficial'], new Map([['oficial', 'server']]))).toEqual(new Map([['lead', 'lead'], ['oficial', 'server']]));
    expect(resolveProfileRoles(['desconhecido'], new Map())).toBeNull();
    const picked = sampleOf([1, 2, 3, 4, 5], 3, (limit) => limit - 1);
    expect(picked).toHaveLength(3);
    expect(new Set(picked).size).toBe(3);
    expect(sampleOf([1, 2], 10, () => 0)).toEqual([1, 2]);
    expect(sampleOf([1, 2], -1, () => 0)).toEqual([]);
  });

  it('prints a summary with counts and positions only', () => {
    const counts = emptyCounts();
    counts.processes = { input: 3, created: 1, kept: 1, updated: 0, skipped: 1 };
    const report: InitialLoadReport = {
      tool: 'fokus-law-initial-load', formatVersion: 1, mode: 'apply', startedAt: '2026-12-15T10:00:00.000Z', finishedAt: '2026-12-15T10:00:01.000Z',
      inputSha256: 'a'.repeat(64), unit: { organizationId: 'tjba', unitId: '1vcrime-ilheus' }, systemPrincipal: 'created', counts,
      skipped: [{ entity: 'processes', ref: 'processes[2]', reason: 'invalid_cnj' }, { entity: 'sectors', ref: 'sectors[0]', reason: 'unknown_user', detail: 'deputy' }],
      warnings: ['processes[1]: já existia com outro grau de sigilo; o do banco foi mantido.'],
      verification: { ok: false, counts: [{ entity: 'processes', expected: 2, found: 1, ok: false }],
        sample: [{ entity: 'processes', ref: 'processes[0]', ok: false, problem: 'grau de sigilo diferente' }, { entity: 'processes', ref: 'processes[1]', ok: true }] },
      outOfScope: INITIAL_LOAD_OUT_OF_SCOPE,
    };
    const text = renderInitialLoadSummary(report);
    expect(text).toContain('processes[2]: invalid_cnj');
    expect(text).toContain('sectors[0]: unknown_user - pessoa sem lotação ativa na unidade e fora da lista de pessoas do arquivo (deputy)');
    expect(text).toContain('Verificação: FALHOU');
    expect(text).toContain('esperado 2, encontrado 1  <- diferente');
    expect(text).toContain('2 registro(s), 1 com problema');
    expect(text).toMatch(/Processos\s+3\s+1\s+1\s+0\s+1/);
    expect(renderInitialLoadSummary({ ...report, mode: 'dry-run', verification: null, skipped: [], warnings: [] }))
      .toContain('não se aplica ao ensaio');
  });
});
