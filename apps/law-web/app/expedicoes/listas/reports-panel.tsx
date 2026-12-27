'use client';

import { LAW_CONTROL_REPORT_STATUS_LABELS, type LawControlList, type LawControlReport } from '@fokus/contracts';
import { Button, Dialog, EmptyState, LoadingState, StateCard, buttonClassName } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence } from 'motion/react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { formatCivilDay, formatCourtMoment, todayInCourt } from '../../../lib/dates';
import { lawApiBaseUrl, lawSend } from '../../../lib/law-api';
import { invalidateLaw, lawQuery } from '../../../lib/law-query';
import { controlListFailure, previousMonth, reportName } from './control-lists-model';

const reportsPath = (list: LawControlList) => `/control-lists/${encodeURIComponent(list.id)}/reports`;
const pdfUrl = (list: LawControlList, report: LawControlReport) => `${lawApiBaseUrl}${reportsPath(list)}/${encodeURIComponent(report.id)}/file`;

/** Relações em PDF da lista (Jorge, 27/12/2026): preparo, conferência e aprovação pela chefia. Nada é enviado por aqui. */
export function ReportsPanel({ list, settings }: { list: LawControlList; settings: string | null }) {
  const base = reportsPath(list);
  const query = useQuery({ ...lawQuery<{ today: string; reports: LawControlReport[] }>(base), staleTime: 0 });
  const [checking, setChecking] = useState<LawControlReport | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const done = (message: string) => { setChecking(null); setNotice(message); void invalidateLaw(base); };

  async function prepare({ from, to }: { from: string; to: string }) {
    if (saving) return;
    setSaving(true); setProblem(''); setNotice('');
    try {
      const report = await (await lawSend('POST', base, { from, to })).json() as LawControlReport;
      done(`${reportName(report)}, versão ${report.version}: pronta para conferência.`);
    } catch (error) { setProblem(controlListFailure(error)); } finally { setSaving(false); }
  }
  return (
    <section className="tasks-panel cl-panel law-glass" aria-label={`Relações de ${list.name}`}>
      <div className="cl-summary">
        {list.report ? <p>Para {list.report.recipient}. {list.report.day === null ? 'A relação só é preparada quando alguém pede.' : `Todo dia ${list.report.day}, o sistema prepara a do mês anterior e avisa a chefia.`}</p>
          : <p>Esta lista ainda não gera relação. {settings ? <Link href={settings}>Definir o destinatário e as colunas</Link> : 'A chefia define o destinatário e as colunas em Expedições, Listas.'}</p>}
        <p>O sistema não envia a relação. Depois de aprovada, abra o PDF e encaminhe pelo meio usado hoje.</p>
      </div>
      {list.report && <PrepareForm saving={saving} onSubmit={(period) => void prepare(period)} />}
      {notice && <p className="cl-notice" role="status">{notice}</p>}
      {problem && <p className="panel-error cl-problem" role="alert">{problem}</p>}
      {!query.data ? (query.isError ? (
        <StateCard tone="alert" title="Não foi possível carregar as relações"><p>Nenhuma informação foi alterada.</p><Button action="retry" onClick={() => void query.refetch()}>Tentar de novo</Button></StateCard>
      ) : <LoadingState variant="lines" count={4} label="Carregando as relações…" />) : query.data.reports.length === 0 ? (
        <EmptyState title="Nenhuma relação preparada"><p>{list.report ? 'Escolha o período acima. Mês sem registros também gera a relação, negativa.' : 'Configure a relação para começar.'}</p></EmptyState>
      ) : (
        <ul className="cl-reports" aria-label="Relações preparadas">
          {query.data.reports.map((report) => (
            <li key={report.id}>
              <h3>{reportName(report)} <span className="cl-tag" data-status={report.status}>{LAW_CONTROL_REPORT_STATUS_LABELS[report.status]}</span></h3>
              <p>Versão {report.version}{report.rectifies === null ? '' : `, retifica a versão ${report.rectifies}`}. {report.records === 0 ? 'Sem registros no período' : `${report.records} ${report.records === 1 ? 'registro' : 'registros'}`}. Preparada por {report.preparedBy} em {formatCourtMoment(report.preparedAt)}.</p>
              {report.decidedAt && <p>{report.status === 'approved' ? 'Aprovada' : 'Devolvida'} por {report.decidedBy} em {formatCourtMoment(report.decidedAt)}.{report.returnReason ? ` Motivo: ${report.returnReason}` : ''}</p>}
              {report.outdated && <p className="cl-warn">{report.status === 'approved' ? 'Os registros do período mudaram depois da aprovação. Prepare a retificadora.' : 'Um registro ou a configuração mudou depois do preparo. Esta versão não pode ser aprovada.'}</p>}
              <div className="cl-actions">
                {report.status === 'pending' && !report.outdated && <Button action="confirm" small aria-label={`Conferir ${reportName(report)}`} onClick={() => { setNotice(''); setProblem(''); setChecking(report); }}>Conferir</Button>}
                {list.report && report.latest && (report.outdated || report.status === 'returned') && <Button action="confirm" small isDisabled={saving} aria-label={`Preparar nova versão de ${reportName(report)}`} onClick={() => void prepare(report)}>Preparar nova versão</Button>}
                {report.pdfHash && <a className={buttonClassName('open', undefined, true)} href={pdfUrl(list, report)} target="_blank" rel="noopener noreferrer" aria-label={`Abrir PDF de ${reportName(report)}, versão ${report.version}, em outra aba`}>Abrir PDF</a>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <AnimatePresence>
        {checking && <CheckDialog key="check" list={list} report={checking} onClose={() => setChecking(null)} onDone={done} />}
      </AnimatePresence>
    </section>
  );
}

function PrepareForm({ saving, onSubmit }: { saving: boolean; onSubmit: (period: { from: string; to: string }) => void }) {
  const today = todayInCourt();
  const [from, setFrom] = useState(() => previousMonth(today).from);
  const [to, setTo] = useState(() => previousMonth(today).to);
  return (
    <form className="cl-prepare" aria-label="Preparar relação" onSubmit={(event) => { event.preventDefault(); onSubmit({ from, to }); }}>
      <label>De<input type="date" required max={to || today} value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>Até<input type="date" required min={from} max={today} value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <Button action="create" type="submit" isDisabled={saving}>Preparar relação</Button>
    </form>
  );
}

function CheckDialog({ list, report, onClose, onDone }: { list: LawControlList; report: LawControlReport; onClose: () => void; onDone: (message: string) => void }) {
  const [opened, setOpened] = useState(false);
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const name = `${reportName(report)}, versão ${report.version}`;
  const title = returning ? 'Devolver relação' : 'Conferir relação';
  async function send(action: 'approve' | 'return', body: unknown, message: string) {
    if (saving) return;
    setSaving(true); setProblem('');
    try { await lawSend('POST', `${reportsPath(list)}/${encodeURIComponent(report.id)}/${action}`, body); onDone(message); } catch (error) {
      setProblem(controlListFailure(error)); setSaving(false);
      // A lista atrás da janela passa a mostrar a situação real da versão.
      void invalidateLaw(reportsPath(list));
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (returning) void send('return', { reason: reason.trim() }, `${name}: devolvida.`);
    else if (opened) void send('approve', { pdfHash: report.pdfHash }, `${name}: aprovada. Nada foi enviado.`);
  }
  return (
    <Dialog placement="center" className="cl-dialog" aria-label={title} onDismiss={onClose} canDismiss={() => !saving}>
      <h2>{title}</h2>
      <form className="cl-form" onSubmit={submit}>
        {returning ? <>
          <p className="panel-note">{name}. Corrija os registros e prepare uma nova versão. O arquivo desta deixa de existir.</p>
          <label>O que precisa mudar<textarea required autoFocus rows={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        </> : <>
          <dl className="cl-facts">
            <div><dt>Relação</dt><dd>{name}</dd></div>
            <div><dt>Destinatário</dt><dd>{report.recipient}</dd></div>
            <div><dt>Período</dt><dd>{formatCivilDay(report.from)} a {formatCivilDay(report.to)}</dd></div>
            <div><dt>Registros</dt><dd>{report.records === 0 ? 'Nenhum: relação negativa' : report.records}</dd></div>
            <div><dt>O que o PDF mostra</dt><dd>{report.columns.join(', ')}</dd></div>
          </dl>
          {report.restricted > 0 && <p className="cl-warn">{report.restricted === 1 ? '1 registro é de processo' : `${report.restricted} registros são de processos`} em sigilo de grau 2 a 5. Confirme se o destinatário pode receber essa informação.</p>}
          <a className={buttonClassName('open')} href={pdfUrl(list, report)} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}>Abrir PDF em outra aba</a>
          <p className="panel-note">{opened ? 'A aprovação vale para este arquivo e não o envia. Depois, encaminhe o PDF pelo meio usado hoje.' : 'Abra e confira o PDF para poder aprovar.'}</p>
        </>}
        {problem && <p className="panel-error" role="alert">{problem}</p>}
        <div className="cl-actions">
          <Button action="cancel" isDisabled={saving} onClick={returning ? () => { setReturning(false); setProblem(''); } : onClose}>{returning ? 'Voltar' : 'Fechar'}</Button>
          {!returning && <Button action="interrupt" isDisabled={saving} onClick={() => { setProblem(''); setReturning(true); }}>Devolver</Button>}
          <Button action="confirm" type="submit" isDisabled={saving || (returning ? !reason.trim() : !opened)}>{returning ? 'Devolver relação' : 'Aprovar'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
