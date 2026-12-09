'use client';

import Button from '@atlaskit/button/default/button';
import Checkbox from '@atlaskit/checkbox';
import { LAW_TASK_LIST_ESSENTIAL_COLUMNS, type LawTaskListPreferences } from '@fokus/contracts';
import { useEffect, useId, useRef, useState } from 'react';
import { columnLabels } from './format';
import { StreamIcon } from '../stream-icon';

type Columns = LawTaskListPreferences['columns'];

/** The selection column stays first; the others can be reordered. */
function move(columns: Columns, id: string, step: -1 | 1): Columns {
  const next = [...columns];
  const from = next.findIndex((column) => column.id === id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= next.length || next[to]!.id === 'select') return columns;
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

export function ColumnMenu({ columns, disabled, onChange }: { columns: Columns; disabled: boolean; onChange: (columns: Columns) => void }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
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

  const movable = columns.filter((column) => column.id !== 'select');
  return (
    <div className="task-columns" ref={root}>
      <Button aria-expanded={open} aria-controls={panelId} isDisabled={disabled} onClick={() => setOpen((value) => !value)}>Colunas</Button>
      {open && (
        <div className="task-columns__panel" id={panelId} role="group" aria-label="Colunas visíveis e ordem">
          <ul>
            {movable.map((column, index) => {
              const essential = LAW_TASK_LIST_ESSENTIAL_COLUMNS.includes(column.id);
              const label = columnLabels[column.id];
              return (
                <li key={column.id}>
                  <Checkbox
                    label={essential ? `${label} (essencial)` : label}
                    isChecked={column.visible}
                    isDisabled={essential}
                    onChange={() => onChange(columns.map((item) => item.id === column.id ? { ...item, visible: !item.visible } : item))}
                  />
                  <span className="task-columns__moves">
                    <button type="button" aria-label={`Mover ${label} para antes`} disabled={index === 0} onClick={() => onChange(move(columns, column.id, -1))}><StreamIcon name="Arrow-Down-1--Streamline-Ultimate.png" rotate={180} /></button>
                    <button type="button" aria-label={`Mover ${label} para depois`} disabled={index === movable.length - 1} onClick={() => onChange(move(columns, column.id, 1))}><StreamIcon name="Arrow-Down-1--Streamline-Ultimate.png" /></button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
