'use client';

import { isLawHomeLayout, type LawHomeCardId, type LawHomeLayout, type LawHomePlacement } from '@fokus/contracts';
import { EmptyState, LoadingState, PageShell } from '@fokus/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ResponsiveGridLayout, useContainerWidth, type Layout } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import { holdGridHandles } from '../../lib/press-hold';
import { TaskDataProvider } from '../central/central-widgets';
import { useSpaceBase } from '../central/central-workspace';
import { LayoutControls } from '../central/layout-controls';
import { PanelPreferenceNotice } from '../central/panel-preference-notice';
import '../central/central.css';
import { landingPath } from '../modules';
import { useLawSession } from '../session-context';
import { useCourtNow } from '../use-court-now';
import { HOME_CARDS, HOME_MODULE_ORDER } from './home-catalog';
import { HomeCard, SummaryProvider } from './home-cards';
import { useModuleLocks } from '../app-shell';
import { greeting } from './home-indicator-model';
import { addCard, applyGridItems, availableToAdd, gridItems, HOME_GAP, HOME_PAIR_BREAKPOINT, HOME_ROW_HEIGHT, HOME_WIDE_BREAKPOINT, pairedItems, removeCard, renameCard, resetLayout, setCardFilter, shownCards, stackedItems } from './home-layout';
import { useHomeLayout } from './use-home-layout';
import './home.css';

/** Painel geral: a página inicial, com os cartões que o usuário escolheu dos painéis de cada módulo. */
export function HomeWorkspace() {
  const { authorization } = useLawSession();
  const router = useRouter();
  const permissions = useMemo(() => (authorization?.moduleEnabled ? authorization.permissions : []), [authorization]);
  // Cartões de módulo fora do plano não aparecem nem no catálogo: a API recusa as consultas desse módulo (REI-703).
  const locks = useModuleLocks(Boolean(authorization?.moduleEnabled));
  const lockKey = [...locks.keys()].sort().join(',');
  const cardPermissions = useMemo(() => permissions.filter((permission) => !(
    (permission === 'work.read' && lockKey.includes('expedicoes')) || (permission === 'process.read' && lockKey.includes('processos')) || (permission === 'person.read' && lockKey.includes('pessoas')))), [permissions, lockKey]);
  const readsAnything = ['work.read', 'process.read', 'person.read', 'profiles.read', 'audit.read'].some((permission) => permissions.includes(permission));
  // Sem leitura em nenhum módulo não há o que resumir: a raiz volta ao comportamento anterior, que explica a falta de perfil.
  useEffect(() => { if (!readsAnything) router.replace(landingPath(permissions)); }, [readsAnything, router, permissions]);
  if (!readsAnything) return <LoadingState variant="cards" label="Abrindo o painel…" count={6} />;
  return (
    <PageShell className="central home">
      <Board permissions={cardPermissions} />
    </PageShell>
  );
}

function Greeting() {
  const { session } = useLawSession();
  return (
    <div className="home-greeting">
      <h1 suppressHydrationWarning>{greeting(useCourtNow(), session.displayName)}</h1>
      <p>Resumo da sua unidade judiciária hoje</p>
    </div>
  );
}

function Board({ permissions }: { permissions: readonly string[] }) {
  const preference = useHomeLayout();
  const { layout, settings, loaded, usingDefault, unitProblem, commit, saveUnitDefault, clearUnitDefault } = preference;
  // Quem gere o padrão escolhe os travados antes de salvar; os demais só veem o que a chefia salvou.
  const [draftLocked, setDraftLocked] = useState<LawHomeCardId[] | null>(null);
  const locked: readonly LawHomeCardId[] = settings.canManage ? draftLocked ?? settings.locked : settings.locked;
  const toggleLock = (id: LawHomeCardId) => setDraftLocked(locked.includes(id) ? locked.filter((item) => item !== id) : [...locked, id]);
  const { base, failed, empty: noSpace, scope } = useSpaceBase();
  const baseNote = failed ? 'Não foi possível carregar.' : noSpace ? 'A unidade não tem espaço de trabalho ativo.' : null;
  const cards = shownCards(layout, permissions).sort((a, b) => a.y - b.y || a.x - b.x);
  const titles = new Map<string, string>(cards.map((card) => [card.id, card.title ?? HOME_CARDS[card.id].title]));
  const needsExpeditions = cards.some((card) => HOME_CARDS[card.id].module === 'Expedições');

  if (!loaded && !usingDefault) return <><header className="central-heading"><Greeting /></header><LoadingState variant="cards" label="Carregando o painel…" count={6} /></>;

  function changeGrid(items: Layout) {
    const updated = applyGridItems(layout, items);
    if (!loaded || !isLawHomeLayout(updated) || JSON.stringify(updated.cards) === JSON.stringify(layout.cards)) return false;
    commit(updated);
    return true;
  }

  const toolbar = (
    <div className="central-toolbar">
      {needsExpeditions && scope && <p className="central-scope" data-testid="home-scope">Expedições: {scope.charAt(0).toLowerCase() + scope.slice(1)}</p>}
      <PanelPreferenceNotice {...preference} />
      {unitProblem && <p className="central-problem" role="alert">{unitProblem}</p>}
      {loaded && <>
        <LayoutControls items={gridItems(cards)} title={(id) => titles.get(id) ?? id} onChange={changeGrid} />
        <AddMenu layout={layout} permissions={permissions} onChange={commit} canManage={settings.canManage} hasLocks={locked.length > 0} persistedLocked={settings.locked}
          onSaveDefault={async () => { if (await saveUnitDefault(layout, locked.filter((id) => layout.cards.some((card) => card.id === id)))) setDraftLocked(null); }}
          onClearDefault={async () => { if (await clearUnitDefault()) setDraftLocked(null); }} />
      </>}
    </div>
  );
  const empty = cards.length === 0
    ? <EmptyState title="Nenhum cartão no painel">{loaded && <p>Use “Adicionar cartão” para trazer os números dos painéis de cada módulo.</p>}</EmptyState>
    : null;

  const grid = (
    <SummaryProvider processes={cards.some((card) => HOME_CARDS[card.id].module === 'Processos')} people={cards.some((card) => HOME_CARDS[card.id].module === 'Pessoas')} system={cards.some((card) => HOME_CARDS[card.id].module === 'Sistema')}>
      <Grid layout={layout} cards={cards} base={base} baseNote={baseNote} locked={locked} persistedLocked={settings.locked} canManage={settings.canManage} canEdit={loaded} onToggleLock={toggleLock} onCommit={commit} onGridChange={changeGrid} />
    </SummaryProvider>
  );
  return (
    <>
      <header className="central-heading"><Greeting />{toolbar}</header>
      {empty}
      {cards.length > 0 && (needsExpeditions && base ? <TaskDataProvider base={base}>{grid}</TaskDataProvider> : grid)}
    </>
  );
}

type GridProps = { layout: LawHomeLayout; cards: LawHomePlacement[]; base: string | null; baseNote: string | null; locked: readonly LawHomeCardId[]; persistedLocked: readonly LawHomeCardId[]; canManage: boolean; canEdit: boolean; onToggleLock: (id: LawHomeCardId) => void; onCommit: (next: LawHomeLayout) => void; onGridChange: (items: Layout) => boolean };

function Grid({ layout, cards, base, baseNote, locked, persistedLocked, canManage, canEdit, onToggleLock, onCommit, onGridChange }: GridProps) {
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
  const narrow = width < HOME_WIDE_BREAKPOINT;

  // As posições só são guardadas pela grade larga; as estreitas (duas colunas ou uma) derivam delas e não se movem.
  const saveFrom = (next: Layout) => {
    if (!narrow && canEdit) onGridChange(next);
  };

  // Os cartões só se soltam depois de segurados, para um toque ou uma rolagem não tirá-los do lugar.
  const movable = mounted && !narrow && canEdit;
  useEffect(() => (movable && containerRef.current ? holdGridHandles(containerRef.current, '.home-card__handle') : undefined), [movable, containerRef]);

  return (
    <div ref={containerRef} className="central-grid-host">
      {mounted && (
        <ResponsiveGridLayout
          className="central-grid"
          width={width}
          breakpoints={{ lg: HOME_WIDE_BREAKPOINT, md: HOME_PAIR_BREAKPOINT, sm: 0 }}
          cols={{ lg: 12, md: 2, sm: 1 }}
          layouts={{ lg: gridItems(cards), md: pairedItems(cards), sm: stackedItems(cards) }}
          rowHeight={HOME_ROW_HEIGHT}
          margin={[HOME_GAP, HOME_GAP]}
          containerPadding={[0, 0]}
          dragConfig={{ enabled: !narrow && canEdit, bounded: true, handle: '.home-card__handle', cancel: 'button, a, input, select, textarea' }}
          resizeConfig={{ enabled: !narrow && canEdit, handles: ['se'] }}
          onDragStop={saveFrom}
          onResizeStop={saveFrom}
        >
          {cards.map((card) => (
            <div key={card.id} data-card={card.id}>
              <HomeCard id={card.id} base={base} baseNote={baseNote} title={card.title} filter={card.filter} locked={locked.includes(card.id)} removable={!persistedLocked.includes(card.id)} canManage={canManage} canEdit={canEdit}
                onRemove={(id: LawHomeCardId) => onCommit(removeCard(layout, id))} onRename={(id: LawHomeCardId, title: string) => onCommit(renameCard(layout, id, title))} onToggleLock={onToggleLock}
                onFilter={(id: LawHomeCardId, filter) => onCommit(setCardFilter(layout, id, filter))} />
            </div>
          ))}
        </ResponsiveGridLayout>
      )}
    </div>
  );
}

/** "Adicionar cartão": o catálogo do que o perfil pode ver e ainda não está no painel, por módulo, e a restauração do padrão. */
type AddMenuProps = {
  layout: LawHomeLayout;
  permissions: readonly string[];
  onChange: (next: LawHomeLayout) => void;
  canManage: boolean;
  hasLocks: boolean;
  persistedLocked: readonly LawHomeCardId[];
  onSaveDefault: () => Promise<void>;
  onClearDefault: () => Promise<void>;
};

function AddMenu({ layout, permissions, onChange, canManage, hasLocks, persistedLocked, onSaveDefault, onClearDefault }: AddMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = availableToAdd(layout, permissions);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div className="central-display" ref={root}>
      <button ref={trigger} type="button" className="fs-btn act-edit central-display__trigger" aria-expanded={open} aria-controls="home-add-panel" onClick={() => setOpen(!open)}>
        Adicionar cartão
      </button>
      {open && (
        <div id="home-add-panel" className="central-display__panel home-add">
          {options.length === 0 && <p className="central-note">Todos os cartões disponíveis para o seu perfil já estão no painel.</p>}
          {HOME_MODULE_ORDER.map((module) => {
            const ids = options.filter((id) => HOME_CARDS[id].module === module);
            if (ids.length === 0) return null;
            return (
              <div key={module} className="central-display__group home-add__group">
                <p className="home-add__module">{module}</p>
                {ids.map((id) => (
                  <button key={id} type="button" className="home-add__option" onClick={() => onChange(addCard(layout, id))}>
                    + {HOME_CARDS[id].title}
                  </button>
                ))}
              </div>
            );
          })}
          <button type="button" className="fs-btn act-clear act-sm central-display__reset" onClick={() => { onChange(persistedLocked.reduce(addCard, resetLayout())); setOpen(false); }}>
            Restaurar disposição padrão
          </button>
          {canManage && (
            <div className="central-display__group home-add__group home-add__unit">
              <p className="home-add__module">Padrão da unidade</p>
              <button type="button" className="home-add__option" onClick={() => { void onSaveDefault(); setOpen(false); }}>
                Salvar esta disposição como padrão{hasLocks ? ' e travar os cartões marcados' : ''}
              </button>
              <button type="button" className="home-add__option" onClick={() => { void onClearDefault(); setOpen(false); }}>Remover o padrão da unidade</button>
              <p className="central-note">Use o cadeado do cartão para travá-lo: ninguém da unidade o remove.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
