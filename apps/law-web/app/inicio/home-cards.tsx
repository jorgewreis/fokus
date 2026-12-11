'use client';

import { LAW_HOME_TITLE_MAX, type LawHomeCardId, type LawPeopleSummary, type LawProcessSummary, type LawSystemSummary } from '@fokus/contracts';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { lawGet } from '../../lib/law-api';
import { Count } from '../analytics/charts';
import { DeadlinesWidget, ExpeditionsWidget, KpiWidget, PendenciesWidget } from '../central/central-widgets';
import { HOME_CARDS } from './home-catalog';

type Load<T> = { status: 'idle' } | { status: 'loading' } | { status: 'failed' } | { status: 'ready'; value: T };
type Summaries = { processes: Load<LawProcessSummary>; people: Load<LawPeopleSummary>; system: Load<LawSystemSummary> };
const SummaryContext = createContext<Summaries>({ processes: { status: 'idle' }, people: { status: 'idle' }, system: { status: 'idle' } });

function useSummary<T>(path: string, wanted: boolean): Load<T> {
  const [state, setState] = useState<Load<T>>({ status: 'idle' });
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    lawGet<T>(path).then(
      (value) => { if (live) setState({ status: 'ready', value }); },
      () => { if (live) setState({ status: 'failed' }); },
    );
    return () => { live = false; };
  }, [path, wanted]);
  // Pedido ainda não respondido (ou cartão recém-adicionado): aparece como carregando.
  return wanted && state.status === 'idle' ? { status: 'loading' } : state;
}

/** Lê os resumos de Processos, Pessoas e Sistema só se algum cartão deles estiver no painel (o servidor aplica as permissões). */
export function SummaryProvider({ processes, people, system, children }: { processes: boolean; people: boolean; system: boolean; children: ReactNode }) {
  const processSummary = useSummary<LawProcessSummary>('/processes/summary', processes);
  const peopleSummary = useSummary<LawPeopleSummary>('/people/summary', people);
  const systemSummary = useSummary<LawSystemSummary>('/authorization/summary', system);
  return <SummaryContext.Provider value={{ processes: processSummary, people: peopleSummary, system: systemSummary }}>{children}</SummaryContext.Provider>;
}

function Kpi({ load, value, unit, context, alert }: { load: Load<unknown>; value: number | null; unit: string; context: string; alert?: boolean }) {
  if (load.status === 'failed') return <p className="central-note" role="alert">Não foi possível carregar.</p>;
  if (value === null) return <p className="central-note" role="status">Carregando…</p>;
  return (
    <div className="central-kpi">
      <div className="central-kpi__main">
        <p className={`central-kpi__value${alert && value > 0 ? ' central-kpi__value--alert' : ''}`}><Count value={value} /><small>{unit}</small></p>
        <p className="central-kpi__ctx"><span>{context}</span></p>
      </div>
    </div>
  );
}

function SituationList({ summary }: { summary: LawProcessSummary }) {
  const top = summary.situations.slice(0, 5);
  if (top.length === 0) return <p className="central-note">Nenhum processo com situação.</p>;
  const max = Math.max(...top.map((item) => item.value));
  return (
    <ul className="home-bars">
      {top.map((item) => (
        <li key={item.label ?? 'sem'}>
          <span>{item.label ?? 'Sem situação'}</span>
          <span className="home-bars__track"><span style={{ width: `${Math.max(4, Math.round((item.value / max) * 100))}%` }} /></span>
          <strong>{item.value}</strong>
        </li>
      ))}
    </ul>
  );
}

/** O conteúdo de um cartão. Os de Expedições leem do mesmo provedor da Central, por isso exigem `base`. */
export function CardBody({ id, base, baseNote }: { id: LawHomeCardId; base: string | null; baseNote: string }) {
  const { processes, people, system } = useContext(SummaryContext);
  const proc = processes.status === 'ready' ? processes.value : null;
  const pes = people.status === 'ready' ? people.value : null;
  const sis = system.status === 'ready' ? system.value : null;
  // Os cartões de Expedições leem do provedor da Central, que só existe com um espaço de trabalho.
  if (id.startsWith('exp.') && !base) return <p className="central-note" role="status">{baseNote}</p>;
  switch (id) {
    case 'exp.mine': return <KpiWidget kind="mine" />;
    case 'exp.overdue': return <KpiWidget kind="overdue" />;
    case 'exp.dueToday': return <KpiWidget kind="dueToday" />;
    case 'exp.pendingConfirmation': return <KpiWidget kind="pendingConfirmation" />;
    case 'exp.deadlines': return <DeadlinesWidget base={base!} />;
    case 'exp.pendencies': return <PendenciesWidget base={base!} />;
    case 'exp.expeditions': return <ExpeditionsWidget />;
    case 'proc.total': return <Kpi load={processes} value={proc?.total ?? null} unit={proc && proc.recent > 0 ? `+${proc.recent} no mês` : 'na unidade'} context="Cadastrados na unidade" />;
    case 'proc.withNews': return <Kpi load={processes} value={proc?.withNews ?? null} unit="não vistos" context="Com movimentação nova" alert />;
    case 'proc.noSituation': return <Kpi load={processes} value={proc?.noSituation ?? null} unit="a consultar" context="Sem situação nem andamento" />;
    case 'proc.restricted': return <Kpi load={processes} value={proc?.restricted ?? null} unit="sem consulta externa" context="Sigilo 2 ou mais" />;
    case 'proc.situations': return proc ? <SituationList summary={proc} /> : <p className="central-note" role={processes.status === 'failed' ? 'alert' : 'status'}>{processes.status === 'failed' ? 'Não foi possível carregar.' : 'Carregando…'}</p>;
    case 'pes.total': return <Kpi load={people} value={pes?.total ?? null} unit="na unidade" context="Contatos e partes" />;
    case 'pes.natural': return <Kpi load={people} value={pes?.natural ?? null} unit="contatos e partes" context="Físicas cadastradas" />;
    case 'pes.legal': return <Kpi load={people} value={pes?.legal ?? null} unit="empresas e órgãos" context="Jurídicas cadastradas" />;
    case 'pes.recent': return <Kpi load={people} value={pes?.recent ?? null} unit="últimos 30 dias" context="Cadastradas nos últimos 30 dias" />;
    case 'sis.members': return <Kpi load={system} value={sis?.members ?? null} unit="na unidade" context="Com acesso ativo" />;
    case 'sis.suspended': return <Kpi load={system} value={sis?.suspended ?? null} unit="suspensos" context="Sem acesso no momento" />;
    case 'sis.withoutCpf': return <Kpi load={system} value={sis?.withoutCpf ?? null} unit="a vincular" context="Ativos sem CPF vinculado" alert />;
    case 'sis.profiles': return <Kpi load={system} value={sis?.profiles ?? null} unit="perfis" context="Padrão e criados pela unidade" />;
    case 'sis.accessChanges': return <Kpi load={system} value={sis?.accessChanges ?? null} unit="nos últimos 7 dias" context="Alterações de perfis e usuários" />;
  }
}

type HomeCardProps = {
  id: LawHomeCardId;
  base: string | null;
  baseNote: string;
  /** Título dado pelo usuário, se houver. */
  title?: string;
  /** A chefia travou o cartão: ninguém o remove. */
  locked: boolean;
  /** Falso enquanto a trava ainda não foi salva no padrão: a API recusaria a remoção. */
  removable: boolean;
  /** Quem gere o padrão da unidade vê o cadeado e pode trocá-lo. */
  canManage: boolean;
  onRemove: (id: LawHomeCardId) => void;
  onRename: (id: LawHomeCardId, title: string) => void;
  onToggleLock: (id: LawHomeCardId) => void;
};

/** A moldura de todo cartão: o cabeçalho é a alça de arrastar e leva a etiqueta do módulo e os botões de renomear, travar e remover. */
export function HomeCard({ id, base, baseNote, title, locked, removable, canManage, onRemove, onRename, onToggleLock }: HomeCardProps) {
  const info = HOME_CARDS[id];
  const shown = title ?? info.title;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(shown);
  const finish = (save: boolean) => {
    setEditing(false);
    if (save && draft.trim() !== shown) onRename(id, draft);
  };
  return (
    <article className={`central-widget home-card${info.kpi ? ' central-widget--kpi' : ''}`} aria-labelledby={`home-${id}`}>
      <header className="central-widget__handle home-card__handle">
        <div className="home-card__head">
          <span className="home-card__tag" data-module={info.module}>{info.module}</span>
          <span className="home-card__tools">
            {locked && !canManage && <span className="home-card__lock" role="img" aria-label="Cartão fixado pela chefia" title="Fixado pela chefia">🔒</span>}
            {canManage && (
              <button type="button" className={`home-card__btn${locked ? ' is-on' : ''}`} aria-pressed={locked} aria-label={`${locked ? 'Destravar' : 'Travar'} o cartão ${shown}`} title={locked ? 'Travado: ninguém o remove' : 'Travar para toda a unidade'} onClick={() => onToggleLock(id)}>🔒</button>
            )}
            <button type="button" className="home-card__btn" aria-label={`Renomear o cartão ${shown}`} title="Renomear" onClick={() => { setDraft(shown); setEditing(true); }}>✎</button>
            {removable && !locked && <button type="button" className="home-card__btn" aria-label={`Remover o cartão ${shown}`} title="Remover" onClick={() => onRemove(id)}>×</button>}
          </span>
        </div>
        {editing ? (
          <input
            className="home-card__rename"
            aria-label={`Novo título do cartão ${info.title}`}
            value={draft}
            maxLength={LAW_HOME_TITLE_MAX}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => finish(true)}
            onKeyDown={(event) => { if (event.key === 'Enter') finish(true); if (event.key === 'Escape') finish(false); }}
          />
        ) : <h2 id={`home-${id}`}>{shown}</h2>}
        <p className="central-widget__sub">{info.sub}</p>
      </header>
      <div className="central-widget__body"><CardBody id={id} base={base} baseNote={baseNote} /></div>
    </article>
  );
}
