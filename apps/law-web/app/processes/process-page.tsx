'use client';

import type { LawProcessListItem } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { LoadingState, PageShell } from '@fokus/ui';
import { invalidateLaw, lawQuery } from '../../lib/law-query';
import { useLawSession } from '../session-context';
import { ProcessDetailBody } from './process-detail';
import { secrecyLabel, shortDate } from './labels';
import './processes.css';
import './process-page.css';
import '../tasks/tasks.css';

const originLabel = { manual: 'movido manualmente', model: 'modelo', datajud: 'DataJud' } as const;

/**
 * Página própria do processo (REI-843): capa com classe, assuntos, setor, situação e sigilo, e as abas do registro de
 * painéis. O processo vem da mesma lista do Acervo, pelo número, para a capa ter o setor e a situação derivada.
 */
export function ProcessPage({ cnj }: { cnj: string }) {
  const { authorization } = useLawSession();
  const permissions = authorization?.permissions ?? [];
  const found = useQuery({ ...lawQuery<{ processes: LawProcessListItem[] }>(`/processes?q=${encodeURIComponent(cnj)}&limit=5`) });
  const item = found.data?.processes.find((process) => process.cnj === cnj) ?? null;
  const reload = () => void invalidateLaw('/processes');

  if (found.isPending) return <LoadingState variant="page" label="Carregando a ficha do processo…" className="route-skeleton" />;
  if (found.isError || !item) {
    return (
      <PageShell className="process-page">
        <h1>Processo {cnj}</h1>
        <p className="panel-error" role="alert">{found.isError ? 'Não foi possível carregar o processo. Tente de novo em instantes.' : 'Processo não encontrado no acervo da unidade, ou fora do sigilo do seu perfil.'}</p>
        <Link className="fs-btn" href="/processos/acervo">Voltar ao acervo</Link>
      </PageShell>
    );
  }

  return (
    <PageShell className="process-page">
      <header className="pd-head process-page__cover">
        <div className="pd-title">
          <p className="process-page__crumb"><Link href={`/processos/acervo?cnj=${encodeURIComponent(item.cnj)}`}>Acervo</Link></p>
          <h1>{item.cnj}</h1>
          <p>{[item.className ?? 'Classe não informada', ...item.subjects].join(' · ')}</p>
        </div>
        <dl className="process-page__facts">
          <div><dt>Setor</dt><dd>{item.sector ? item.sector.name : '—'}
            {item.sector?.since && item.sector.origin && <span> · desde {shortDate(item.sector.since)} ({originLabel[item.sector.origin]})</span>}</dd></div>
          <div><dt>Situação</dt><dd>{item.situation?.text ?? '—'}</dd></div>
          <div><dt>Sigilo</dt><dd>{secrecyLabel(item.confidentialityLevel)}</dd></div>
          <div><dt>Última consulta</dt><dd>{item.lastConsultedAt ? shortDate(item.lastConsultedAt) : '—'}</dd></div>
        </dl>
      </header>
      <ProcessDetailBody item={item}
        canCreate={permissions.includes('process.create')}
        canRegisterPeople={permissions.includes('person.manage')}
        canManageInclusions={permissions.includes('process.inclusions.manage')}
        onMetadataSaved={reload} onSituationSaved={reload} />
    </PageShell>
  );
}
