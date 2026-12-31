'use client';

import { Icon } from '@fokus/ui';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import './tool-menu.css';

/** A toolbar menu: one visible button that opens a panel of actions, closed by Escape or an outside press. */
export function ToolMenu({ label, disabled, className, children }: { label: string; disabled?: boolean; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // An open nested panel (the column list) closes first, so focus stays inside the menu.
      if (root.current?.querySelector('.task-columns__panel')) return;
      setOpen(false);
      root.current?.querySelector('button')?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <div className={className ? `tool-menu ${className}` : 'tool-menu'} ref={root} onClick={(event) => {
      // Choosing an action closes the menu; the toggle and the panel's own controls keep it open.
      const target = event.target as HTMLElement;
      if (target.closest('[data-close-menu]')) setOpen(false);
    }}>
      <button type="button" aria-expanded={open} aria-controls={panelId} disabled={disabled} onClick={() => setOpen((value) => !value)}>
        {label} <Icon name="chevron-down" size={12} className="chevron" />
      </button>
      {open && <div id={panelId} className="tool-menu__panel" role="group" aria-label={label}>{children}</div>}
    </div>
  );
}
