'use client';

import { useCallback, useEffect, useState } from 'react';
import { PageHeading, PageShell } from '@fokus/ui';
import { lawGet } from '../../../lib/law-api';
import { expiryNotice, format, moduleStatusLabels, subscriptionStatusLabels, type ModuleStatus, type SubscriptionStatus } from './subscription-view';
import '../../settings/permissions/permissions-panel.css';
import '../unidade/unidade.css';

type Subscription = {
  planCode: string | null; planName: string | null; status: SubscriptionStatus; startedOn: string | null; validUntil: string | null; graceUntil: string | null;
  modules: Array<{ code: string; name: string | null; status: ModuleStatus; validUntil: string | null }>;
};
type Summary = { synced: boolean; syncedAt: string | null; portalUrl: string | null; subscription?: Subscription };

const today = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; };

/**
 * Assinatura (REI-721): plano, situação, validade e módulos contratados, recebidos do Cloud. Só consulta, só do administrador;
 * qualquer mudança é feita no portal.
 */
export function AssinaturaWorkspace() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => { setSummary(await lawGet<Summary>('/unit/summary')); }, []);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(load).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [load]);

  const heading = <PageHeading title="Assinatura" description="Plano, validade e módulos contratados pela unidade, mantidos no portal do Fokus." />;

  if (failed) {
    return <PageShell className="permissions-page perm-page">{heading}
      <p className="permissions-live-notice" role="alert">Não foi possível carregar a assinatura. Confira sua conexão e tente novamente.</p>
      <button className="permissions-secondary-button" type="button" onClick={() => { setFailed(false); void load().catch(() => setFailed(true)); }}>Tentar novamente</button>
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
          {summary?.portalUrl && <a className="perm-secondary-button un-portal" href={`${summary.portalUrl}/assinatura`} target="_blank" rel="noreferrer">Gerenciar no portal</a>}
        </div>
        {!summary ? <p className="un-empty" role="status">Carregando…</p>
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
                {summary.syncedAt && <p className="un-sub">Atualizado pelo portal em {new Date(summary.syncedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.</p>}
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
    </PageShell>
  );
}
