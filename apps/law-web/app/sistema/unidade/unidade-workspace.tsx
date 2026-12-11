'use client';

import { useCallback, useEffect, useState } from 'react';
import { PageHeading, PageShell } from '@fokus/ui';
import { lawGet, lawSend } from '../../../lib/law-api';
import '../../settings/permissions/permissions-panel.css';
import './unidade.css';

type UnitData = { name: string; publicName: string | null; organizationName: string | null; document: string | null; address: string | null; city: string | null; contact: string | null };
type UnitSummary = { synced: boolean; syncedAt: string | null; portalUrl: string | null; unit?: UnitData };
type Policy = { code: string; name: string; description: string; enabled: boolean };
type PolicyList = { policies: Policy[]; canManage: boolean };

const fields: Array<[keyof UnitData, string]> = [
  ['name', 'Nome da unidade'], ['publicName', 'Nome público'], ['organizationName', 'Órgão ou empresa'], ['document', 'Documento'],
  ['address', 'Endereço'], ['city', 'Comarca ou cidade'], ['contact', 'Contato institucional'],
];

const syncedLabel = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Unidade (REI-720): dados cadastrais recebidos do Cloud, só para consulta, e as políticas da própria unidade.
 * Consulta para quem tem perfil ativo; ligar e desligar políticas só com a permissão de gerenciá-las.
 */
export function UnidadeWorkspace() {
  const [summary, setSummary] = useState<UnitSummary | null>(null);
  const [policies, setPolicies] = useState<PolicyList | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [nextSummary, nextPolicies] = await Promise.all([lawGet<UnitSummary>('/unit/summary'), lawGet<PolicyList>('/unit/policies')]);
    setSummary(nextSummary);
    setPolicies(nextPolicies);
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(load).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [load]);

  async function toggle(policy: Policy) {
    setBusy(policy.code);
    setNotice('');
    try {
      const response = await lawSend('PUT', `/unit/policies/${policy.code}`, { enabled: !policy.enabled });
      if (!response.ok) throw new Error('rejected');
      setPolicies(await response.json() as PolicyList);
      setNotice(`“${policy.name}” ${policy.enabled ? 'desligada' : 'ligada'}. A alteração foi registrada na auditoria.`);
    } catch {
      setNotice('Não foi possível alterar a política. Tente novamente.');
    } finally {
      setBusy(null);
    }
  }

  const heading = <PageHeading title="Unidade" description="Dados cadastrais da unidade, mantidos no portal do Fokus, e as regras próprias desta unidade no Law." />;

  if (failed) {
    return <PageShell className="permissions-page perm-page">{heading}
      <p className="permissions-live-notice" role="alert">Não foi possível carregar os dados da unidade. Confira sua conexão e tente novamente.</p>
      <button className="permissions-secondary-button" type="button" onClick={() => { setFailed(false); void load().catch(() => setFailed(true)); }}>Tentar novamente</button>
    </PageShell>;
  }

  return (
    <PageShell className="permissions-page perm-page un-page">
      {heading}
      {notice && <p className="permissions-live-notice" role="status">{notice}<button type="button" aria-label="Fechar aviso" onClick={() => setNotice('')}>×</button></p>}
      <section className="perm-card un-card" aria-labelledby="un-data-title">
        <div className="un-head">
          <h2 id="un-data-title">Dados da unidade</h2>
          {summary?.portalUrl && <a className="perm-secondary-button un-portal" href={`${summary.portalUrl}/empresa`} target="_blank" rel="noreferrer">Gerenciar no portal</a>}
        </div>
        {!summary ? <p className="un-empty" role="status">Carregando…</p>
          : !summary.synced || !summary.unit ? <p className="un-empty">O portal ainda não enviou os dados desta unidade. Eles aparecem aqui assim que a próxima sincronização terminar.</p>
            : <>
              <dl className="un-list">
                {fields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{summary.unit?.[key] || <span className="un-missing">Não informado no portal</span>}</dd></div>)}
              </dl>
              {summary.syncedAt && <p className="un-sub">Atualizado pelo portal em {syncedLabel(summary.syncedAt)}. Para corrigir um dado, use “Gerenciar no portal”.</p>}
            </>}
      </section>
      <section className="perm-card un-card" aria-labelledby="un-policies-title">
        <h2 id="un-policies-title">Políticas da unidade</h2>
        <p className="un-sub">{policies?.canManage ? 'Cada mudança vale para toda a unidade e fica registrada na auditoria.' : 'Somente quem gerencia as políticas da unidade pode alterá-las.'}</p>
        {!policies ? <p className="un-empty" role="status">Carregando…</p> : (
          <ul className="un-policies">
            {policies.policies.map((policy) => (
              <li key={policy.code}>
                <div>
                  <strong id={`un-${policy.code}`}>{policy.name}</strong>
                  <p>{policy.description}</p>
                </div>
                <button type="button" role="switch" aria-checked={policy.enabled} aria-labelledby={`un-${policy.code}`} className="un-switch"
                  disabled={!policies.canManage || busy === policy.code} onClick={() => void toggle(policy)}>
                  {policy.enabled ? 'Ligada' : 'Desligada'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageShell>
  );
}
