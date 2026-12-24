'use client';

import { Button, EmptyState, LoadingState, PageShell, StateCard } from '@fokus/ui';
import { useEffect, type ReactNode } from 'react';
import { ResponsiveGridLayout, useContainerWidth, type Layout } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import { useWorkspaces } from '../../lib/law-query';
import { holdGridHandles } from '../../lib/press-hold';
import { spaceScopeLabel } from '../../lib/space-scope';
import { useLawSession } from '../session-context';
import { CentralInsight, DeadlinesWidget, ExpeditionsWidget, KpiWidget, PendenciesWidget, TaskDataProvider, WidgetCard } from './central-widgets';
import { DisplayMenu } from './display-menu';
import { useCentralLayout } from './use-central-layout';
import { applyGridItems, CENTRAL_ROW_HEIGHT, CENTRAL_NARROW_BREAKPOINT, CENTRAL_WIDGET_TITLES, gridItems, stackedItems } from './grid-layout';
import { LayoutControls } from './layout-controls';
import { PanelPreferenceNotice } from './panel-preference-notice';
import { isLawCentralLayout, LAW_ALL_SPACES, type LawCentralLayout, type LawCentralWidgetId } from '@fokus/contracts';
import './central.css';

type Allowed = (permission: string) => boolean;

function Notice({ title, children, alert }: { title: string; children?: ReactNode; alert?: boolean }) {
  return <StateCard tone={alert ? 'alert' : 'status'} title={title}>{children}</StateCard>;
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

/**
 * De onde os indicadores leem: todos os espaços ativos da unidade da sessão, pelo escopo agregado `/workspaces/all`
 * (REI-830). Antes era o primeiro espaço ativo, sem aviso; agora o escopo vai escrito na tela.
 */
export function useSpaceBase(): { base: string | null; failed: boolean; empty: boolean; scope: string | null; reload: () => void } {
  const spaces = useWorkspaces();
  const count = spaces.data?.length ?? 0;
  return {
    base: count > 0 ? `/workspaces/${LAW_ALL_SPACES}` : null,
    // Uma releitura que falha em segundo plano mantém a lista anterior: só é falha se não houver lista nenhuma.
    failed: spaces.isError && !spaces.data,
    empty: spaces.data !== undefined && count === 0,
    scope: count > 0 ? spaceScopeLabel(count) : null,
    reload: () => void spaces.refetch(),
  };
}

function CentralBoard() {
  const { base, failed, empty, scope, reload } = useSpaceBase();
  const preference = useCentralLayout();
  const { layout, loaded, usingDefault, commit } = preference;

  if (failed) return <Notice title="Não foi possível carregar o painel" alert><p>O serviço do Fokus Law não respondeu. Nenhuma informação foi alterada.</p><Button action="retry" onClick={reload}>Tentar novamente</Button></Notice>;
  if (empty) return <EmptyState illustration="workspace" title="Nenhum espaço de trabalho ativo"><p>A unidade ainda não tem um espaço de Gestão de Expedições ativo.</p></EmptyState>;
  if (!base || (!loaded && !usingDefault)) return <LoadingState variant="cards" label="Carregando o painel…" count={6} />;

  function changeGrid(items: Layout) {
    const updated = applyGridItems(layout, items);
    if (!loaded || !isLawCentralLayout(updated) || JSON.stringify(updated.widgets) === JSON.stringify(layout.widgets)) return false;
    commit(updated);
    return true;
  }

  return (
    <>
      <div className="central-toolbar">
        {scope && <p className="central-scope" data-testid="central-scope">{scope}</p>}
        <PanelPreferenceNotice {...preference} />
        {loaded && <>
          <LayoutControls items={gridItems(layout)} title={(id) => CENTRAL_WIDGET_TITLES[id as LawCentralWidgetId]} onChange={changeGrid} />
          <DisplayMenu layout={layout} onChange={commit} />
        </>}
      </div>
      <TaskDataProvider base={base}><CentralInsight /><Grid layout={layout} onCommit={changeGrid} canEdit={loaded} base={base} /></TaskDataProvider>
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

type GridProps = { layout: LawCentralLayout; onCommit: (items: Layout) => boolean; canEdit: boolean; base: string };

function Grid({ layout, onCommit, canEdit, base }: GridProps) {
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
  const narrow = width < CENTRAL_NARROW_BREAKPOINT;
  const visible = layout.widgets.filter((widget) => widget.visible).sort((a, b) => a.y - b.y || a.x - b.x);

  // Positions are saved only from the wide grid; the narrow one is one column derived from them and does not move.
  const saveFrom = (next: Layout) => {
    if (!narrow && canEdit) onCommit(next);
  };

  // Os cartões só se soltam depois de segurados, para um toque ou uma rolagem não tirá-los do lugar.
  const movable = mounted && !narrow && canEdit;
  useEffect(() => (movable && containerRef.current ? holdGridHandles(containerRef.current, '.central-widget__handle') : undefined), [movable, containerRef]);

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
          dragConfig={{ enabled: !narrow && canEdit, bounded: true, handle: '.central-widget__handle', cancel: 'button, a, input, select, textarea' }}
          resizeConfig={{ enabled: !narrow && canEdit, handles: ['se'] }}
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
