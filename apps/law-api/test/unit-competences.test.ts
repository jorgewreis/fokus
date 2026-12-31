import type { LawSession } from '@fokus/auth';
import { LAW_CLASS_COMPETENCES, LAW_COMPETENCE_CODES, LAW_COMPETENCES, LAW_CONTROL_LIST_TEMPLATES, LAW_DEADLINE_RULES, LAW_LEGAL_PRIORITY_CODES, LAW_MATTER_ROLES, LAW_MODULE_MANIFEST, LAW_PROCESS_PERSON_ROLES, LAW_ROLE_CATALOG, LAW_TEMPLATE_STAGES, LAW_TEMPLATE_SUGGESTIONS, lawSuggestionCovered, lawTemplateSuggestions, lawCompetenceForClass, lawCompetenceOffers, lawProfileMayHold, lawRoleLabel, lawRoleLabelsForClass, lawControlReportColumnLabels, lawProcessMatter, type LawCompetenceCode, type LawRoleCode } from '@fokus/contracts';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { validateExpeditionTemplateInput } from '../src/expeditions.js';
import { activeCompetences, readUnitCompetences, registerUnitCompetenceRoutes } from '../src/unit-competences.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const session = { issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: 0, authenticatedAt: 0, mfaVerifiedAt: 0,
  mfaMethods: ['totp'], tenant: { organizationId: 'org', unitId: 'unit' } } as LawSession;
const since = new Date('2026-12-29T21:00:00.000Z');
const rows = [{ code: 'criminal', status: 'active', since }, { code: 'juizado_criminal', status: 'removed', since }, { code: 'codigo_futuro', status: 'active', since }];

describe('catálogo de competências', () => {
  it('só cita recurso, lista e prioridade que existem', () => {
    const known = {
      features: LAW_MODULE_MANIFEST.flatMap((entry) => (entry.features ?? []).map((feature) => feature.key)), controlLists: LAW_CONTROL_LIST_TEMPLATES.map((entry) => entry.key),
      legalPriorities: LAW_LEGAL_PRIORITY_CODES,
    } as Record<'features' | 'controlLists' | 'legalPriorities', readonly string[]>;
    for (const entry of LAW_COMPETENCES) {
      for (const kind of ['features', 'controlLists', 'legalPriorities'] as const) expect(entry[kind].filter((item) => !known[kind].includes(item)), `${entry.code} ${kind}`).toEqual([]);
      expect(LAW_DEADLINE_RULES, entry.code).toContain(entry.deadlineRule);
      expect(entry.deadlineBasis, entry.code).not.toBe('');
    }
    expect(new Set(LAW_COMPETENCES.map((entry) => entry.code)).size).toBe(LAW_COMPETENCES.length);
  });

  it('toda competência importável traz sugestões de expedição que a API aceita', () => {
    for (const entry of LAW_COMPETENCES.filter((item) => item.stage === 'available')) expect(lawTemplateSuggestions([entry.code]).length, entry.code).toBeGreaterThan(0);
    expect(new Set(LAW_TEMPLATE_SUGGESTIONS.map((item) => item.key)).size).toBe(LAW_TEMPLATE_SUGGESTIONS.length);
    expect(new Set(LAW_TEMPLATE_SUGGESTIONS.map((item) => item.stage))).toEqual(new Set(Object.keys(LAW_TEMPLATE_STAGES)));
    for (const { key, name, note, tasks, questions } of LAW_TEMPLATE_SUGGESTIONS) {
      // A nota cita a norma; onde a lei nada fixa, diz isso.
      expect(note, key).toMatch(/art\.|arts\.|A lei não fixa/);
      expect(key).toMatch(/^[a-z0-9_]{3,60}$/);
      expect(() => validateExpeditionTemplateInput({ name, tasks, questions, suggestion: key })).not.toThrow();
    }
  });

  it('a vara que já tem o modelo, com o nome dela, não recebe a sugestão', () => {
    const [edital] = LAW_TEMPLATE_SUGGESTIONS.filter((item) => item.key === 'criminal_edital');
    expect([['Publicar Edital '], ['PUBLICAÇÃO DE EDITAL'], ['Edital'], []].map((names) => lawSuggestionCovered(edital!, names))).toEqual([true, true, false, false]);
    // Os oito modelos da 1ª Vara cobrem as oito sugestões que saíram deles: só o que falta do rito é oferecido.
    const own = ['Audiência de Custódia', 'Baixa Cedep', 'Carta Expedida', 'Carta Recebida', 'Concessão de Medidas Protetivas', 'Condenação TRE', 'Intimação Sentença', 'Publicar Edital'];
    const covered = lawTemplateSuggestions(['criminal']).filter((item) => lawSuggestionCovered(item, own)).map((item) => item.key);
    expect(covered.sort()).toEqual(['criminal_baixa', 'criminal_carta_expedida', 'criminal_carta_recebida', 'criminal_condenacao', 'criminal_custodia', 'criminal_edital', 'criminal_protetivas', 'criminal_sentenca']);
  });

  it('o prazo do Juizado Especial Criminal corre em dias corridos, e o do cível em dias úteis', () => {
    const rule = (code: string) => LAW_COMPETENCES.find((entry) => entry.code === code)!.deadlineRule;
    expect([rule('juizado_criminal'), rule('juizado_civel')]).toEqual(['CPP_798', 'CPC_219']);
  });

  it('oferece o genérico a todos e o próprio só a quem importou a competência', () => {
    expect(lawCompetenceOffers('features', 'processos.prescricao', ['civel'])).toBe(false);
    expect(lawCompetenceOffers('features', 'processos.prescricao', ['civel', 'juizado_criminal'])).toBe(true);
    expect(lawCompetenceOffers('controlLists', 'custody', ['juizado_criminal'])).toBe(false);
    expect(lawCompetenceOffers('features', 'processos.parados', [])).toBe(true);
    expect(lawCompetenceOffers('legalPriorities', 'elderly', [])).toBe(true);
    const lists = (...active: LawCompetenceCode[]) => LAW_CONTROL_LIST_TEMPLATES.map((item) => item.key).filter((key) => lawCompetenceOffers('controlLists', key, active));
    expect(lists('juizado_civel')).toEqual(['agreements']);
    expect(lists('civel')).toEqual(['stayed', 'unsecured']);
    expect(lists('juri')).toEqual(['custody', 'monitoring', 'attendance', 'absent', 'jury']);
    expect(lists('execucao_penal')).toEqual(['monitoring', 'benefits', 'serving']);
    expect(lists('familia')).toEqual(['stayed', 'unsecured', 'alimony_arrest', 'guardianship', 'estate']);
    expect(lists('fazenda_publica')).toEqual(['stayed', 'tax_stayed', 'payment_orders']);
    expect(lists('juizado_fazenda')).toEqual(['agreements', 'payment_orders']);
    expect(lists('infancia')).toEqual(['sheltered', 'provisional_internment', 'youth_measures', 'adoption_stage']);
    expect(lists('juri', 'execucao_penal')).toEqual(['custody', 'monitoring', 'attendance', 'absent', 'jury', 'benefits', 'serving']);
    // A unidade criminal de hoje continua com tudo o que tem.
    expect(lists('criminal')).toEqual(['custody', 'monitoring', 'protective', 'settlement', 'suspension', 'attendance', 'absent']);
    for (const kind of ['features', 'legalPriorities'] as const) {
      for (const item of LAW_COMPETENCES.flatMap((entry) => [...entry[kind]])) expect(lawCompetenceOffers(kind, item, ['criminal']), item).toBe(true);
    }
  });
});

describe('nome do papel pela classe', () => {
  const names = (chain: number[]) => { const labels = lawRoleLabelsForClass(chain); return [labels.defendant, labels.victim]; };
  it('cada classe chama a parte pelo nome dela, e sem classe conhecida valem os nomes comuns', () => {
    expect(names([279, 277, 268])).toEqual(['Investigado', 'Vítima']);
    const inquiry = lawRoleLabelsForClass([279, 277, 268]);
    expect([lawRoleLabel(inquiry, 'defendant', true), lawRoleLabel(inquiry, 'defendant', false), lawRoleLabel(inquiry, 'victim', true)]).toEqual(['Indiciado', 'Investigado', 'Vítima']);
    // O indiciamento registrado não aparece na ação penal: ali a pessoa é ré.
    expect(lawRoleLabel(lawRoleLabelsForClass([283, 281, 268]), 'defendant', true)).toBe('Réu');
    expect(names([280, 277, 268])).toEqual(['Flagranteado', 'Vítima']);
    expect(names([278, 277, 268])).toEqual(['Autor do fato', 'Vítima']);
    expect(names([1733, 277, 268])).toEqual(['Investigado', 'Vítima']);
    expect(names([1268, 308, 268])).toEqual(['Requerido', 'Requerente']);
    expect(names([386, 385, 268])).toEqual(['Apenado', 'Vítima']);
    expect(names([283, 281, 268])).toEqual(['Réu', 'Vítima']);
    expect(names([])).toEqual(['Réu', 'Vítima']);
    expect(lawRoleLabelsForClass([], 'execucao_penal').defendant).toBe('Apenado');
    const civil = (chain: number[], competence: 'juizado_civel' | null = null) => { const labels = lawRoleLabelsForClass(chain, competence); return [labels.claimant, labels.defendant, labels.defense_lawyer]; };
    expect(civil([7, 2])).toEqual(['Autor', 'Réu', 'Advogado']);
    expect(civil([], 'juizado_civel')).toEqual(['Autor', 'Réu', 'Advogado']);
    expect(civil([156, 155, 2])).toEqual(['Exequente', 'Executado', 'Advogado']);
    expect(civil([12154, 2])).toEqual(['Exequente', 'Executado', 'Advogado']);
    expect(civil([172, 169, 2])).toEqual(['Embargante', 'Embargado', 'Advogado']);
    expect(civil([58, 2])).toEqual(['Requerente', 'Interditando', 'Advogado']);
    expect(civil([39, 27, 2])).toEqual(['Inventariante', 'Inventariado', 'Advogado']);
    expect(civil([120, 2])).toEqual(['Impetrante', 'Impetrado', 'Advogado']);
    // Infância e Juventude: na apuração de ato infracional responde o adolescente; nas seções cível e administrativa, o requerido.
    expect(names([1464, 1459, 547])).toEqual(['Adolescente', 'Vítima']);
    expect(lawRoleLabelsForClass([], 'infancia').defendant).toBe('Adolescente');
    expect([civil([1386, 1385, 547]), civil([15195, 547])]).toEqual([['Requerente', 'Requerido', 'Advogado'], ['Requerente', 'Requerido', 'Advogado']]);
    expect(names([288, 268])).toEqual(['Querelado', 'Querelante']);
    expect(Object.keys(lawRoleLabelsForClass([280])).sort()).toEqual([...LAW_PROCESS_PERSON_ROLES].sort());
  });
});

describe('matéria do processo', () => {
  it('a classe decide; sem ela, a competência; sem as duas, criminal', () => {
    expect([lawProcessMatter([283, 281, 268], 'juizado_civel'), lawProcessMatter([7, 2], 'criminal'), lawProcessMatter([], 'juizado_civel'), lawProcessMatter([], 'infancia'), lawProcessMatter([], null)])
      .toEqual(['criminal', 'civil', 'civil', 'youth', 'criminal']);
    expect([[1464, 1459, 547], [1386, 1385, 547], [15195, 547], [268]].map((chain) => lawProcessMatter(chain, 'infancia'))).toEqual(['youth', 'civil', 'civil', 'criminal']);
  });
  it('não há vítima no cível nem autor no criminal', () => {
    expect(LAW_MATTER_ROLES.criminal).toEqual(LAW_PROCESS_PERSON_ROLES.filter((role) => role !== 'claimant'));
    expect(LAW_PROCESS_PERSON_ROLES.filter((role) => !LAW_MATTER_ROLES.youth.includes(role))).toEqual(['private_prosecutor', 'claimant']);
    expect(LAW_PROCESS_PERSON_ROLES.filter((role) => !LAW_MATTER_ROLES.civil.includes(role))).toEqual(['victim', 'private_prosecutor']);
  });
  it('a relação troca o nome da coluna só na unidade toda cível', () => {
    const column = (...active: LawCompetenceCode[]) => lawControlReportColumnLabels(active).victim.split(':')[0];
    expect([column(), column('criminal'), column('juizado_criminal', 'juizado_civel'), column('juizado_civel')]).toEqual(['Vítima', 'Vítima', 'Vítima', 'Autor']);
  });
});

describe('competência sugerida pela classe', () => {
  it('o catálogo e a lista de códigos são os mesmos, e toda sugestão existe', () => {
    expect(LAW_COMPETENCES.map((entry) => entry.code)).toEqual([...LAW_COMPETENCE_CODES]);
    for (const codes of Object.values(LAW_CLASS_COMPETENCES)) for (const code of codes) expect(LAW_COMPETENCE_CODES).toContain(code);
  });

  it('uma só competência dispensa a classe; com mais de uma, vale a classe mais próxima', () => {
    expect(lawCompetenceForClass([2], ['criminal'])).toBe('criminal');
    expect(lawCompetenceForClass([10944, 281, 268], ['criminal', 'juizado_criminal'])).toBe('juizado_criminal');
    expect(lawCompetenceForClass([283, 281, 268], ['criminal', 'juizado_criminal'])).toBe('criminal');
    expect(lawCompetenceForClass([99, 62, 2], ['civel', 'familia'])).toBe('familia');
    expect(lawCompetenceForClass([99, 62, 2], ['civel', 'criminal'])).toBe('civel');
    expect(lawCompetenceForClass([5], ['civel', 'criminal'])).toBeNull();
    // A classe cível comum vai à única vara cível em uso; com duas que não são a cível, a unidade escolhe. A classe do Juizado não vai a outra vara.
    expect(lawCompetenceForClass([7, 1107, 2], ['familia', 'infancia'])).toBe('familia');
    expect(lawCompetenceForClass([7, 1107, 2], ['familia', 'fazenda_publica'])).toBeNull();
    expect(lawCompetenceForClass([436, 1107, 2], ['familia', 'infancia'])).toBeNull();
    expect(lawCompetenceForClass([1464, 1459, 547], ['familia', 'infancia'])).toBe('infancia');
    expect([[39, 27, 2], [120, 2]].map((chain) => lawCompetenceForClass(chain, ['civel', 'familia', 'fazenda_publica']))).toEqual(['familia', 'fazenda_publica']);
    expect(lawCompetenceForClass([268], [])).toBeNull();
    const varas: LawCompetenceCode[] = ['criminal', 'juri', 'execucao_penal'];
    expect([[282, 281, 268], [283, 281, 268], [386, 385, 268]].map((chain) => lawCompetenceForClass(chain, varas))).toEqual(['juri', 'criminal', 'execucao_penal']);
    // Sem vara criminal importada, o inquérito é do Júri; só com a criminal, tudo continua dela.
    expect(lawCompetenceForClass([279, 277, 268], ['juri', 'execucao_penal'])).toBe('juri');
    expect([[282, 281, 268], [386, 385, 268]].map((chain) => lawCompetenceForClass(chain, ['criminal', 'juizado_criminal']))).toEqual(['criminal', 'criminal']);
  });
});

describe('competências da unidade', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => { await app?.close(); app = undefined; });
  const build = async (permissions: AuthorizationSnapshot['permissions'], { stored = rows as object[], charged = 0, templates = [] as object[], drafts = [] as object[], role = 'lead' as LawRoleCode, spaces = [{ id: 'space-1' }] as object[] } = {}) => {
    app = buildRouteTestApp({ session, authorization: syntheticAuthorization(permissions, { role, roles: [role], moduleEnabled: true }) });
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const execute = async (sql: string, values: unknown[] = []) => {
      calls.push({ sql, values });
      if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql)) return [{ affectedRows: 1 }, []];
      if (sql.includes('FROM law_unit_competences')) return [stored, []];
      if (sql.includes('FROM law_process_charges')) return [[{ total: charged }], []];
      if (sql.includes('FROM law_work_spaces')) return [spaces, []];
      if (sql.includes('FROM law_expedition_template_drafts')) return [drafts, []];
      if (sql.includes('FROM law_expedition_templates')) return [templates, []];
      if (sql.includes('FROM law_control_lists')) return [[{ name: 'Réus presos' }], []];
      return [[{ 1: 1 }], []];
    };
    const nothing = async () => undefined;
    const pool = { execute, getConnection: async () => ({ execute, query: execute, beginTransaction: nothing, commit: nothing, rollback: nothing, release: () => undefined }) } as unknown as Pool;
    registerUnitCompetenceRoutes(app, pool);
    await app.ready();
    return { app, calls, pool, writes: () => calls.filter((call) => /^\s*(INSERT|UPDATE|DELETE)/.test(call.sql)) };
  };

  it('devolve o catálogo inteiro com a situação de cada competência na unidade', async () => {
    const { app, calls, pool } = await build(['process.read']);
    const response = await app.inject({ method: 'GET', url: '/unit/competences' });
    expect(response.statusCode).toBe(200);
    const { competences, canManage, prescription } = response.json();
    expect([canManage, prescription]).toEqual([false, 'offered']);
    expect(competences.map((entry: { code: string }) => entry.code)).toEqual(LAW_COMPETENCES.map((entry) => entry.code));
    expect(competences[0]).toEqual({ code: 'criminal', label: 'Vara Criminal', stage: 'available', status: 'active', since: since.toISOString() });
    const of = (code: string) => competences.find((entry: { code: string }) => entry.code === code);
    expect(of('juizado_criminal')).toMatchObject({ status: 'removed' });
    expect(of('civel')).toMatchObject({ status: 'never', since: null });
    expect(calls[0]!.values).toEqual(['org', 'unit']);
    expect(activeCompetences(await readUnitCompetences(pool, session.tenant))).toEqual(['criminal']);
  });

  it('sem competência com prescrição, diz se há imputação que continua acompanhada', async () => {
    const use = async (charged: number) => (await (await build(['process.read'], { stored: [], charged })).app.inject({ method: 'GET', url: '/unit/competences' })).json().prescription;
    expect(await use(3)).toBe('kept');
    await app!.close();
    expect(await use(0)).toBe('none');
  });

  it('remove com auditoria, e repetir o pedido não grava nada', async () => {
    const { app, writes } = await build(['process.read', 'unit.competences.manage']);
    expect((await app.inject({ method: 'POST', url: '/unit/competences/criminal/remove' })).statusCode).toBe(200);
    expect(writes()[0]!.values).toEqual(['org', 'unit', 'criminal', 'removed']);
    const audit = writes().find((call) => call.sql.includes('INTO law_audit_events'))!;
    expect(audit.values[5]).toBe('unit.policy.competence_removed');
    // Nenhuma lista, expedição ou imputação é tocada.
    expect(writes()).toHaveLength(2);
    expect((await app.inject({ method: 'POST', url: '/unit/competences/criminal/import' })).statusCode).toBe(200);
    expect(writes()).toHaveLength(2);
  });

  it('importa qualquer competência do catálogo e recusa código que não existe', async () => {
    const { app, writes } = await build(['process.read', 'unit.competences.manage'], { stored: [{ code: 'civel', status: 'active', since }] });
    for (const code of ['familia', 'fazenda_publica', 'juizado_fazenda', 'infancia']) expect((await app.inject({ method: 'POST', url: `/unit/competences/${code}/import` })).statusCode, code).toBe(200);
    expect(writes()).toHaveLength(8);
    expect((await app.inject({ method: 'POST', url: '/unit/competences/civel/remove' })).statusCode).toBe(200);
    expect(writes()).toHaveLength(10);
    expect((await app.inject({ method: 'POST', url: '/unit/competences/inexistente/import' })).statusCode).toBe(400);
  });

  it('a prévia conta o que fica, sem número para quem não lê todos os graus de sigilo', async () => {
    const url = '/unit/competences/criminal/impact?action=remove';
    const lead = await build(['process.read', 'unit.competences.manage'], { charged: 4 });
    expect((await lead.app.inject({ method: 'GET', url })).json()).toEqual({ code: 'criminal', action: 'remove', prescription: 'kept', chargedProcesses: 4,
      lists: ['Réus presos'], offeredLists: ['Réus presos', 'Monitoramento eletrônico', 'Medidas protetivas', 'Transações penais em cumprimento', 'Suspensões condicionais do processo',
        'Comparecimento periódico em juízo', 'Suspensos por citação em edital'],
      suggestedTemplates: lawTemplateSuggestions(['criminal']).map((item) => item.name) });
    expect(lead.writes()).toEqual([]);
    const second = (await lead.app.inject({ method: 'GET', url: '/unit/competences/juizado_criminal/impact?action=import' })).json();
    expect([second.prescription, second.offeredLists, second.suggestedTemplates.length]).toEqual(['offered', [], lawTemplateSuggestions(['juizado_criminal']).length]);
    await lead.app.close();
    // A prévia promete só o que a tela Modelos vai mostrar: nem o modelo que a unidade já tem, nem a sugestão já usada.
    const covered = await build(['process.read', 'unit.competences.manage'], { stored: [], templates: [{ name: 'Publicar Edital', suggestion: null }, { name: 'Custódia nossa', suggestion: 'criminal_custodia' }],
      drafts: [{ suggestion: 'criminal_baixa' }, { suggestion: null }] });
    const names = (await covered.app.inject({ method: 'GET', url: '/unit/competences/criminal/impact?action=import' })).json().suggestedTemplates;
    expect(names).toHaveLength(lawTemplateSuggestions(['criminal']).length - 3);
    // Só o espaço que a tela Modelos abre: o modelo de outro não tira a sugestão de lá.
    for (const table of ['law_expedition_templates', 'law_expedition_template_drafts']) expect(covered.calls.find((call) => call.sql.includes(`FROM ${table} WHERE`))!.values).toEqual(['org', 'unit', 'space-1']);
    expect(names).not.toEqual(expect.arrayContaining(['Publicação de edital']));
    await covered.app.close();
    const closed = await build(['process.read', 'unit.competences.manage'], { stored: [], spaces: [] });
    expect((await closed.app.inject({ method: 'GET', url: '/unit/competences/criminal/impact?action=import' })).json().suggestedTemplates).toEqual([]);
    await closed.app.close();
    // A mesma resposta com e sem imputação, e sem consultar: nem a existência dela aparece para quem não lê todos os graus.
    for (const charged of [4, 0]) {
      const administrator = await build(['process.read', 'unit.competences.manage'], { charged, role: 'administrator' });
      expect((await administrator.app.inject({ method: 'GET', url })).json()).toMatchObject({ prescription: 'kept', chargedProcesses: null });
      expect(administrator.calls.some((call) => call.sql.includes('law_process_charges'))).toBe(false);
      await administrator.app.close();
    }
  });

  it('exige as permissões, que a administração, a chefia e a magistrada têm', async () => {
    const { app, writes } = await build(['process.read']);
    for (const [method, url] of [['GET', '/unit/competences/criminal/impact?action=remove'], ['POST', '/unit/competences/criminal/remove']] as const) expect((await app.inject({ method, url })).statusCode, url).toBe(403);
    expect(writes()).toEqual([]);
    await app.close();
    expect((await (await build(['work.read'])).app.inject({ method: 'GET', url: '/unit/competences' })).statusCode).toBe(403);
    expect(LAW_ROLE_CATALOG.filter((entry) => entry.defaultPermissions.includes('unit.competences.manage')).map((entry) => entry.code)).toEqual(['administrator', 'judge', 'lead']);
    expect(lawProfileMayHold('server', 'unit.competences.manage')).toBe(false);
  });
});
