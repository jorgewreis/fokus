'use client';

import { areLawAlertLimitsOrdered, LAW_ALERT_LIMIT_MAX_DAYS, LAW_ALERT_LIMITS, type LawAlertLimitCode, type LawAlertLimits, type LawAlertLimitsView } from '@fokus/contracts';
import { Button, Field, LoadingState } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { LawApiError, lawSend } from '../../../lib/law-api';
import { getLawQueryClient, invalidateLaw, lawQuery, lawQueryKey } from '../../../lib/law-query';

const PATH = '/unit/alert-limits';

/** Prazos dos alertas processuais (28/12/2026): a chefia ou a magistrada os muda quando a norma muda, sem nova versão do sistema. */
export function AlertLimitsCard() {
  const query = useQuery(lawQuery<LawAlertLimitsView>(PATH));
  const [notice, setNotice] = useState('');
  return (
    <section className="perm-card un-card" aria-labelledby="un-alerts-title">
      <h2 id="un-alerts-title">Prazos dos alertas de processos</h2>
      <p className="un-sub">Processos parados contam os dias corridos sem ato do juiz; a prescrição, os dias que faltam para o prazo terminar. {query.data && !query.data.canManage ? 'Somente a chefia ou a magistrada pode alterá-los.' : 'Cada mudança vale na hora para toda a unidade e fica registrada na auditoria.'}</p>
      {notice && <p className="permissions-live-notice" role="status">{notice}</p>}
      {query.isError && !query.data ? <p className="panel-error" role="alert">Não foi possível carregar os prazos. Atualize a página.</p>
        : !query.data ? <LoadingState variant="lines" label="Carregando…" />
          : <LimitsForm key={JSON.stringify(query.data.limits)} view={query.data} onSaved={() => setNotice('Prazos dos alertas salvos.')} onEdit={() => setNotice('')} />}
    </section>
  );
}

function LimitsForm({ view, onSaved, onEdit }: { view: LawAlertLimitsView; onSaved: () => void; onEdit: () => void }) {
  const [values, setValues] = useState(() => Object.fromEntries(LAW_ALERT_LIMITS.map(({ code }) => [code, String(view.limits[code])])) as Record<LawAlertLimitCode, string>);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const changed = LAW_ALERT_LIMITS.some(({ code }) => values[code] !== String(view.limits[code]));

  async function save(event: FormEvent) {
    event.preventDefault();
    const limits = Object.fromEntries(LAW_ALERT_LIMITS.map(({ code }) => [code, Number(values[code])])) as LawAlertLimits;
    if (!areLawAlertLimitsOrdered(limits)) { setError('Os prazos precisam crescer: primeiro alerta, perto do limite, limite da unidade e prazo do CNJ; e, na prescrição, último aviso, risco alto e risco médio.'); return; }
    setSaving(true); setError('');
    try {
      const saved = await (await lawSend('PUT', PATH, { limits })).json() as LawAlertLimitsView;
      onSaved();
      getLawQueryClient().setQueryData(lawQueryKey(PATH), saved);
      await invalidateLaw('/processes');
    } catch (failure) {
      setError(failure instanceof LawApiError && failure.code === 'permission_denied' ? 'Somente a chefia ou a magistrada pode alterar os prazos.' : 'Não foi possível salvar. O que você digitou continua aqui.');
      setSaving(false);
    }
  }
  return (
    <form className="un-form" aria-label="Prazos dos alertas de processos" onSubmit={(event) => void save(event)}>
      {LAW_ALERT_LIMITS.map(({ code, label, description, defaultDays }) => (
        <Field key={code} className="permissions-field" label={`${label} (dias)`} hint={`${description} Padrão: ${defaultDays}.`}>{(control) => (
          <input {...control} type="number" inputMode="numeric" required min={1} max={LAW_ALERT_LIMIT_MAX_DAYS} step={1} value={values[code]} disabled={!view.canManage || saving}
            onChange={(event) => { onEdit(); setValues((current) => ({ ...current, [code]: event.target.value })); }} />
        )}</Field>
      ))}
      {error && <p className="panel-error" role="alert">{error}</p>}
      {view.canManage && (
        <div className="permissions-form-actions">
          <Button action="clear" isDisabled={saving} onClick={() => { setError(''); setValues(Object.fromEntries(LAW_ALERT_LIMITS.map((entry) => [entry.code, String(entry.defaultDays)])) as Record<LawAlertLimitCode, string>); }}>Usar os padrões</Button>
          <Button action="confirm" type="submit" isDisabled={saving || !changed}>{saving ? 'Salvando…' : 'Salvar prazos'}</Button>
        </div>
      )}
    </form>
  );
}
