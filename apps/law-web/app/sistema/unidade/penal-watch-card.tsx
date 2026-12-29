'use client';

import { LAW_PENAL_CHANGE_KIND_LABELS, type LawPenalChange, type LawPenalDecision, type LawPenalWatch } from '@fokus/contracts';
import { LoadingState } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { formatCourtDate, formatCourtMoment, todayInCourt } from '../../../lib/dates';
import { LawApiError, lawSend } from '../../../lib/law-api';
import { getLawQueryClient, invalidateLaw, lawQuery, lawQueryKey } from '../../../lib/law-query';
import { PenaltyField } from '../../processes/penalty-field';
import { checkState, decisionOf, draftOf, lawCitedIn, rangeText, sourceFailed } from './penal-watch-model';
import './penal-watch.css';

const PATH = '/penal-watch';
const CHECK_EVERY_MS = 4_000;
const CHECK_FOR_MS = 3 * 60_000;
const dismissed: LawPenalDecision = { decision: 'dismissed', effectiveOn: null, by: null, versions: [] };

/** Leis penais acompanhadas (28/12/2026): o sistema lê o Planalto todo dia e propõe a pena nova; nada muda sem a confirmação daqui. */
export function PenalWatchCard() {
  // Depois de "Verificar agora", a tela relê a cada 4 s até todas as leis terem sido tentadas, ou por 3 minutos.
  const [check, setCheck] = useState<{ requestedAt: string; until: number } | null>(null);
  const query = useQuery({ ...lawQuery<LawPenalWatch>(PATH),
    // A hora da última tentativa de leitura da tela, com ou sem sucesso: se a consulta passar a falhar, a espera também termina.
    refetchInterval: (current) => (check && current.state.data && checkState(current.state.data.sources, check, Math.max(current.state.dataUpdatedAt, current.state.errorUpdatedAt)).running ? CHECK_EVERY_MS : false) });
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [checkError, setCheckError] = useState('');
  const data = query.data;

  async function decide(change: LawPenalChange, body: LawPenalDecision) {
    if (saving) return;
    setSaving(true); setError(null); setNotice('');
    try {
      const saved = await (await lawSend('PUT', `${PATH}/${change.id}/decision`, body)).json() as LawPenalWatch;
      getLawQueryClient().setQueryData(lawQueryKey(PATH), saved);
      setNotice(body.decision === 'applied' ? `Pena nova em uso: ${change.law}, art. ${change.article}. A prescrição dos processos já foi refeita.` : `Mudança registrada sem efeito na pena: ${change.law}, art. ${change.article}.`);
      await Promise.all([invalidateLaw('/processes'), invalidateLaw('/penal-provisions')]);
    } catch (failure) {
      setError({ id: change.id, text: failure instanceof LawApiError && failure.code === 'invalid_penal_decision'
        ? 'Confira a vigência: ela não pode ser futura nem anterior à última redação já cadastrada.' : 'Não foi possível salvar. O que você digitou continua aqui.' });
    } finally { setSaving(false); }
  }

  async function verify() {
    if (checking?.running) return;
    setNotice(''); setCheckError('');
    try {
      const { requestedAt } = await (await lawSend('POST', `${PATH}/check`)).json() as { requestedAt: string };
      setCheck({ requestedAt, until: Date.now() + CHECK_FOR_MS });
      void query.refetch();
    } catch (failure) {
      setCheckError(failure instanceof LawApiError && failure.code === 'penal_watch_recent' ? 'As leis foram lidas há menos de cinco minutos. Aguarde um pouco para pedir de novo.' : 'Não foi possível pedir a leitura agora.');
    }
  }
  const checking = check && data ? checkState(data.sources, check, Math.max(query.dataUpdatedAt, query.errorUpdatedAt)) : null;

  const pending = data?.changes.filter((change) => change.decision === null) ?? [];
  const failed = data?.sources.filter(sourceFailed) ?? [];
  const decided = data?.changes.filter((change) => change.decision !== null) ?? [];
  const failing = data?.sources.filter((source) => source.failing) ?? [];
  return (
    <section className="perm-card un-card" aria-labelledby="un-laws-title">
      <h2 id="un-laws-title">Leis penais acompanhadas</h2>
      <p className="un-sub">O sistema lê o texto no Planalto uma vez por dia. Quando um artigo muda, propõe a pena nova, e ela só vale depois da confirmação da chefia ou da magistrada.</p>
      {notice && <p className="permissions-live-notice" role="status">{notice}</p>}
      {query.isError && !data ? <p className="panel-error" role="alert">Não foi possível carregar as leis acompanhadas. Atualize a página.</p> : !data ? <LoadingState variant="lines" label="Carregando…" /> : <>
        {failing.length > 0 && <p className="un-law-warn" role="alert">Sem leitura há mais de três dias: {failing.map((source) => source.name).join(', ')}. Confira no Planalto se houve mudança.</p>}
        {pending.length === 0 && <p className="un-empty">Nenhuma mudança à espera de confirmação.</p>}
        {pending.map((change) => <Change key={change.id} change={change} canDecide={data.canDecide} saving={saving} error={error?.id === change.id ? error.text : null} onDecide={(body) => void decide(change, body)} />)}
        {decided.length > 0 && (
          <details className="un-law"><summary>Mudanças já decididas ({decided.length})</summary>
            <ul>{decided.map((change) => (
              <li key={change.id}>{change.law}, art. {change.article}, percebida em {formatCourtDate(change.detectedAt)}: {change.decision === 'applied' ? 'pena nova em uso' : 'não alterou a pena'}
                {data.canDecide && change.decision === 'applied' && <> <button type="button" className="un-law-link" disabled={saving} onClick={() => void decide(change, dismissed)}>Desfazer</button></>}</li>
            ))}</ul>
          </details>
        )}
        <details className="un-law" open={failed.length > 0 || checking !== null}><summary>Última leitura de cada lei{failed.length > 0 && ` (${failed.length === 1 ? '1 com falha' : `${failed.length} com falha`})`}</summary>
          <ul>{data.sources.map((source) => (
            <li key={source.code}><a href={source.url} target="_blank" rel="noreferrer">{source.name}</a>: {source.checkedAt ? `lida em ${formatCourtMoment(source.checkedAt)}` : 'ainda não lida'}
              {sourceFailed(source) && <span className="un-law-fail">. A tentativa de {formatCourtMoment(source.attemptedAt!)} falhou: {source.failure}</span>}</li>
          ))}</ul>
        </details>
        {data.canDecide && (
          <div className="un-law-check">
            <button type="button" className="fs-btn act-retry act-sm" disabled={checking?.running ?? false} onClick={() => void verify()}>{checking?.running ? 'Verificando…' : 'Verificar agora'}</button>
            <span role="status">{checking?.text ?? ''}{checking?.running && query.isError && ' A tela não está conseguindo acompanhar; a leitura segue no servidor.'}</span>
            {checkError && <span className="panel-error" role="alert">{checkError}</span>}
          </div>
        )}
      </>}
    </section>
  );
}

function Change({ change, canDecide, saving, error, onDecide }: { change: LawPenalChange; canDecide: boolean; saving: boolean; error: string | null; onDecide: (body: LawPenalDecision) => void }) {
  const [drafts, setDrafts] = useState(() => draftOf(change));
  const [effectiveOn, setEffectiveOn] = useState('');
  const [by, setBy] = useState(() => lawCitedIn(change.after, change.before));
  const [problem, setProblem] = useState<string | null>(null);
  const edit = (code: string, patch: Partial<(typeof drafts)[number]>) => { setProblem(null); setDrafts((list) => list.map((item) => (item.code === code ? { ...item, ...patch } : item))); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = decisionOf(drafts, effectiveOn, by);
    if ('problem' in result) setProblem(result.problem); else { setProblem(null); onDecide(result.body); }
  };
  const title = `${change.law}, art. ${change.article}`;
  return (
    <article className="un-law un-law--open" aria-label={title}>
      <h3>{title}</h3>
      <p>{LAW_PENAL_CHANGE_KIND_LABELS[change.kind]}. Percebida em {formatCourtDate(change.detectedAt)}. <a href={change.url} target="_blank" rel="noreferrer">Abrir no Planalto</a></p>
      {change.before !== null && <details><summary>Texto anterior</summary><p className="un-law-text">{change.before}</p></details>}
      <details><summary>Texto novo</summary><p className="un-law-text">{change.after ?? 'O artigo não está mais no texto da lei.'}</p></details>
      {change.kind === 'rule' && <p className="un-law-warn">Este artigo define a própria conta da prescrição ou da multa. Avise o suporte: o sistema precisa ser atualizado, e até lá confira os prazos à mão.</p>}
      {canDecide && change.kind === 'rule' && <div className="permissions-form-actions"><button type="button" className="fs-btn act-mark" disabled={saving} onClick={() => onDecide(dismissed)}>Estou ciente</button></div>}
      {canDecide && change.kind !== 'rule' && (
        <form aria-label={`Confirmar a mudança: ${title}`} onSubmit={submit}>
          <div className="un-law-row">
            <label>Lei que mudou o artigo<input type="text" maxLength={60} value={by} placeholder="Lei nº …" onChange={(event) => { setProblem(null); setBy(event.target.value); }} /></label>
            <label>Em vigor desde<input type="date" max={todayInCourt()} value={effectiveOn} onChange={(event) => { setProblem(null); setEffectiveOn(event.target.value); }} /></label>
          </div>
          {drafts.map((item, index) => (
            <fieldset key={item.code} className="un-law-provision">
              <legend><label><input type="checkbox" checked={item.include} onChange={(event) => edit(item.code, { include: event.target.checked })} />{change.provisions[index]!.name ? `${change.provisions[index]!.name}, ${item.device}` : item.device}</label></legend>
              <p>Hoje: {rangeText(change.provisions[index]!.currentMinDays, change.provisions[index]!.currentMaxDays)}.{!change.provisions[index]!.read && ' O texto não traz a pena por extenso: se a mudança a afeta, marque e informe.'}</p>
              {item.include && <>
                {!change.provisions[index]!.name && <label>Nome do crime<input type="text" maxLength={160} value={item.name} onChange={(event) => edit(item.code, { name: event.target.value })} /></label>}
                <PenaltyField legend="Pena mínima" value={item.minDays} onChange={(minDays) => edit(item.code, { minDays })} />
                <PenaltyField legend="Pena máxima" value={item.maxDays} onChange={(maxDays) => edit(item.code, { maxDays })} />
              </>}
            </fieldset>
          ))}
          {(problem ?? error) && <p className="panel-error" role="alert">{problem ?? error}</p>}
          <div className="permissions-form-actions">
            <button type="button" className="fs-btn act-clear" disabled={saving} onClick={() => onDecide(dismissed)}>Não altera a pena</button>
            {drafts.length > 0 && <button type="submit" className="fs-btn act-confirm" disabled={saving}>Confirmar pena nova</button>}
          </div>
        </form>
      )}
    </article>
  );
}
