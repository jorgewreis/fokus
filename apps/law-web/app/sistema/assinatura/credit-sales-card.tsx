'use client';

import type { LawMessageCreditOrder, LawMessageCreditOrderStatus, LawMessageCreditPackResult, LawMessageCreditRefund, LawMessageCreditSales } from '@fokus/contracts';
import { Button, Field, useConfirm } from '@fokus/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { formatInCourt } from '../../../lib/dates';
import { LawApiError, lawSend } from '../../../lib/law-api';
import { lawQuery, lawQueryKey } from '../../../lib/law-query';

const SALES_PATH = '/unit/message-credits/sales';
const STATUS: Record<LawMessageCreditOrderStatus, string> = {
  aguardando_pagamento: 'Aguardando pagamento', pago: 'Paga', devolvendo: 'Devolução em andamento', devolvido: 'Devolvida', estornado: 'Desfeita no Mercado Pago',
};
/** O Mercado Pago devolve a pessoa a esta tela com a situação no endereço. */
const RETURNS: Readonly<Record<string, string>> = {
  pago: 'Pagamento recebido. Os créditos entram no saldo assim que o Mercado Pago confirmar, em geral em poucos minutos.',
  pendente: 'O pagamento ainda não foi concluído. Os créditos entram no saldo depois da confirmação.',
  recusado: 'O pagamento não foi aprovado, e nada foi cobrado. Você pode tentar de novo.',
};
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const credits = (value: number) => (value === 1 ? '1 crédito' : `${value.toLocaleString('pt-BR')} créditos`);
const day = (instant: string) => formatInCourt(instant, { dateStyle: 'short' });
const failureText = (failure: unknown) => (failure instanceof LawApiError && failure.status === 429 ? 'Muitos pedidos em pouco tempo. Espere um minuto e tente de novo.' : failure instanceof LawApiError && failure.code === 'cloud_refused' && failure.detail ? failure.detail
  : 'O Mercado Pago ou o Fokus Cloud não respondeu. Atualize a página e confira as compras antes de repetir.');

/** Recarga avulsa, pacote mensal e devolução de créditos do WhatsApp (Jorge, 02/01/2027). Só o administrador da unidade vê e compra. */
export function CreditSalesCard() {
  const client = useQueryClient();
  const confirm = useConfirm();
  const { data, isError, refetch } = useQuery({ ...lawQuery<LawMessageCreditSales>(SALES_PATH), staleTime: 0 });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [size, setSize] = useState('');
  const [pack, setPack] = useState<string | null>(null);
  // O mesmo pedido enquanto a quantidade não muda: um toque repetido abre o mesmo pagamento.
  const requestId = useRef<string | null>(null);
  const status = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const back = RETURNS[params.get('creditos') ?? ''];
    if (params.has('creditos')) history.replaceState(history.state, '', location.pathname);
    // Quem volta do pagamento pelo botão do navegador encontra a página guardada, com o pedido antigo.
    const restored = (event: PageTransitionEvent) => { if (event.persisted) { requestId.current = null; setBusy(false); void refetch(); } };
    addEventListener('pageshow', restored);
    const timer = back ? setTimeout(() => setNotice(back), 0) : undefined;
    return () => { removeEventListener('pageshow', restored); clearTimeout(timer); };
  }, [refetch]);
  // A lista muda de lugar depois de cada ação: o foco vai para o aviso, que também é lido.
  const shown = data !== undefined && (notice !== '' || error !== '');
  useEffect(() => { if (shown) { status.current?.scrollIntoView({ block: 'center' }); status.current?.focus({ preventScroll: true }); } }, [shown, notice, error]);

  if (isError && !data) return null;
  if (!data || (!data.open && !data.pack && data.orders.length === 0)) return null;

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setNotice(''); setError('');
    try { await action(); setBusy(false); } catch (failure) { setError(failureText(failure)); setBusy(false); void refetch(); }
  }
  const keep = (sales: LawMessageCreditSales) => {
    client.setQueryData(lawQueryKey(SALES_PATH), sales);
    void client.invalidateQueries({ queryKey: lawQueryKey('/unit/message-credits') });
  };
  const chosenSize = size || String(data.sizes[0]?.credits ?? '');
  const buy = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      requestId.current ??= crypto.randomUUID();
      const { checkoutUrl } = await (await lawSend('POST', '/unit/message-credits/orders', { credits: Number(chosenSize), requestId: requestId.current })).json() as { checkoutUrl: string };
      location.assign(checkoutUrl);
      // A página ainda está à vista enquanto o Mercado Pago abre.
      await new Promise((resolve) => { setTimeout(resolve, 5_000); });
    });
  };

  const currentPack = data.pack ? String(data.pack.credits) : '';
  const chosenPack = pack ?? currentPack;
  const packSize = data.sizes.find((item) => String(item.credits) === chosenPack);
  const canPack = data.open && !data.monthlyRefusal;
  const savePack = async (event: FormEvent) => {
    event.preventDefault();
    const agreed = await confirm(packSize ? { title: `Contratar ${credits(packSize.credits)} por mês?`, message: `A fatura da assinatura sobe ${money(packSize.amount)} por mês, a partir da próxima. Os créditos chegam a cada fatura paga.`, confirmLabel: 'Contratar' }
      : { title: 'Encerrar o pacote mensal?', message: 'A próxima fatura vem sem ele. Os créditos já recebidos continuam valendo.', confirmLabel: 'Encerrar', tone: 'danger' });
    if (!agreed) return;
    await run(async () => {
      const result = await (await lawSend('PUT', '/unit/message-credits/pack', { credits: packSize?.credits ?? null })).json() as LawMessageCreditPackResult;
      keep(result.sales); setPack(null);
      setNotice(packSize ? 'Pacote mensal contratado. Os créditos chegam quando a próxima fatura for paga.'
        : result.confirmed ? 'Pacote mensal encerrado. A próxima fatura já vem sem ele.' : 'Pacote mensal encerrado. O Mercado Pago confirma a mudança da fatura em alguns minutos.');
    });
  };
  const refund = async (order: LawMessageCreditOrder) => {
    if (!await confirm({ title: 'Devolver esta compra?', message: 'Os créditos dela que ainda não foram usados saem do saldo, e o valor deles volta pelo Mercado Pago. Não dá para desfazer.', confirmLabel: 'Devolver créditos', cancelLabel: 'Manter a compra', tone: 'danger' })) return;
    await run(async () => {
      const result = await (await lawSend('POST', `/unit/message-credits/orders/${encodeURIComponent(order.id)}/refund`)).json() as LawMessageCreditRefund;
      keep(result.sales);
      setNotice(result.result === 'refunded' ? `Devolvemos ${money(result.amount ?? 0)}, o valor de ${credits(result.credits ?? 0)} sem uso.`
        : result.result === 'nothing_left' ? 'Todos os créditos desta compra já foram usados. Não há valor a devolver.' : 'Devolução registrada. O valor volta pelo Mercado Pago em alguns minutos.');
    });
  };
  const detail = (order: LawMessageCreditOrder) => [
    order.kind === 'monthly' ? 'Pacote mensal' : 'Recarga avulsa', day(order.paidAt ?? order.createdAt),
    order.status === 'pago' && order.expiresAt ? `vale até ${day(order.expiresAt)}` : '', order.status === 'devolvido' ? `${money(order.refundAmount ?? 0)} de volta` : '',
  ].filter(Boolean).join(', ');

  return (
    <section className="perm-card un-card" aria-labelledby="as-sales-title">
      <h2 id="as-sales-title">Compra de créditos</h2>
      <p ref={status} className={`as-status ${error ? 'panel-error' : 'un-sub'}`} role={error ? 'alert' : 'status'} tabIndex={-1}>{error || notice}</p>
      <div className="as-offers">
        {data.open && (
          <form onSubmit={buy}>
            <Field className="permissions-field" label="Recarga avulsa" hint="Pagamento único pelo Mercado Pago.">{(control) => (
              <select {...control} value={chosenSize} onChange={(event) => { setSize(event.target.value); requestId.current = null; }}>
                {data.sizes.map((item) => <option key={item.credits} value={item.credits}>{credits(item.credits)}, {money(item.amount)}</option>)}</select>)}</Field>
            <Button action="advance" type="submit" isDisabled={busy}>Comprar créditos</Button>
          </form>
        )}
        {(data.pack || data.open) && (
          <form onSubmit={(event) => void savePack(event)}>
            <Field className="permissions-field" label="Pacote mensal" hint={data.monthlyRefusal ?? (data.pack ? 'Somado à fatura da assinatura. Os créditos chegam a cada fatura paga.' : 'Somado à fatura da assinatura, todos os meses.')}>{(control) => (
              <select {...control} value={chosenPack} disabled={!canPack && !data.pack} onChange={(event) => setPack(event.target.value)}>
                <option value="">Sem pacote mensal</option>
                {(canPack ? data.sizes : data.pack ? [data.pack] : []).map((item) => <option key={item.credits} value={item.credits}>{credits(item.credits)}, {money(item.amount)} por mês</option>)}</select>)}</Field>
            <Button action="confirm" type="submit" isDisabled={busy || chosenPack === currentPack}>Salvar pacote</Button>
          </form>
        )}
      </div>
      {data.orders.length > 0 && <>
        <h3 id="as-orders">Compras</h3>
        <ul className="un-policies as-orders" aria-labelledby="as-orders">
          {data.orders.map((order) => (
            <li key={order.id}>
              <div><strong>{credits(order.credits)}, {money(order.amount)}</strong><p>{STATUS[order.status]}. {detail(order)}.</p></div>
              {order.checkoutUrl && <a className="fs-btn act-advance" href={order.checkoutUrl} rel="noreferrer">Continuar pagamento</a>}
              {order.refundable && <Button action="back" isDisabled={busy} aria-label={`Devolver a compra de ${credits(order.credits)} de ${day(order.paidAt ?? order.createdAt)}`} onClick={() => void refund(order)}>Devolver</Button>}
            </li>
          ))}
        </ul>
      </>}
      <p className="un-sub">A recarga vale {data.topUpMonths} meses, e os créditos do pacote valem {data.monthlyMonths} meses, contados de cada fatura paga. O sistema usa primeiro os que vencem antes. Em até {data.refundDays} dias da compra, você pode devolver os créditos que não usou.</p>
    </section>
  );
}
