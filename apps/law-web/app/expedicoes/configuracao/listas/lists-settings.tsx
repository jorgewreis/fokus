'use client';

import { LAW_CONTROL_LIST_FIELD_TYPES, LAW_CONTROL_LIST_FIELD_TYPE_LABELS, LAW_CONTROL_LIST_MAX_FIELDS, LAW_CONTROL_REPORT_EMAIL_PATTERN, LAW_CONTROL_LIST_TEMPLATES, lawCompetenceOffers, type LawCompetenceCode, type LawControlList, type LawControlListFieldType,
  type LawControlListInput } from '@fokus/contracts';
import { Button, EmptyState, LoadingState, PageShell, StateCard, useConfirm } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { lawSend } from '../../../../lib/law-api';
import { invalidateLaw, lawQuery } from '../../../../lib/law-query';
import { useUnitCompetences } from '../../../../lib/unit-competences';
import { useLawSession } from '../../../session-context';
import { ReportFields, type ReportDraft } from './report-fields';
import { ReviewSectorField } from './review-sector-field';
import { controlListFailure } from '../../listas/control-lists-model';
import '../../../tasks/tasks.css';
import '../../listas/control-lists.css';

type Editing = { list: LawControlList | null; draft: LawControlListInput };
const blank: LawControlListInput = { name: '', description: null, source: 'manual', reviewDays: null, alertDays: null, fields: [], closeReasons: ['Término da medida'] };

/** Configuração das listas de controle: a chefia cria, ajusta e arquiva as da unidade. */
export function ListsSettings() {
  const { authorization } = useLawSession();
  const permissions = (authorization?.permissions ?? []) as readonly string[];
  const allowed = Boolean(authorization?.moduleEnabled && ['work.catalog.manage', 'work.read', 'process.read', 'person.read'].every((item) => permissions.includes(item)));
  return (
    <PageShell className="tasks control-lists">
      <header className="tasks-heading cl-heading">
        <div>
          <h1>Listas</h1>
          <p>Crie as listas que a unidade acompanha. O prazo de revisão novo vale para os próximos registros; na de réus presos, vale na hora.</p>
        </div>
      </header>
      {allowed ? <Board /> : <StateCard title="Sem permissão para configurar as listas"><p>Somente a chefia e o administrador criam e alteram as listas de controle.</p></StateCard>}
    </PageShell>
  );
}

function Board() {
  const confirm = useConfirm();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const query = useQuery({ ...lawQuery<{ lists: LawControlList[] }>('/control-lists?archived=true'), staleTime: 0 });
  const competences = useUnitCompetences()?.competences.filter((item) => item.status === 'active').map((item) => item.code);
  if (!query.data) {
    return query.isError ? <StateCard tone="alert" title="Não foi possível carregar as listas"><p>Nenhuma informação foi alterada.</p><Button action="retry" onClick={() => void query.refetch()}>Tentar de novo</Button></StateCard>
      : <LoadingState variant="lines" label="Carregando as listas…" count={4} />;
  }
  const { lists } = query.data;
  const active = lists.filter((list) => !list.archived);
  const hasCustody = active.some((list) => list.source === 'custody');
  const open = (next: Editing) => { setNotice(''); setProblem(''); setEditing(next); };
  async function archive(list: LawControlList) {
    if (!list.archived && !await confirm({ title: `Arquivar ${list.name}?`, message: 'A lista sai da tela de Expedições. Os registros e o histórico são mantidos, e ela pode ser reativada aqui.', confirmLabel: 'Arquivar lista' })) return;
    setProblem(''); setNotice('');
    try {
      await lawSend('POST', `/control-lists/${encodeURIComponent(list.id)}/${list.archived ? 'restore' : 'archive'}`);
      await invalidateLaw('/control-lists');
      setNotice(`${list.name}: lista ${list.archived ? 'reativada' : 'arquivada'}.`);
    } catch (error) { setProblem(controlListFailure(error)); }
  }
  if (editing) {
    return <ListForm key={editing.list?.id ?? editing.draft.name} {...editing} competences={competences ?? []} onCancel={() => setEditing(null)}
      onSaved={(name) => { setNotice(`${name}: lista salva.`); setEditing(null); }} />;
  }
  return (
    <>
      {notice && <p className="cl-notice" role="status">{notice}</p>}
      {problem && <p className="panel-error" role="alert">{problem}</p>}
      <section className="cl-start" aria-labelledby="cl-start-title">
        <h2 id="cl-start-title">Criar lista</h2>
        <div>
          {LAW_CONTROL_LIST_TEMPLATES.filter((item) => !(item.source === 'custody' && hasCustody) && (!competences || lawCompetenceOffers('controlLists', item.key, competences))).map(({ key, ...draft }) => (
            <button key={key} type="button" onClick={() => open({ list: null, draft })}><strong>{draft.name}</strong><span>{draft.description}</span></button>
          ))}
          <button type="button" onClick={() => open({ list: null, draft: blank })}><strong>Em branco</strong><span>Defina nome, colunas e revisão.</span></button>
        </div>
      </section>
      {lists.length === 0 ? <EmptyState title="Nenhuma lista criada"><p>Escolha um modelo pronto acima ou comece em branco.</p></EmptyState> : (
        <ul className="cl-cards" aria-label="Listas da unidade">
          {lists.map((list) => (
            <li key={list.id} data-archived={list.archived || undefined}>
              <h2>{list.name}</h2>
              <p>{list.archived ? 'Arquivada' : `${list.counts.active} ${list.counts.active === 1 ? 'registro ativo' : 'registros ativos'}`} · {list.reviewDays === null ? 'sem revisão periódica' : `revisão a cada ${list.reviewDays} dias`}{list.reviewSector && list.reviewDays !== null ? `, recebida por ${list.reviewSector.name}` : ''}</p>
              {list.fields.length > 0 && <p>Colunas: {list.fields.map((field) => field.label).join(', ')}</p>}
              <div className="cl-actions">
                {!list.archived && <Button action="edit" small aria-label={`Alterar ${list.name}`} onClick={() => open({ list, draft: list })}>Alterar</Button>}
                <Button action={list.archived ? 'confirm' : 'interrupt'} small aria-label={`${list.archived ? 'Reativar' : 'Arquivar'} ${list.name}`} onClick={() => void archive(list)}>{list.archived ? 'Reativar' : 'Arquivar'}</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

type FieldDraft = { key: number; id?: string; label: string; type: LawControlListFieldType; options: string };
const lines = (value: string) => value.split('\n').map((item) => item.trim()).filter(Boolean);

function ListForm({ list, draft, competences, onCancel, onSaved }: Editing & { competences: readonly LawCompetenceCode[]; onCancel: () => void; onSaved: (name: string) => void }) {
  const custody = draft.source === 'custody';
  const nextKey = useRef(draft.fields.length);
  const [name, setName] = useState(draft.name);
  const [description, setDescription] = useState(draft.description ?? '');
  const [reviewDays, setReviewDays] = useState(draft.reviewDays === null ? '' : String(draft.reviewDays));
  const [alertDays, setAlertDays] = useState(draft.alertDays === null ? '' : String(draft.alertDays));
  const [fields, setFields] = useState<FieldDraft[]>(() => draft.fields.map((field, key) => ({ key, id: field.id, label: field.label, type: field.type, options: (field.options ?? []).join('\n') })));
  const [reasons, setReasons] = useState(draft.closeReasons.join('\n'));
  const [sector, setSector] = useState(draft.reviewSector ?? null);
  const [report, setReport] = useState<ReportDraft>(() => ({ enabled: Boolean(draft.report), recipient: draft.report?.recipient ?? '', email: draft.report?.email ?? '', day: draft.report?.day ? String(draft.report.day) : '', columns: draft.report?.columns ?? ['cnj', 'person', 'entered'] }));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const change = (key: number, patch: Partial<FieldDraft>) => setFields((current) => current.map((field) => (field.key === key ? { ...field, ...patch } : field)));
  const digits = (value: string) => value.replace(/\D/g, '').slice(0, 4);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!custody && report.enabled && report.columns.length === 0) { setProblem('Marque ao menos uma informação para a relação em PDF.'); return; }
    if (!custody && report.enabled && report.email.trim() && !new RegExp(LAW_CONTROL_REPORT_EMAIL_PATTERN).test(report.email.trim())) { setProblem('Confira o e-mail do destinatário: use um só endereço, sem nome nem espaços.'); return; }
    setSaving(true); setProblem('');
    const body: LawControlListInput = {
      name: name.trim(), description: description.trim() || null, source: draft.source, reviewDays: reviewDays ? Number(reviewDays) : null, alertDays: reviewDays ? Number(alertDays || 0) : null,
      fields: fields.map((field) => ({ ...(field.id ? { id: field.id } : {}), label: field.label.trim(), type: field.type, options: field.type === 'option' ? lines(field.options) : [] })),
      closeReasons: custody ? [] : lines(reasons), reviewSector: reviewDays && sector ? { spaceId: sector.spaceId, id: sector.id } : null,
      report: !custody && report.enabled ? { recipient: report.recipient.trim(), email: report.email.trim() || null, day: report.day ? Number(report.day) : null, columns: report.columns } : null,
    };
    try {
      await lawSend(list ? 'PUT' : 'POST', list ? `/control-lists/${encodeURIComponent(list.id)}` : '/control-lists', body);
      await invalidateLaw('/control-lists');
      onSaved(body.name);
    } catch (error) { setProblem(controlListFailure(error)); setSaving(false); }
  }
  return (
    <form className="cl-form cl-settings-form" aria-label={list ? `Alterar ${list.name}` : 'Nova lista'} onSubmit={(event) => void submit(event)}>
      <h2>{list ? 'Alterar lista' : 'Nova lista'}</h2>
      {custody && <p className="panel-note">Esta lista se preenche sozinha com as prisões registradas na ficha dos processos. A revisão é contada na prisão preventiva.</p>}
      <label>Nome<input required autoFocus maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>Descrição (opcional)<input maxLength={300} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <div className="cl-pair">
        <label>Revisão a cada (dias)<input inputMode="numeric" placeholder="Sem revisão" value={reviewDays} onChange={(event) => setReviewDays(digits(event.target.value))} /></label>
        <label>Avisar antes (dias)<input inputMode="numeric" disabled={!reviewDays} value={reviewDays ? alertDays : ''} onChange={(event) => setAlertDays(digits(event.target.value))} /></label>
      </div>
      {reviewDays && <ReviewSectorField current={list?.reviewSector ?? null} value={sector} onChange={setSector} />}
      {!custody && <>
        <fieldset>
          <legend>Colunas adicionais</legend>
          <p className="panel-note">Pessoa, processo, data-base e revisão já fazem parte da lista.</p>
          {fields.map((field, index) => (
            <div key={field.key} className="cl-field" role="group" aria-label={`Coluna ${index + 1}`}>
              <label>Nome da coluna<input required maxLength={60} value={field.label} onChange={(event) => change(field.key, { label: event.target.value })} /></label>
              <label>Tipo<select disabled={Boolean(field.id)} value={field.type} onChange={(event) => change(field.key, { type: event.target.value as LawControlListFieldType })}>{LAW_CONTROL_LIST_FIELD_TYPES.map((type) => <option key={type} value={type}>{LAW_CONTROL_LIST_FIELD_TYPE_LABELS[type]}</option>)}</select></label>
              <Button action="delete" small aria-label={`Retirar coluna ${field.label || index + 1}`} onClick={() => setFields((current) => current.filter((item) => item.key !== field.key))}>Retirar</Button>
              {field.type === 'option' && <label className="cl-wide">Opções, uma por linha<textarea required rows={3} value={field.options} onChange={(event) => change(field.key, { options: event.target.value })} /></label>}
            </div>
          ))}
          {list && list.fields.length > fields.filter((field) => field.id).length && <p className="panel-note">A coluna retirada some da lista. O histórico dos registros é mantido.</p>}
          <Button action="add" small isDisabled={fields.length >= LAW_CONTROL_LIST_MAX_FIELDS} onClick={() => { nextKey.current += 1; const key = nextKey.current; setFields((current) => [...current, { key, label: '', type: 'text', options: '' }]); }}>Adicionar coluna</Button>
        </fieldset>
        <label>Motivos de encerramento, um por linha<textarea required rows={3} value={reasons} onChange={(event) => setReasons(event.target.value)} /></label>
        <ReportFields value={report} competences={competences} fields={fields.filter((field): field is FieldDraft & { id: string } => Boolean(field.id))} onChange={setReport} />
      </>}
      {problem && <p className="panel-error" role="alert">{problem}</p>}
      <div className="cl-actions"><Button action="cancel" isDisabled={saving} onClick={onCancel}>Cancelar</Button><Button action="confirm" type="submit" isDisabled={saving}>Salvar lista</Button></div>
    </form>
  );
}
