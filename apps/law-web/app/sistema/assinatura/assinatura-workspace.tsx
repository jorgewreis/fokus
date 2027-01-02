'use client';

import { fetchLaw } from '../../../lib/law-query';
import { useCallback, useEffect, useState } from 'react';
import { LoadingState, PageHeading, PageShell } from '@fokus/ui';
import { expiryNotice, format, moduleStatusLabels, subscriptionStatusLabels, type ModuleStatus, type SubscriptionStatus } from './subscription-view';
import { CreditSalesCard } from './credit-sales-card';
import { MessageCreditsCard } from './message-credits-card';
import '../sistema.css';
import '../unidade/unidade.css';
import { formatCourtMoment } from '../../../lib/dates';
import { todayInCourt } from '../../../lib/dates';

type Subscription = {
  planCode: string | null; planName: string | null; status: SubscriptionStatus; startedOn: string | null; validUntil: string | null; graceUntil: string | null;
  modules: Array<{ code: string; name: string | null; status: ModuleStatus; validUntil: string | null }>;
};
type Summary = { synced: boolean; syncedAt: string | null; portalUrl: string | null; subscription?: Subscription };

const today = () => todayInCourt();

/**
 * Assinatura (REI-721): plano, situação, validade e módulos contratados, recebidos do Cloud. Só consulta, só do administrador;
 * qualquer mudança é feita no portal.
 */
export function AssinaturaWorkspace() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => { setSummary(await fetchLaw<Summary>('/unit/summary', { fresh: true })); }, []);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(load).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [load]);

  const heading = <PageHeading title="Assinatura" description="Plano, validade e módulos contratados pela unidade, mantidos no portal do Fokus." />;

  if (failed) {
    return <PageShell className="permissions-page perm-page">{heading}
      <p className="permissions-live-notice" role="alert">Não foi possível carregar a assinatura. Confira sua conexão e tente novamente.</p>
      <button className="fs-btn act-retry" type="button" onClick={() => { setFailed(false); void load().catch(() => setFailed(true)); }}>Tentar novamente</button>
    </PageShell>;
  }

  const subscription = summary?.subscription;
  const notice = subscription ? expiryNotice(subscription.status, subscription.validUntil, subscription.graceUntil, today()) : null;

  return (
    <PageShell className="permissions-page perm-page un-page">
      {heading}
      {notice && <p className="permissions-live-notice" role="status">{notice}</p>}
      <section className="perm-card un-card" aria-labelledby="as-plan-title">
        <div className="un-head">
          <h2 id="as-plan-title">Plano e validade</h2>
          {summary?.portalUrl && <a className="fs-btn act-open" href={`${summary.portalUrl}/assinatura`} target="_blank" rel="noreferrer">Gerenciar no portal</a>}
        </div>
        {!summary ? <LoadingState variant="lines" label="Carregando…" />
          : !summary.synced || !subscription ? <p className="un-empty">O portal ainda não enviou os dados da assinatura desta unidade. Eles aparecem aqui assim que a próxima sincronização terminar. Enquanto isso, o acesso ao Law segue o que já estava liberado.</p>
            : subscription.status === 'none' ? <p className="un-empty">Esta unidade não tem assinatura do Fokus Law registrada no portal.</p>
              : <>
                <dl className="un-list">
                  <div><dt>Plano</dt><dd>{subscription.planName ?? subscription.planCode ?? <span className="un-missing">Não informado</span>}</dd></div>
                  <div><dt>Situação</dt><dd>{subscriptionStatusLabels[subscription.status]}</dd></div>
                  <div><dt>Início</dt><dd>{subscription.startedOn ? format(subscription.startedOn) : <span className="un-missing">Não informado</span>}</dd></div>
                  <div><dt>Validade</dt><dd>{subscription.validUntil ? format(subscription.validUntil) : <span className="un-missing">Não informada</span>}</dd></div>
                  {subscription.graceUntil && <div><dt>Tolerância até</dt><dd>{format(subscription.graceUntil)}</dd></div>}
                </dl>
                {summary.syncedAt && <p className="un-sub">Atualizado pelo portal em {formatCourtMoment(summary.syncedAt)}.</p>}
              </>}
      </section>
      {subscription && subscription.status !== 'none' && (
        <section className="perm-card un-card" aria-labelledby="as-modules-title">
          <h2 id="as-modules-title">Módulos contratados</h2>
          {subscription.modules.length === 0 ? <p className="un-empty">Nenhum módulo registrado nesta assinatura.</p> : (
            <ul className="un-policies">
              {subscription.modules.map((module) => (
                <li key={module.code}>
                  <div><strong>{module.name ?? module.code}</strong>{module.validUntil && <p>Válido até {format(module.validUntil)}</p>}</div>
                  <span className="un-badge" data-status={module.status}>{moduleStatusLabels[module.status]}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <MessageCreditsCard />
      <CreditSalesCard />
    </PageShell>
  );
}
