import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';

/**
 * Chaves de habilitação por módulo do Fokus Law (REI-703). A assinatura da unidade, que o Cloud envia ao Law,
 * lista os módulos contratados pelo código do catálogo do Cloud. Cada chave abaixo diz quais códigos a liberam.
 * Expedições exige Processos e Réus exige Pessoas. Réus é um adicional: só vale se a assinatura o listar.
 */
export type LawModuleKey = 'processos' | 'pessoas' | 'expedicoes' | 'pessoas.reus';

export const MODULE_PLAN_CODES: Readonly<Record<LawModuleKey, readonly string[]>> = {
  processos: ['processos'],
  pessoas: ['contatos'],
  expedicoes: ['expedicoes', 'tarefas'],
  'pessoas.reus': ['pessoas.reus'],
};

/** Módulos que precisam estar habilitados junto com o módulo. */
export const MODULE_REQUIRES: Readonly<Partial<Record<LawModuleKey, readonly LawModuleKey[]>>> = {
  expedicoes: ['processos'],
  'pessoas.reus': ['pessoas'],
};

export type PlanSnapshot = { status: string; modules: ReadonlyArray<{ code: string; status: string }> } | null;

export type ModuleDecision = { allowed: true } | { allowed: false; module: LawModuleKey; reason: 'not_in_plan' | 'inactive' };

/**
 * Decide se a unidade pode usar o módulo. Sem dados do Cloud, com a assinatura fora da situação normal ou sem nenhum módulo
 * listado, nada é bloqueado aqui, como no menu: a validade da habilitação continua sendo decidida pela habilitação do Law.
 */
export function decideModule(plan: PlanSnapshot, key: LawModuleKey): ModuleDecision {
  if (!plan || !['active', 'grace'].includes(plan.status) || plan.modules.length === 0) return { allowed: true };
  for (const needed of [...(MODULE_REQUIRES[key] ?? []), key]) {
    const owned = plan.modules.filter((entry) => MODULE_PLAN_CODES[needed].includes(entry.code));
    if (owned.some((entry) => entry.status === 'active')) continue;
    return { allowed: false, module: needed, reason: owned.length > 0 ? 'inactive' : 'not_in_plan' };
  }
  return { allowed: true };
}

const SHARED_WORKSPACE_PARTS = new Set(['sectors', 'members']);

/**
 * Módulo dono de uma rota, pelo caminho. Rotas da unidade (Sistema, Agenda, perfis), do usuário e do Painel geral não pertencem
 * a um módulo. Setores e membros do espaço seguem Processos e a unidade, mesmo vivendo sob /workspaces.
 */
export function moduleForPath(pathname: string): LawModuleKey | null {
  const parts = pathname.split('/').filter(Boolean);
  const [first, second, third] = parts;
  // As pessoas de um processo vêm do cadastro de Pessoas: a rota segue o módulo Pessoas.
  if (first === 'processes' && third === 'people') return 'pessoas';
  if (first === 'processes' || first === 'process-sectors' || first === 'sector-move-acts') return 'processos';
  if (first === 'people') return 'pessoas';
  if (first === 'work-items' || first === 'ordering-weights') return 'expedicoes';
  if (first === 'workspaces' && second && third) return third === 'sectors' ? 'processos' : SHARED_WORKSPACE_PARTS.has(third) ? null : 'expedicoes';
  return null;
}

const CACHE_MS = 30_000;

/** Lê a assinatura da unidade no Law. A leitura é curta e guardada por 30 segundos por unidade. */
export class ModuleAccessService {
  private readonly cache = new Map<string, { at: number; plan: PlanSnapshot }>();
  constructor(private readonly pool: Pool, private readonly now: () => number = Date.now) {}

  private async plan(organizationId: string, unitId: string): Promise<PlanSnapshot> {
    const key = `${organizationId}\u0000${unitId}`;
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < CACHE_MS) return hit.plan;
    const [subscriptions] = await this.pool.execute<Array<RowDataPacket & { status: string }>>(
      'SELECT status FROM law_unit_subscription WHERE organization_id = ? AND unit_id = ? LIMIT 1', [organizationId, unitId]);
    let plan: PlanSnapshot = null;
    if (subscriptions[0]) {
      const [modules] = await this.pool.execute<Array<RowDataPacket & { code: string; status: string }>>(
        'SELECT module_code AS code, status FROM law_unit_subscription_modules WHERE organization_id = ? AND unit_id = ?', [organizationId, unitId]);
      plan = { status: subscriptions[0].status, modules: modules.map((row) => ({ code: row.code, status: row.status })) };
    }
    this.cache.set(key, { at: this.now(), plan });
    return plan;
  }

  async decide(tenant: { organizationId: string; unitId: string }, key: LawModuleKey): Promise<ModuleDecision> {
    return decideModule(await this.plan(tenant.organizationId, tenant.unitId), key);
  }
}

/** Recusa, em toda rota de módulo, a unidade cujo plano não inclui o módulo (403 `module_not_in_plan`). */
export function registerModuleGate(app: FastifyInstance, service: ModuleAccessService): void {
  app.addHook('onRequest', async (request, reply) => {
    const session = request.lawSession;
    if (!session || session.support || request.method === 'OPTIONS') return;
    const key = moduleForPath(request.url.split('?')[0] ?? '');
    if (!key) return;
    const decision = await service.decide(session.tenant, key);
    if (decision.allowed) return;
    reply.header('Cache-Control', 'no-store').code(403).send({ error: 'module_not_in_plan', module: decision.module, reason: decision.reason });
  });
}
