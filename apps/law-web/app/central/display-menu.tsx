'use client';

import { LAW_CENTRAL_WIDGET_IDS, type LawCentralLayout, type LawCentralWidgetId } from '@fokus/contracts';
import { useEffect, useRef } from 'react';
import { useCentralStore } from './central-store';
import { CENTRAL_WIDGET_TITLES, resetLayout, toggleWidget, visibleWidgets } from './grid-layout';

type DisplayMenuProps = {
  layout: LawCentralLayout;
  onChange: (next: LawCentralLayout) => void;
};

/**
 * The Display menu, in the style of Linear: the options of the page sit in this menu, not in its body.
 * Only the visibility of each widget and the reset are here; widgets are moved by dragging their headers.
 */
export function DisplayMenu({ layout, onChange }: DisplayMenuProps) {
  const open = useCentralStore((state) => state.displayOpen);
  const setOpen = useCentralStore((state) => state.setDisplayOpen);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const visible = visibleWidgets(layout).length;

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
  }, [open, setOpen]);

  return (
    <div className="central-display" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="fs-btn act-step central-display__trigger"
        aria-expanded={open}
        aria-controls="central-display-panel"
        onClick={() => setOpen(!open)}
      >
        Exibir
      </button>
      {open && (
        <div id="central-display-panel" className="central-display__panel">
          <fieldset className="central-display__group">
            <legend>Widgets</legend>
            {LAW_CENTRAL_WIDGET_IDS.map((id: LawCentralWidgetId) => {
              const widget = layout.widgets.find((item) => item.id === id);
              // The last visible widget cannot be hidden: the menu keeps it checked and disabled.
              const locked = Boolean(widget?.visible) && visible === 1;
              return (
                <label key={id} className="central-display__option">
                  <input
                    type="checkbox"
                    checked={Boolean(widget?.visible)}
                    disabled={locked}
                    onChange={() => onChange(toggleWidget(layout, id))}
                  />
                  {CENTRAL_WIDGET_TITLES[id]}
                </label>
              );
            })}
          </fieldset>
          <button type="button" className="fs-btn act-clear central-display__reset" onClick={() => onChange(resetLayout())}>
            Restaurar disposição padrão
          </button>
        </div>
      )}
    </div>
  );
}
