'use client';

import type { LawWorkSpaceSummary } from '@fokus/contracts';
import { EmptyState, LoadingState, PageShell } from '@fokus/ui';
import { useEffect, useState, type ReactNode } from 'react';
import { ResponsiveGridLayout, useContainerWidth, type Layout, type LayoutItem } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import { lawGet } from '../../lib/law-api';
import { useLawSession } from '../session-context';
import { CentralInsight, DeadlinesWidget, ExpeditionsWidget, KpiWidget, PendenciesWidget, TaskDataProvider, WidgetCard } from './central-widgets';
import { DisplayMenu } from './display-menu';
import { useCentralLayout } from './use-central-layout';
import { applyGridItems, CENTRAL_ROW_HEIGHT, CENTRAL_NARROW_BREAKPOINT, gridItems, stackedItems } from './grid-layout';
import { isLawCentralLayout, type LawCentralLayout, type LawCentralWidgetId } from '@fokus/contracts';
import './central.css';

type Allowed = (permission: string) => boolean;

function Notice({ title, children, alert }: { title: string; children?: ReactNode; alert?: boolean }) {
  return <section className="route-state fs-card" role={alert ? 'alert' : 'status'}><h2>{title}</h2>{children}</section>;
}

export function CentralWorkspace() {
  const { session, authorization } = useLawSession();
  const allowed: Allowed = (permission) => Boolean(authorization?.moduleEnabled && authorization.permissions.includes(permission));

  return (
    <PageShell className="central">
      <header className="central-heading">
        <div>
          <h1>Central</h1>
          <p>{session.unitName ?? 'Unidade sem nome cadastrado'}</p>
        </div>
      </header>
      {allowed('work.read')
        ? <CentralBoard />
        : (
          <Notice title="Sem permissão para consultar o painel">
            <p>{authorization ? 'Seu perfil ou a assinatura da unidade não permitem consultar tarefas.' : 'Sua conta não tem perfil nesta unidade.'} Solicite o ajuste ao administrador.</p>
          </Notice>
        )}
    </PageShell>
  );
}

/** The space the widgets read from: the first active one, as the expeditions page chooses it. */
export function useSpaceBase(): { base: string | null; failed: boolean; empty: boolean } {
  const [state, setState] = useState<{ spaces: LawWorkSpaceSummary[] | null; failed: boolean }>({ spaces: null, failed: false });
  useEffect(() => {
    let active = true;
    lawGet<LawWorkSpaceSummary[]>('/workspaces').then(
      (spaces) => { if (active) setState({ spaces, failed: false }); },
      () => { if (active) setState({ spaces: null, failed: true }); },
    );
    return () => { active = false; };
  }, []);
  const first = state.spaces?.[0];
  return {
    base: first ? `/workspaces/${encodeURIComponent(first.id)}` : null,
    failed: state.failed,
    empty: state.spaces !== null && !first,
  };
}

function CentralBoard() {
  const { base, failed, empty } = useSpaceBase();
  const { layout, loaded, problem, commit } = useCentralLayout();

  if (failed) return <Notice title="Não foi possível carregar o painel" alert><p>O serviço do Fokus Law não respondeu. Nenhuma informação foi alterada.</p></Notice>;
  if (empty) return <EmptyState illustration="workspace" title="Nenhum espaço de trabalho ativo"><p>A unidade ainda não tem um espaço de Gestão de Expedições ativo.</p></EmptyState>;
  if (!loaded && problem) return <Notice title="Não foi possível carregar o painel" alert><p>{problem}</p></Notice>;
  if (!base || !loaded) return <LoadingState variant="cards" label="Carregando o painel…" count={6} />;

  return (
    <>
      <div className="central-toolbar">
        {problem && <p className="central-problem" role="alert">{problem}</p>}
        <DisplayMenu layout={layout} onChange={commit} />
      </div>
      <TaskDataProvider base={base}><CentralInsight /><Grid layout={layout} onCommit={commit} base={base} /></TaskDataProvider>
    </>
  );
}

function WidgetBody({ id, base }: { id: string; base: string }) {
  switch (id) {
    case 'mine': return <WidgetCard id="mine"><KpiWidget kind="mine" /></WidgetCard>;
    case 'overdue': return <WidgetCard id="overdue"><KpiWidget kind="overdue" /></WidgetCard>;
    case 'dueToday': return <WidgetCard id="dueToday"><KpiWidget kind="dueToday" /></WidgetCard>;
    case 'pendingConfirmation': return <WidgetCard id="pendingConfirmation"><KpiWidget kind="pendingConfirmation" /></WidgetCard>;
    case 'deadlines': return <WidgetCard id="deadlines"><DeadlinesWidget base={base} /></WidgetCard>;
    case 'pendencies': return <WidgetCard id="pendencies"><PendenciesWidget base={base} /></WidgetCard>;
    default: return <WidgetCard id="expeditions"><ExpeditionsWidget /></WidgetCard>;
  }
}

type GridProps = { layout: LawCentralLayout; onCommit: (next: LawCentralLayout) => void; base: string };

function Grid({ layout, onCommit, base }: GridProps) {
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
  const narrow = width < CENTRAL_NARROW_BREAKPOINT;
  const visible = layout.widgets.filter((widget) => widget.visible);

  // Positions are saved only from the wide grid; the narrow one is one column derived from them and does not move.
  const saveFrom = (next: Layout) => {
    if (narrow) return;
    const placed = next.map((item: LayoutItem) => ({ i: item.i as LawCentralWidgetId, x: item.x, y: item.y, w: item.w, h: item.h }));
    const updated = applyGridItems(layout, placed);
    // Only a layout the API accepts is shown and saved; anything else is ignored and the last valid one stays.
    if (!isLawCentralLayout(updated) || JSON.stringify(updated.widgets) === JSON.stringify(layout.widgets)) return;
    onCommit(updated);
  };

  return (
    <div ref={containerRef} className="central-grid-host">
      {mounted && (
        <ResponsiveGridLayout
          className="central-grid"
          width={width}
          breakpoints={{ lg: CENTRAL_NARROW_BREAKPOINT, sm: 0 }}
          cols={{ lg: 12, sm: 1 }}
          layouts={{ lg: gridItems(layout), sm: stackedItems(layout) }}
          rowHeight={CENTRAL_ROW_HEIGHT}
          margin={[12, 12]}
          containerPadding={[0, 0]}
          dragConfig={{ enabled: !narrow, bounded: true, handle: '.central-widget__handle', cancel: 'button, a, input, select, textarea' }}
          resizeConfig={{ enabled: !narrow, handles: ['se'] }}
          onDragStop={saveFrom}
          onResizeStop={saveFrom}
        >
          {visible.map((widget) => (
            <div key={widget.id} data-widget={widget.id}>
              <WidgetBody id={widget.id} base={base} />
            </div>
          ))}
        </ResponsiveGridLayout>
      )}
    </div>
  );
}
