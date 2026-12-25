import { useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { count, type Label, moment, readable } from '../shared/format';
import { type Page, Pagination } from '../shared/pagination';
import { Alert, AreaHeader, Empty, LoadError, Panel, Status } from '../shared/parts';
import { type Action, useAction } from '../shared/use-action';
import { useRequest } from '../shared/use-request';
import { NOTICE_KINDS } from './format';
import { NoticeForm } from './notice-form';
import type { LawNotice } from './types';

const STATES: Record<LawNotice['state'], Label> = { agendado: ['Agendado', 'info'], no_ar: ['No ar', 'success'], encerrado: ['Encerrado', 'secondary'] };
const AWAITING = 'O Law ainda não confirmou; o envio se repete a cada 5 minutos.';

/** Avisos da equipe na faixa do topo do Fokus Law: escrever, acompanhar e encerrar. */
export function LawNotices({ context }: { context: PageContext }) {
    const [page, setPage] = useState(1);
    const [writing, setWriting] = useState(false);
    const newRef = useRef<HTMLButtonElement>(null);
    const { data, error, loading, retry } = useRequest<Page<LawNotice>>(context, `/backoffice/law-notices?page=${page}`, 'Não foi possível carregar os avisos.');
    const action = useAction(context, retry, 'a lista de avisos');

    const close = () => {
        setWriting(false);
        newRef.current?.focus();
    };
    const published = () => {
        setPage(1);
        close();
    };

    return (
        <>
            <AreaHeader context={context} area="Auditoria e saúde" title="Avisos no Law" description="A faixa que aparece no topo de todas as telas do Fokus Law, no período marcado.">
                <button ref={newRef} className="fs-btn fs-btn-primary" id="notice-new" type="button" aria-expanded={writing} onClick={() => { action.clear(); setWriting(true); }}>
                    <img src="/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png" alt="" />Novo aviso
                </button>
            </AreaHeader>
            {action.notice && <Alert {...action.notice} />}
            {writing && <NoticeForm context={context} action={action} awaiting={AWAITING} onPublished={published} onCancel={close} />}
            <Panel id="health-notices-title" title={data ? count(data.meta.total, 'aviso', 'avisos') : 'Avisos'} subtitle="Do mais recente ao mais antigo. Ninguém recebe e-mail nem mensagem.">
                {error ? <LoadError message={error} onRetry={retry} />
                    : !data ? <p className="backoffice-list-note" role="status">Carregando…</p>
                        : data.data.length === 0 ? <Empty>Nenhum aviso publicado ainda. Use “Novo aviso” para informar uma manutenção ou uma instabilidade.</Empty>
                            : <NoticeTable notices={data.data} loading={loading} action={action} />}
                {data && <Pagination label="Páginas de avisos" meta={data.meta} loading={loading} onPage={setPage} />}
            </Panel>
        </>
    );
}

function NoticeTable({ notices, loading, action: { busy, run } }: { notices: LawNotice[]; loading: boolean; action: Action }) {
    const end = async ({ id, state, company }: LawNotice) => {
        const confirmed = await window.BackofficeDialog.confirm(state === 'agendado'
            ? { title: 'Cancelar este aviso?', message: 'Ele não chega a aparecer no Law. Para voltar atrás, publique outro.', confirmText: 'Cancelar aviso' }
            : { title: 'Encerrar este aviso?', message: `Ele sai do topo do Law para ${company ? company.name : 'todas as empresas'}. Para voltar atrás, publique outro.`, confirmText: 'Encerrar aviso' });
        if (!confirmed) return;
        await run<{ notice: LawNotice }>(`/backoffice/law-notices/${id}/end`, {
            done: ({ notice }) => ({ tone: 'success', text: notice.awaiting_law ? `Aviso encerrado no Cloud. ${AWAITING}` : state === 'agendado' ? 'Aviso cancelado.' : 'Aviso encerrado.' }),
            onDone: () => document.getElementById('health-notices-title')?.focus(),
        });
    };

    return (
        <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
            <table className="fs-table fs-table-records fs-table-hover health-notices" aria-labelledby="health-notices-title">
                <thead>
                    <tr>
                        <th className="backoffice-col--primary" scope="col">Aviso</th>
                        <th scope="col">Destino</th>
                        <th scope="col">Início</th>
                        <th scope="col">Fim</th>
                        <th scope="col">Situação</th>
                        <th className="backoffice-col--action" scope="col"><span className="fs-u-visually-hidden">Ações</span></th>
                    </tr>
                </thead>
                <tbody>
                    {notices.map((notice) => {
                        const kind = NOTICE_KINDS[notice.kind] ?? readable(notice.kind);
                        return (
                            <tr key={notice.id}>
                                <th className="backoffice-col--primary" scope="row" data-label="Aviso"><strong>{kind}</strong><small>{notice.message}</small></th>
                                <td data-label="Destino">{notice.company?.name ?? 'Todas as empresas'}</td>
                                <td data-label="Início"><time dateTime={notice.starts_at}>{moment(notice.starts_at)}</time>{notice.created_by && <small>Por {notice.created_by}</small>}</td>
                                <td data-label="Fim"><time dateTime={notice.ends_at}>{moment(notice.ends_at)}</time>{notice.ended_by && <small>Encerrado por {notice.ended_by}</small>}</td>
                                <td data-label="Situação"><Status value={notice.state} labels={STATES} />{notice.awaiting_law && <small>Aguardando o Law</small>}</td>
                                <td className="backoffice-col--action" data-label="Ações">
                                    {notice.state !== 'encerrado' && <button className="backoffice-link" type="button" disabled={busy} aria-label={`${notice.state === 'agendado' ? 'Cancelar' : 'Encerrar'} o aviso: ${notice.message}`} onClick={() => void end(notice)}>{notice.state === 'agendado' ? 'Cancelar' : 'Encerrar'}</button>}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
