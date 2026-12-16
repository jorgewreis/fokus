import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { LAW_MODULE_MANIFEST, lawModuleForApiPath, lawModulePlanDecision, type LawModuleKey, type LawModuleManifestEntry, type LawPlanSnapshot } from '@fokus/contracts';

/**
 * Chaves de habilitação por módulo do Fokus Law (REI-703), vindas do manifesto único (REI-837): a assinatura da unidade,
 * que o Cloud envia ao Law, lista os módulos contratados pelo código do catálogo do Cloud, e o manifesto diz quais
 * códigos liberam cada chave, de quais módulos ela depende e quais rotas da API são dela.
 */
export type { LawModuleKey };

export const MODULE_PLAN_CODES: Readonly<Record<LawModuleKey, readonly string[]>> =
  Object.fromEntries(LAW_MODULE_MANIFEST.map((entry) => [entry.key, entry.planCodes])) as Record<LawModuleKey, readonly string[]>;

/** Módulos que precisam estar habilitados junto com o módulo. */
export const MODULE_REQUIRES: Readonly<Partial<Record<LawModuleKey, readonly LawModuleKey[]>>> =
  Object.fromEntries(LAW_MODULE_MANIFEST.filter((entry) => entry.requires.length > 0).map((entry) => [entry.key, entry.requires]));

export type PlanSnapshot = LawPlanSnapshot | null;

export type ModuleDecision<K extends string = LawModuleKey> = { allowed: true } | { allowed: false; module: K; reason: 'not_in_plan' | 'inactive' };

/**
 * Decide se a unidade pode usar o módulo. Sem dados do Cloud, com a assinatura fora da situação normal ou sem nenhum módulo
 * listado, nada é bloqueado aqui, como no menu: a validade da habilitação continua sendo decidida pela habilitação do Law.
 */
export function decideModule<K extends string = LawModuleKey>(plan: PlanSnapshot, key: K,
  manifest: readonly LawModuleManifestEntry<K>[] = LAW_MODULE_MANIFEST as unknown as readonly LawModuleManifestEntry<K>[]): ModuleDecision<K> {
  const decision = lawModulePlanDecision(plan, key, manifest);
  return decision.allowed ? decision : { allowed: false, module: decision.module, reason: decision.reason };
}

/**
 * Módulo dono de uma rota, pelo caminho (manifesto). Rotas da unidade (Sistema, Agenda, perfis), do usuário e do Painel geral
 * não pertencem a um módulo. Setores e membros do espaço seguem Processos e a unidade, mesmo vivendo sob /workspaces.
 */
export function moduleForPath<K extends string = LawModuleKey>(pathname: string,
  manifest: readonly LawModuleManifestEntry<K>[] = LAW_MODULE_MANIFEST as unknown as readonly LawModuleManifestEntry<K>[]): K | null {
  return lawModuleForApiPath(pathname, manifest);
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

  async decide<K extends string = LawModuleKey>(tenant: { organizationId: string; unitId: string }, key: K,
    manifest?: readonly LawModuleManifestEntry<K>[]): Promise<ModuleDecision<K>> {
    return decideModule(await this.plan(tenant.organizationId, tenant.unitId), key, manifest);
  }
}

/** Recusa, em toda rota de módulo, a unidade cujo plano não inclui o módulo (403 `module_not_in_plan`). */
export function registerModuleGate<K extends string = LawModuleKey>(app: FastifyInstance, service: ModuleAccessService,
  manifest?: readonly LawModuleManifestEntry<K>[]): void {
  app.addHook('onRequest', async (request, reply) => {
    const session = request.lawSession;
    if (!session || session.support || request.method === 'OPTIONS') return;
    const key = moduleForPath(request.url.split('?')[0] ?? '', manifest);
    if (!key) return;
    const decision = await service.decide(session.tenant, key, manifest);
    if (decision.allowed) return;
    reply.header('Cache-Control', 'no-store').code(403).send({ error: 'module_not_in_plan', module: decision.module, reason: decision.reason });
  });
}
