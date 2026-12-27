'use client';

import { LAW_CONTROL_REPORT_DELIVERY_LABELS, LAW_CONTROL_REPORT_KEEP_MONTHS, LAW_CONTROL_REPORT_STATUS_LABELS, type LawControlList, type LawControlReport } from '@fokus/contracts';
import { Button, Dialog, EmptyState, LoadingState, StateCard, buttonClassName } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence } from 'motion/react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { formatCivilDay, formatCourtMoment, todayInCourt } from '../../../lib/dates';
import { lawApiBaseUrl, lawSend } from '../../../lib/law-api';
import { invalidateLaw, lawQuery } from '../../../lib/law-query';
import { controlListFailure, isCourtEmail, previousMonth, reportName, sendFailure } from './control-lists-model';

const reportsPath = (list: LawControlList) => `/control-lists/${encodeURIComponent(list.id)}/reports`;
const pdfUrl = (list: LawControlList, report: LawControlReport) => `${lawApiBaseUrl}${reportsPath(list)}/${encodeURIComponent(report.id)}/file`;

/** Relações em PDF da lista (Jorge, 27/12/2026): preparo, conferência, aprovação e envio. Com endereço na lista e e-mail ligado, a aprovação envia. */
export function ReportsPanel({ list, canReveal, settings }: { list: LawControlList; canReveal: boolean; settings: string | null }) {
  const base = reportsPath(list);
  const query = useQuery({ ...lawQuery<{ today: string; sender: string | null; headerMissing: string[]; reports: LawControlReport[] }>(base), staleTime: 0,
    refetchInterval: (current) => (current.state.data?.reports.some((report) => report.delivery?.status === 'queued' || report.delivery?.status === 'sending') ? 20_000 : false) });
  const sender = query.data?.sender ?? null;
  const readable = (report: LawControlReport) => canReveal || !report.documents;
  const [checking, setChecking] = useState<LawControlReport | null>(null);
  const [sending, setSending] = useState<LawControlReport | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const done = (message: string) => { setChecking(null); setSending(null); setNotice(message); void invalidateLaw(base); };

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
        {query.data && list.report && <p>{sender && list.report.email ? `A aprovação envia o PDF de ${sender} para ${list.report.email}.`
          : `A aprovação não envia nada: ${sender ? 'falta o e-mail do destinatário nas configurações da lista' : 'o envio por e-mail está desligado no servidor'}. Abra o PDF e encaminhe pelo meio usado hoje.`}</p>}
        {query.data && query.data.headerMissing.length > 0 && <p className="cl-warn">Falta no cabeçalho do PDF: {query.data.headerMissing.join(', ')}. Preencha em <Link href="/sistema/unidade">Sistema, Unidade</Link>.</p>}
        <p>O PDF aprovado fica guardado por {LAW_CONTROL_REPORT_KEEP_MONTHS} meses.</p>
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
              {report.delivery && <p className={report.delivery.status === 'failed' || report.delivery.status === 'unknown' ? 'cl-warn' : undefined}>{LAW_CONTROL_REPORT_DELIVERY_LABELS[report.delivery.status]}{report.delivery.sentAt ? ` em ${formatCourtMoment(report.delivery.sentAt)}` : ''}, para {report.email}.
                {report.delivery.code ? ` Motivo: ${sendFailure(report.delivery.code)}.` : ''}{report.delivery.status === 'unknown' ? ' Pergunte ao destinatário se recebeu antes de enviar de novo.' : ''}</p>}
              {report.expiredAt && <p>PDF apagado em {formatCourtMoment(report.expiredAt)}, ao fim da guarda.</p>}
              {report.pdfHash && !readable(report) && <p className="cl-warn">O PDF mostra CPF, e seu perfil não pode ver documentos inteiros.</p>}
              {report.outdated && <p className="cl-warn">{report.status === 'approved' ? 'Os registros do período mudaram depois da aprovação. Prepare a retificadora.' : 'Um registro ou a configuração mudou depois do preparo. Esta versão não pode ser aprovada.'}</p>}
              <div className="cl-actions">
                {report.status === 'pending' && !report.outdated && readable(report) && <Button action="confirm" small aria-label={`Conferir ${reportName(report)}`} onClick={() => { setNotice(''); setProblem(''); setChecking(report); }}>Conferir</Button>}
                {list.report && report.latest && (report.outdated || report.status === 'returned') && <Button action="confirm" small isDisabled={saving} aria-label={`Preparar nova versão de ${reportName(report)}`} onClick={() => void prepare(report)}>Preparar nova versão</Button>}
                {sender && readable(report) && report.status === 'approved' && report.latest && report.email && report.pdfHash && (!report.delivery || report.delivery.status === 'failed' || report.delivery.status === 'unknown') && <Button action="confirm" small aria-label={`${report.delivery ? 'Enviar de novo' : 'Enviar'} ${reportName(report)}`} onClick={() => { setNotice(''); setProblem(''); setSending(report); }}>{report.delivery ? 'Enviar de novo' : 'Enviar'}</Button>}
                {report.pdfHash && readable(report) && <a className={buttonClassName('open', undefined, true)} href={pdfUrl(list, report)} target="_blank" rel="noopener noreferrer" aria-label={`Abrir PDF de ${reportName(report)}, versão ${report.version}, em outra aba`}>Abrir PDF</a>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <AnimatePresence>
        {checking && <CheckDialog key="check" list={list} report={checking} sender={sender} onClose={() => setChecking(null)} onDone={done} />}
        {sending && sender && <SendDialog key="send" list={list} report={sending} sender={sender} onClose={() => setSending(null)} onDone={done} />}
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

/** Para onde vai e de onde sai, com o aviso de endereço de fora do Judiciário. */
function Route({ sender, email }: { sender: string; email: string }) {
  return <>
    <p className="cl-route">O PDF sai de <strong>{sender}</strong> para <strong>{email}</strong>.</p>
    {!isCourtEmail(email) && <p className="cl-warn">O endereço do destinatário não termina em .jus.br. Confirme antes de enviar.</p>}
  </>;
}

function SendDialog({ list, report, sender, onClose, onDone }: { list: LawControlList; report: LawControlReport; sender: string; onClose: () => void; onDone: (message: string) => void }) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const name = `${reportName(report)}, versão ${report.version}`;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setProblem('');
    try { await lawSend('POST', `${reportsPath(list)}/${encodeURIComponent(report.id)}/send`, { pdfHash: report.pdfHash }); onDone(`${name}: envio em andamento.`); } catch (error) {
      setProblem(controlListFailure(error)); setSaving(false); void invalidateLaw(reportsPath(list));
    }
  }
  return (
    <Dialog placement="center" className="cl-dialog" aria-label="Enviar relação" onDismiss={onClose} canDismiss={() => !saving}>
      <h2>Enviar relação</h2>
      <form className="cl-form" onSubmit={(event) => void submit(event)}>
        <p className="panel-note">{name}.</p>
        <Route sender={sender} email={report.email!} />
        {report.delivery?.status === 'unknown' && <p className="cl-warn">O envio anterior pode ter chegado. Se chegou, o destinatário receberá a relação duas vezes.</p>}
        {problem && <p className="panel-error" role="alert">{problem}</p>}
        <div className="cl-actions"><Button action="cancel" isDisabled={saving} onClick={onClose}>Fechar</Button><Button action="confirm" type="submit" isDisabled={saving}>Enviar</Button></div>
      </form>
    </Dialog>
  );
}

function CheckDialog({ list, report, sender, onClose, onDone }: { list: LawControlList; report: LawControlReport; sender: string | null; onClose: () => void; onDone: (message: string) => void }) {
  const [opened, setOpened] = useState(false);
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const name = `${reportName(report)}, versão ${report.version}`;
  const sends = Boolean(sender && report.email);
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
    else if (opened) void send('approve', { pdfHash: report.pdfHash, send: sends }, `${name}: aprovada. ${sends ? 'Envio em andamento.' : 'Nada foi enviado.'}`);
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
          {report.restricted > 0 && <p className="cl-warn">{report.restricted === 1 ? '1 registro é de processo' : `${report.restricted} registros são de processos`} ou pessoa em sigilo de grau 2 a 5. Confirme se o destinatário pode receber essa informação.</p>}
          <a className={buttonClassName('open')} href={pdfUrl(list, report)} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}>Abrir PDF em outra aba</a>
          {sends && <Route sender={sender!} email={report.email!} />}
          <p className="panel-note">{opened ? sends ? 'A aprovação vale para este arquivo e o envia em seguida. Depois de enviado, não há como desfazer.' : 'A aprovação vale para este arquivo e não o envia. Depois, encaminhe o PDF pelo meio usado hoje.' : 'Abra e confira o PDF para poder aprovar.'}</p>
        </>}
        {problem && <p className="panel-error" role="alert">{problem}</p>}
        <div className="cl-actions">
          <Button action="cancel" isDisabled={saving} onClick={returning ? () => { setReturning(false); setProblem(''); } : onClose}>{returning ? 'Voltar' : 'Fechar'}</Button>
          {!returning && <Button action="interrupt" isDisabled={saving} onClick={() => { setProblem(''); setReturning(true); }}>Devolver</Button>}
          <Button action="confirm" type="submit" isDisabled={saving || (returning ? !reason.trim() : !opened)}>{returning ? 'Devolver relação' : sends ? 'Aprovar e enviar' : 'Aprovar'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
