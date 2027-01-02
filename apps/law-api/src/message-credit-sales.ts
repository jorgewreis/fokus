import {
  lawMessageCreditOrderInputSchema, lawMessageCreditPackInputSchema, lawMessageCreditPackResultSchema, lawMessageCreditRefundSchema, lawMessageCreditSalesSchema,
  type LawMessageCreditOrder, type LawMessageCreditRefund, type LawMessageCreditSales,
} from '@fokus/contracts';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { AuthorizationDeniedError } from './authorization.js';
import { recordAudit } from './audit-log.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { CloudRefusalError, CloudUnavailableError, postToCloud, type CloudServiceConfig } from './unit-invitations.js';

/**
 * Compra de créditos do WhatsApp em Sistema, Assinatura (Jorge, 02/01/2027). O dinheiro é todo do Fokus Cloud: o Law pede em nome da pessoa, pela
 * credencial de serviço, e o Cloud confere de novo que ela administra a empresa. Nenhum preço nem pagamento fica guardado aqui.
 */
const PATH = '/api/internal/law/message-credits';
/** O Cloud ainda fala com o Mercado Pago, que pode demorar. */
const TIMEOUT_MS = 30_000;

export class CreditSalesUnavailableError extends Error {}

const errors: readonly DomainErrorMapping[] = [
  [CreditSalesUnavailableError, 503, 'credit_sales_unavailable'],
  [CloudRefusalError, (error) => {
    const { status, detail } = error as CloudRefusalError;
    return { statusCode: [403, 404, 422].includes(status) ? status : 409, body: { error: 'cloud_refused', reason: detail } };
  }],
  [CloudUnavailableError, 502, 'cloud_unavailable'],
];

type CloudOrder = { id: string; kind: LawMessageCreditOrder['kind']; credits: number; amount: number; status: LawMessageCreditOrder['status']; created_at: string; paid_at: string | null; expires_at: string | null; checkout_url: string | null; refundable: boolean; refund_amount: number | null };
type CloudSales = { open: boolean; refund_days: number; top_up_months: number; monthly_months: number; sizes: LawMessageCreditSales['sizes']; monthly_refusal: string | null; pack: LawMessageCreditSales['pack']; orders: CloudOrder[] };

/** Só endereço https vira link na tela. */
const secure = (url: unknown): string | null => (typeof url === 'string' && url.startsWith('https://') ? url : null);

function salesView(sales: CloudSales | undefined): LawMessageCreditSales {
  if (!sales || !Array.isArray(sales.orders) || !Array.isArray(sales.sizes)) throw new CloudUnavailableError();
  return {
    open: sales.open, refundDays: sales.refund_days, topUpMonths: sales.top_up_months, monthlyMonths: sales.monthly_months,
    sizes: sales.sizes, monthlyRefusal: sales.monthly_refusal, pack: sales.pack,
    orders: sales.orders.map((order) => ({
      id: order.id, kind: order.kind, credits: order.credits, amount: order.amount, status: order.status, createdAt: order.created_at, paidAt: order.paid_at, expiresAt: order.expires_at,
      checkoutUrl: secure(order.checkout_url), refundable: order.refundable, refundAmount: order.refund_amount,
    })),
  };
}

export function registerMessageCreditSalesRoutes(app: FastifyInstance, pool: Pool, cloud: CloudServiceConfig | null, dependencies: { fetch?: typeof fetch; now?: () => Date } = {}): void {
  registerDomainErrors(app, errors);
  const ask = async <T>(request: Parameters<typeof lawContext>[0], action: string, data: Record<string, string | number | null> = {}): Promise<T> => {
    const { session } = lawContext(request);
    // Quem entra pelo suporte vê a assinatura, mas não compra nem vê pagamento do cliente.
    if (session.support) throw new AuthorizationDeniedError();
    if (!cloud) throw new CreditSalesUnavailableError();
    const response = await postToCloud(cloud, `${PATH}/${action}`, {
      actor_subject: session.subject, organization_id: session.tenant.organizationId, unit_id: session.tenant.unitId, ...data,
    }, { ...dependencies, timeoutMs: TIMEOUT_MS });
    const body = response.status === 200 ? await response.json().catch(() => null) as T | null : null;
    if (!body) throw new CloudUnavailableError();
    return body;
  };
  const record = (request: Parameters<typeof lawContext>[0], action: string, resourceId: string, data: Record<string, unknown>) =>
    recordAudit(pool, lawContext(request).session, { action, resourceType: 'message_credits', resourceId, data });

  app.get('/unit/message-credits/sales', { schema: { response: { 200: lawMessageCreditSalesSchema } }, config: { permission: 'subscription.read' } }, async (request) => salesView(await ask<CloudSales>(request, 'sales')));

  app.post<{ Body: { credits: number; requestId: string } }>('/unit/message-credits/orders', {
    schema: { body: lawMessageCreditOrderInputSchema, response: { 200: { type: 'object', additionalProperties: false, required: ['checkoutUrl'], properties: { checkoutUrl: { type: 'string' } } } } },
    config: { permission: 'subscription.read' },
  }, async (request) => {
    const { credits, requestId } = request.body;
    const checkoutUrl = secure((await ask<{ checkout_url?: unknown }>(request, 'orders', { credits, request_id: requestId })).checkout_url);
    if (!checkoutUrl) throw new CloudUnavailableError();
    await record(request, 'unit.message_credits.order_started', requestId, { credits });
    return { checkoutUrl };
  });

  app.put<{ Body: { credits: number | null } }>('/unit/message-credits/pack', { schema: { body: lawMessageCreditPackInputSchema, response: { 200: lawMessageCreditPackResultSchema } }, config: { permission: 'subscription.read' } }, async (request) => {
    const { credits } = request.body;
    const result = await ask<{ confirmed: boolean; sales: CloudSales }>(request, 'pack', { credits });
    await record(request, 'unit.message_credits.pack_changed', 'pack', { credits });
    return { confirmed: result.confirmed, sales: salesView(result.sales) };
  });

  app.post<{ Params: { orderId: string } }>('/unit/message-credits/orders/:orderId/refund', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['orderId'], properties: { orderId: { type: 'string', pattern: '^LCO-[0-9A-HJKMNP-TV-Z]{26}$' } } }, response: { 200: lawMessageCreditRefundSchema } },
    config: { permission: 'subscription.read' },
  }, async (request) => {
    const { orderId } = request.params;
    const result = await ask<{ result: LawMessageCreditRefund['result']; amount: number | null; credits: number | null; sales: CloudSales }>(request, 'refunds', { order_id: orderId });
    await record(request, 'unit.message_credits.refund_requested', orderId, { result: result.result, credits: result.credits });
    return { result: result.result, amount: result.amount, credits: result.credits, sales: salesView(result.sales) };
  });
}
