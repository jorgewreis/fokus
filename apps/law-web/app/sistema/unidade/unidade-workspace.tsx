'use client';

import { fetchLaw } from '../../../lib/law-query';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Field, LoadingState, PageHeading, PageShell } from '@fokus/ui';
import { LawApiError, lawGet, lawSend } from '../../../lib/law-api';
import { useLawSession } from '../../session-context';
import { useUnitCompetences } from '../../../lib/unit-competences';
import { AlertLimitsCard } from './alert-limits-card';
import { CompetencesCard } from './competences-card';
import { PenalWatchCard } from './penal-watch-card';
import '../sistema.css';
import './unidade.css';
import { formatCourtMoment } from '../../../lib/dates';

type UnitData = {
  name: string; publicName: string | null; organizationName: string | null; document: string | null; address: string | null; city: string | null; contact: string | null;
  court?: string | null; comarca?: string | null; division?: string | null; cnjOrganCode?: string | null; logoUrl?: string | null; email?: string | null;
};
type UnitSummary = { synced: boolean; syncedAt: string | null; portalUrl: string | null; canEdit?: boolean; unit?: UnitData };
type Policy = { code: string; name: string; description: string; enabled: boolean };
type PolicyList = { policies: Policy[]; canManage: boolean };

const fields: Array<[keyof UnitData, string]> = [
  ['name', 'Nome da unidade'], ['publicName', 'Nome público'], ['organizationName', 'Órgão ou empresa'],
  ['court', 'Tribunal'], ['comarca', 'Comarca'], ['division', 'Vara ou serventia'], ['cnjOrganCode', 'Código do órgão no CNJ'],
  ['address', 'Endereço'], ['city', 'Cidade'], ['contact', 'Contato institucional'], ['email', 'E-mail institucional'],
];

/** Os campos que se editam aqui. Nome da unidade e órgão vêm do cadastro da empresa no portal. */
type EditableField = 'publicName' | 'court' | 'comarca' | 'division' | 'cnjOrganCode' | 'address' | 'city' | 'contact' | 'email';
const editable: ReadonlyArray<{ key: EditableField; max: number; type?: 'email'; numeric?: true; hint?: string }> = [
  { key: 'publicName', max: 160, hint: 'Como a unidade se apresenta, por exemplo “1ª Vara Crime de Ilhéus”.' },
  { key: 'court', max: 160 }, { key: 'comarca', max: 120 }, { key: 'division', max: 160 },
  { key: 'cnjOrganCode', max: 16, numeric: true, hint: 'Só números.' },
  { key: 'address', max: 300 }, { key: 'city', max: 120 }, { key: 'contact', max: 200, hint: 'Telefone ou outro contato público.' }, { key: 'email', max: 200, type: 'email' },
];
const labelOf = (key: keyof UnitData) => fields.find(([field]) => field === key)![1];

/** Só o que mudou vai para o portal; campo esvaziado apaga o dado. */
function UnitForm({ unit, onCancel, onSaved }: { unit: UnitData; onCancel: () => void; onSaved: (pending: boolean) => void }) {
  const [values, setValues] = useState(() => Object.fromEntries(editable.map(({ key }) => [key, unit[key] ?? ''])) as Record<EditableField, string>);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const changes = editable.filter(({ key }) => values[key].trim() !== (unit[key] ?? ''));
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!changes.length) { onCancel(); return; }
    if (values.cnjOrganCode.trim() && !/^\d+$/.test(values.cnjOrganCode.trim())) { setError('O código do órgão no CNJ aceita só números.'); return; }
    setSaving(true);
    setError('');
    try {
      const response = await lawSend('PUT', '/unit/profile', Object.fromEntries(changes.map(({ key }) => [key, values[key].trim() || null])));
      onSaved((await response.json() as { pending?: boolean }).pending === true);
    } catch (failure) {
      setError(failure instanceof LawApiError && failure.detail ? failure.detail : 'Não foi possível salvar. O que você digitou continua aqui; tente novamente.');
      setSaving(false);
    }
  }
  return (
    <form className="un-form" onSubmit={(event) => void save(event)}>
      {editable.map(({ key, max, type, numeric, hint }) => (
        <Field key={key} className="permissions-field" label={labelOf(key)} hint={hint}>{(control) => (
          <input {...control} type={type ?? 'text'} inputMode={numeric ? 'numeric' : undefined} maxLength={max} value={values[key]} disabled={saving}
            onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} />
        )}</Field>
      ))}
      {error && <p className="panel-error" role="alert">{error}</p>}
      <div className="permissions-form-actions">
        <Button action="cancel" isDisabled={saving} onClick={onCancel}>Cancelar</Button>
        <Button action="confirm" type="submit" isDisabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</Button>
      </div>
    </form>
  );
}

const syncedLabel = (iso: string) => formatCourtMoment(iso);

/**
 * Unidade (REI-720): dados cadastrais guardados no Cloud, que o administrador edita daqui, e as políticas da própria unidade.
 * Consulta para quem tem perfil ativo; ligar e desligar políticas só com a permissão de gerenciá-las.
 */
export function UnidadeWorkspace() {
  const { authorization } = useLawSession();
  const readsProcesses = authorization?.permissions.includes('process.read') ?? false;
  const prescription = useUnitCompetences(readsProcesses)?.prescription;
  const [summary, setSummary] = useState<UnitSummary | null>(null);
  const [policies, setPolicies] = useState<PolicyList | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [nextSummary, nextPolicies] = await Promise.all([fetchLaw<UnitSummary>('/unit/summary', { fresh: true }), lawGet<PolicyList>('/unit/policies')]);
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

  const heading = <PageHeading title="Unidade" description="Dados cadastrais da unidade e as regras próprias dela no Law." />;

  if (failed) {
    return <PageShell className="permissions-page perm-page">{heading}
      <p className="permissions-live-notice" role="alert">Não foi possível carregar os dados da unidade. Confira sua conexão e tente novamente.</p>
      <button className="fs-btn act-retry" type="button" onClick={() => { setFailed(false); void load().catch(() => setFailed(true)); }}>Tentar novamente</button>
    </PageShell>;
  }

  return (
    <PageShell className="permissions-page perm-page un-page">
      {heading}
      {notice && <p className="permissions-live-notice" role="status">{notice}<button type="button" aria-label="Fechar aviso" onClick={() => setNotice('')}>×</button></p>}
      <section className="perm-card un-card" aria-labelledby="un-data-title">
        <div className="un-head">
          <h2 id="un-data-title">Dados da unidade</h2>
          {summary?.canEdit && summary.unit && !editing && <Button action="edit" onClick={() => { setNotice(''); setEditing(true); }}>Editar</Button>}
          {summary?.portalUrl && !summary.canEdit && <a className="fs-btn act-open" href={`${summary.portalUrl}/empresa`} target="_blank" rel="noreferrer">Gerenciar no portal</a>}
        </div>
        {!summary ? <LoadingState variant="lines" label="Carregando…" />
          : !summary.synced || !summary.unit ? <p className="un-empty">O portal ainda não enviou os dados desta unidade. Eles aparecem aqui assim que a próxima sincronização terminar.</p>
            : editing ? <UnitForm unit={summary.unit} onCancel={() => setEditing(false)} onSaved={(pending) => {
              setEditing(false);
              setNotice(pending ? 'Dados salvos no portal. Eles aparecem aqui na próxima sincronização.' : 'Dados da unidade salvos.');
              void load().catch(() => setFailed(true));
            }} />
            : <>
              <dl className="un-list">
                {fields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{summary.unit?.[key] || <span className="un-missing">Não informado</span>}</dd></div>)}
              </dl>
              {summary.syncedAt && <p className="un-sub">Atualizado em {syncedLabel(summary.syncedAt)}.{summary.canEdit ? ' O nome da unidade e o órgão vêm do cadastro da empresa no Fokus Cloud.' : ' Só o administrador da unidade altera estes dados.'}</p>}
            </>}
      </section>
      <section className="perm-card un-card" aria-labelledby="un-policies-title">
        <h2 id="un-policies-title">Políticas da unidade</h2>
        <p className="un-sub">{policies?.canManage ? 'Cada mudança vale para toda a unidade e fica registrada na auditoria.' : 'Somente quem gerencia as políticas da unidade pode alterá-las.'}</p>
        {!policies ? <LoadingState variant="lines" label="Carregando…" /> : (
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
      {readsProcesses && <><CompetencesCard /><AlertLimitsCard />{prescription !== 'none' && <PenalWatchCard />}</>}
    </PageShell>
  );
}
