'use client';

import { PanelHeading } from '../gsap/panel-heading';
import { tipProps } from '../hint-layer';
import type { LawAlertLimitsView, LawIdleFilter, LawPrescriptionFilter, LawProcessSummary } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { lawApiBaseUrl } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';
import { useUnitCompetences } from '../../lib/unit-competences';
import Link from 'next/link';
import { useState } from 'react';
import { KpiTile, buttonClassName } from '@fokus/ui';
import { percent, stagger } from '../analytics/chart-basics';
import { plural } from '../tasks/format';
import { idleFilterLabels, pauseBreakdown } from './idle-model';
import { PRESCRIPTION_FILTER_LABELS } from './prescription-model';
import { insightOf, overviewOf, type Slice } from './processes-overview-model';
import { acervoHrefForCustody, acervoHrefForIdle, acervoHrefForKpi, acervoHrefForPrescription, type ProcessKpiKind } from './processes-kpi-links';
import './processes-overview.css';

export function ProcessesOverview({ summary }: { summary: LawProcessSummary }) {
  const overview = overviewOf(summary);
  const prescription = useUnitCompetences()?.prescription;
  const kpis: Array<{ kind: ProcessKpiKind; title: string; value: number; unit: string; alert?: boolean }> = [
    { kind: 'total', title: 'Processos cadastrados', value: overview.total, unit: overview.recent > 0 ? `+${overview.recent} no mês` : 'na unidade' },
    { kind: 'withNews', title: 'Com novidade', value: overview.withNews, unit: 'não vistos', alert: overview.withNews > 0 },
    { kind: 'noSituation', title: 'Sem situação', value: overview.noSituation, unit: 'a consultar' },
    { kind: 'restricted', title: 'Restritos', value: overview.restricted, unit: 'sem consulta externa' },
  ];
  return (
    <div className="processes-overview">
      <div className="processes-kpis">
        {kpis.map((card, index) => (
          <Link
            key={card.title}
            href={acervoHrefForKpi(card.kind)}
            className="processes-kpi-link"
            aria-label={`${card.title}: ${card.value}. Abrir no acervo`}
          >
            <KpiTile title={card.title} value={card.value} unit={card.unit} alert={card.alert} index={index} />
          </Link>
        ))}
      </div>
      <p className="analytics__insight processes-insight" role="status">{insightOf(overview)}</p>
      {summary.custodySignals && <CustodyNote counts={summary.custodySignals} />}
      {summary.prescription && prescription !== 'none' && <PrescriptionCard counts={summary.prescription} index={4} />}
      {summary.idle && <IdleCard counts={summary.idle} pauses={summary.idlePauses} idleExpeditions={summary.idleExpeditions} total={overview.total} index={4} />}
      <div className="processes-charts">
        <SituationBars slices={overview.situations} total={overview.total} index={4} />
        <ClassDonut slices={overview.classes} total={overview.total} index={5} />
      </div>
    </div>
  );
}

const IDLE_ROWS: ReadonlyArray<{ level: LawIdleFilter; color: string }> = [
  { level: 'attention', color: 'var(--law-chart-status-warning)' }, { level: 'near', color: 'var(--law-chart-status-warning)' },
  { level: 'over', color: 'var(--law-chart-status-critical)' }, { level: 'official', color: 'var(--law-chart-status-critical)' },
];

const PRESCRIPTION_ROWS: ReadonlyArray<{ level: LawPrescriptionFilter; color: string }> = [
  { level: 'expired', color: 'var(--law-chart-status-critical)' }, { level: 'high', color: 'var(--law-chart-status-critical)' },
  { level: 'medium', color: 'var(--law-chart-status-warning)' }, { level: 'low', color: 'var(--law-chart-neutral)' },
];

/** Prescrição (28/12/2026): só os processos com imputação cadastrada entram na conta, e o cartão diz isso. */
function PrescriptionCard({ counts, index }: { counts: NonNullable<LawProcessSummary['prescription']>; index: number }) {
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  return (
    <section className="processes-card processes-idle-card law-glass" style={stagger(index)} aria-labelledby="processes-prescription-title">
      <CardTitle id="processes-prescription-title" title="Prescrição" subtitle="Pela imputação em pior situação de cada processo" />
      {total === 0 ? <p className="processes-idle-card__note">Nenhum processo com imputação cadastrada. Registre o crime e as datas na aba Imputações da ficha, e o prazo aparece aqui.</p> : <>
        <ul className="processes-bars">
          {PRESCRIPTION_ROWS.map(({ level, color }) => (
            <li key={level}>
              <Link href={acervoHrefForPrescription(level)} aria-label={`${PRESCRIPTION_FILTER_LABELS[level]}: ${counts[level]}. Abrir no acervo`}>{PRESCRIPTION_FILTER_LABELS[level]}</Link>
              <span className="processes-bars__track"><i style={{ width: `${(counts[level] / total) * 100}%`, background: color }} /></span>
              <b>{counts[level]}</b>
            </li>
          ))}
        </ul>
        <p className="processes-idle-card__note">
          <Link href={acervoHrefForPrescription('incomplete')}>{plural(counts.incomplete, 'processo com dado faltando', 'processos com dado faltando')}</Link>
          {' e '}<Link href={acervoHrefForPrescription('suspended')}>{plural(counts.suspended, 'com prazo suspenso', 'com prazo suspenso')}</Link>. Processo sem imputação cadastrada não entra na conta.
        </p>
      </>}
    </section>
  );
}

/** Prisão ou soltura sem registro (01/01/2027): só aparece quando há o que conferir. */
function CustodyNote({ counts }: { counts: NonNullable<LawProcessSummary['custodySignals']> }) {
  const links = [
    counts.arrest > 0 && { kind: 'arrest' as const, text: plural(counts.arrest, 'processo com prisão sem registro', 'processos com prisão sem registro') },
    counts.release > 0 && { kind: 'release' as const, text: plural(counts.release, 'processo com soltura sem registro', 'processos com soltura sem registro') },
  ].filter((link) => link !== false);
  if (links.length === 0) return null;
  return (
    <section className="processes-card processes-idle-card law-glass" aria-labelledby="processes-custody-title">
      <CardTitle id="processes-custody-title" title="Prisões a conferir" subtitle="O DataJud informa e a ficha não registra" />
      <p className="processes-idle-card__note">{links.map(({ kind, text }, index) => <span key={kind}>{index > 0 && ' e '}<Link href={acervoHrefForCustody(kind)}>{text}</Link></span>)}. Processo sigiloso não é consultado no DataJud e não entra na conta.</p>
    </section>
  );
}

/** Processos parados (28/12/2026): cada linha abre no Acervo a lista contada, do que espera há mais tempo. */
function IdleCard({ counts, pauses, idleExpeditions, total, index }: { counts: NonNullable<LawProcessSummary['idle']>; pauses: LawProcessSummary['idlePauses']; idleExpeditions: number | undefined; total: number; index: number }) {
  const view = useQuery(lawQuery<LawAlertLimitsView>('/unit/alert-limits')).data;
  const labels = idleFilterLabels(view?.limits);
  return (
    <section className="processes-card processes-idle-card law-glass" style={stagger(index)} aria-labelledby="processes-idle-title">
      <CardTitle id="processes-idle-title" title="Processos parados" subtitle="Dias corridos sem despacho, decisão ou sentença" />
      <ul className="processes-bars">
        {IDLE_ROWS.map(({ level, color }) => (
          <li key={level}>
            <Link href={acervoHrefForIdle(level)} aria-label={`${labels[level]}: ${counts[level]}. Abrir no acervo`}>{labels[level]}</Link>
            <span className="processes-bars__track"><i style={{ width: `${total > 0 ? (counts[level] / total) * 100 : 0}%`, background: color }} /></span>
            <b>{counts[level]}</b>
          </li>
        ))}
      </ul>
      <p className="processes-idle-card__note">
        <Link href={acervoHrefForIdle('unknown')}>{plural(counts.unknown, 'processo sem informação', 'processos sem informação')}</Link>
        {' e '}<Link href={acervoHrefForIdle('paused')}>{plural(counts.paused, 'pausado', 'pausados')}</Link> ({pauseBreakdown(pauses)}) ficam fora da contagem.
        {idleExpeditions !== undefined && counts.attention > 0 && <>{' '}Dos {counts.attention} acima do primeiro alerta, {idleExpeditions} com expedição em espera e{' '}
          <Link href={acervoHrefForIdle('forgotten')}>{counts.attention - idleExpeditions} sem nenhuma</Link>.</>}
        {view?.canManage && <>{' '}<Link href="/sistema/unidade#un-alerts-title">Ajustar os prazos</Link></>}
      </p>
      <p className="processes-idle-card__actions">
        <a className={buttonClassName('export', undefined, true)} href={`${lawApiBaseUrl}/processes/idle-report`} target="_blank" rel="noopener noreferrer">Relatório em PDF</a>
        <span>Contagens e fila, sem nomes de partes. A geração fica na auditoria.</span>
      </p>
    </section>
  );
}

function CardTitle({ id, title, subtitle }: { id: string; title: string; subtitle: string }) {
  return <header className="processes-card__head"><div><PanelHeading id={id} text={title} /><p>{subtitle}</p></div></header>;
}

function SituationBars({ slices, total, index }: { slices: Slice[]; total: number; index: number }) {
  const max = Math.max(1, ...slices.map((slice) => slice.value));
  return (
    <section className="processes-card law-glass" style={stagger(index)} aria-labelledby="processes-situation-title">
      <CardTitle id="processes-situation-title" title="Situação dos processos" subtitle="Quantidade por situação atual" />
      <ul className="processes-bars">
        {slices.map((slice) => (
          <li key={slice.label} {...tipProps(`${slice.label}: ${slice.value} (${percent(slice.value, total)}%)`)}>
            <span>{slice.label}</span>
            <span className="processes-bars__track"><i style={{ width: `${(slice.value / max) * 100}%`, background: slice.color }} /></span>
            <b>{slice.value}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

const R = 52;

function ClassDonut({ slices, total, index }: { slices: Slice[]; total: number; index: number }) {
  const [hot, setHot] = useState<string | null>(null);
  let offset = 0;
  const lead = slices[0];
  const shown = slices.find((slice) => slice.label === hot) ?? lead;
  return (
    <section className="processes-card law-glass" style={stagger(index)} aria-labelledby="processes-class-title">
      <CardTitle id="processes-class-title" title="Classes mais frequentes" subtitle={`Sobre os ${total.toLocaleString('pt-BR')} processos`} />
      <div className="processes-donut">
        <div className="processes-donut__box">
          <svg viewBox="0 0 140 140" role="img" aria-label={slices.map((slice) => `${slice.label} ${percent(slice.value, total)}%`).join(', ')}>
            <circle cx="70" cy="70" r={R} className="processes-donut__track" />
            {total > 0 && slices.map((slice) => {
              const share = (slice.value / total) * 100;
              const start = offset;
              offset += share;
              return (
                <circle key={slice.label} cx="70" cy="70" r={R} pathLength="100" style={{ stroke: slice.color }} tabIndex={0}
                  className={hot && hot !== slice.label ? 'processes-donut__arc processes-donut__arc--dim' : 'processes-donut__arc'}
                  strokeDasharray={`${Math.max(0, share - 0.8)} ${100 - Math.max(0, share - 0.8)}`} strokeDashoffset={-start} transform="rotate(-90 70 70)"
                  aria-label={`${slice.label}: ${slice.value}`}
                  onMouseEnter={() => setHot(slice.label)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(slice.label)} onBlur={() => setHot(null)} />
              );
            })}
          </svg>
          <div className="processes-donut__center" aria-hidden="true">
            <span>{total > 0 && shown ? `${percent(shown.value, total)}%` : '—'}</span>
            <small>{shown ? shown.label.toLowerCase() : ''}</small>
          </div>
        </div>
        <ul className="processes-donut__legend">
          {slices.map((slice) => (
            <li key={slice.label} onMouseEnter={() => setHot(slice.label)} onMouseLeave={() => setHot(null)}>
              <i style={{ background: slice.color }} aria-hidden="true" />{slice.label}<b>{percent(slice.value, total)}%</b>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
