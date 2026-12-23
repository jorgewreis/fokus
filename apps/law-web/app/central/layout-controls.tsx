'use client';

import { LAW_CENTRAL_COLUMNS } from '@fokus/contracts';
import { Button } from '@fokus/ui';
import { useState } from 'react';
import { sortLayoutItemsByRowCol, verticalCompactor, type Layout, type LayoutItem } from 'react-grid-layout';

type LayoutControlsProps = {
  items: Layout;
  title: (id: string) => string;
  onChange: (layout: Layout) => boolean;
};

/** Se os cartões trocados não couberem nos espaços antigos, preserva a ordem e as dimensões em novas fileiras. */
function placeInOrder(items: Layout): Layout {
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  return items.map((item) => {
    if (x + item.w > LAW_CENTRAL_COLUMNS) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    const placed = { ...item, x, y };
    x += item.w;
    rowHeight = Math.max(rowHeight, item.h);
    return placed;
  });
}

export function LayoutControls({ items, title, onChange }: LayoutControlsProps) {
  const [selected, setSelected] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const ordered = sortLayoutItemsByRowCol(items);
  const card = ordered.find((item) => item.i === selected) ?? ordered[0];
  if (!card) return null;
  const index = ordered.indexOf(card);
  const name = title(card.i);

  function apply(next: Layout, description: string) {
    if (!card) return;
    setSelected(card.i);
    if (onChange(next)) setAnnouncement(description);
  }

  function move(direction: -1 | 1) {
    const other = ordered[index + direction];
    if (!card || !other) return;
    const swap = (item: LayoutItem, anchor: LayoutItem) => ({ ...item, x: Math.min(anchor.x, LAW_CENTRAL_COLUMNS - item.w), y: anchor.y });
    const desired = [...ordered];
    [desired[index], desired[index + direction]] = [other, card];
    const compacted = verticalCompactor.compact(ordered.map((item) => (
      item.i === card.i ? swap(item, other) : item.i === other.i ? swap(item, card) : item
    )), LAW_CENTRAL_COLUMNS);
    const position = sortLayoutItemsByRowCol(compacted).findIndex((item) => item.i === card.i);
    apply(position === index + direction ? compacted : placeInOrder(desired), `${name} movido para a posição ${index + direction + 1}.`);
  }

  function resize(w: number, h: number) {
    if (!card || w < (card.minW ?? 2) || w > LAW_CENTRAL_COLUMNS || h < (card.minH ?? 2) || h > (card.maxH ?? 40)) return;
    const next = items.map((item) => item.i === card.i ? { ...item, x: Math.min(item.x, LAW_CENTRAL_COLUMNS - w), w, h } : item);
    apply(verticalCompactor.compact(next, LAW_CENTRAL_COLUMNS), `${name} tem agora ${w} colunas e ${h} linhas.`);
  }

  return (
    <details className="central-layout-controls">
      <summary className="central-display__trigger">Ajustar disposição</summary>
      <div className="central-layout-controls__fields">
        <label>Cartão <select value={card.i} onChange={(event) => { setSelected(event.target.value); setAnnouncement(''); }}>
          {ordered.map((item) => <option key={item.i} value={item.i}>{title(item.i)}</option>)}
        </select></label>
        <div role="group" aria-label="Posição do cartão">
          <Button action="step" aria-disabled={index === 0} onClick={() => move(-1)}>Mover antes</Button>
          <Button action="step" aria-disabled={index === ordered.length - 1} onClick={() => move(1)}>Mover depois</Button>
        </div>
        <div role="group" aria-label="Tamanho do cartão">
          <Button action="step" aria-disabled={card.w <= (card.minW ?? 2)} onClick={() => resize(card.w - 1, card.h)}>Reduzir largura</Button>
          <Button action="step" aria-disabled={card.w >= LAW_CENTRAL_COLUMNS} onClick={() => resize(card.w + 1, card.h)}>Aumentar largura</Button>
          <Button action="step" aria-disabled={card.h <= (card.minH ?? 2)} onClick={() => resize(card.w, card.h - 1)}>Reduzir altura</Button>
          <Button action="step" aria-disabled={card.h >= (card.maxH ?? 40)} onClick={() => resize(card.w, card.h + 1)}>Aumentar altura</Button>
        </div>
        <p className="central-note">{card.w} colunas e {card.h} linhas. A largura vale para a grade em telas largas.</p>
        <span role="status" className="central-note">{announcement}</span>
      </div>
    </details>
  );
}
