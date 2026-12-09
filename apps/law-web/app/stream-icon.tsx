/**
 * Ícone do conjunto Streamline Ultimate (PNG, traço regular), servido de public/icons/streamline.
 * Decorativo por padrão: quem precisa de nome acessível deve usar o rótulo do próprio controle.
 */
import { Fragment } from 'react';
import { DEADLINE_ICON, deadlineState } from './tasks/deadline-state';

export type StreamIconName =
  | 'Arrow-Down-1--Streamline-Ultimate.png'
  | 'Keyboard-Arrow-Right--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Check-1--Streamline-Ultimate.png'
  | 'Remove-Square-1--Streamline-Ultimate.png'
  | 'Add-Square--Streamline-Ultimate.png'
  | 'Search-1--Streamline-Ultimate.png'
  | 'Information-Circle--Streamline-Ultimate.png'
  | 'Lock-1--Streamline-Ultimate.png'
  | 'Navigation-Menu-Horizontal--Streamline-Ultimate.png'
  | 'Calendar-Skull--Streamline-Ultimate.png'
  | 'Calendar-Warning--Streamline-Ultimate.png'
  | 'Calendar-Disable-1--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Edit-1--Streamline-Ultimate.png'
  | 'Pencil-1--Streamline-Ultimate.png'
  | 'Graph-Stats-Ascend--Streamline-Ultimate.png'
  | 'Graph-Stats-Descend--Streamline-Ultimate.png'
  | 'Reorder-Up--Streamline-Ultimate.png'
  | 'Reorder-Down--Streamline-Ultimate.png'
  | 'Question-Circle--Streamline-Ultimate.png'
  | 'Alert-Circle--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Warning--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Time--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Information--Streamline-Ultimate.png'
  | 'Calendar-Clock--Streamline-Ultimate.png'
  | 'Calendar-Check-1--Streamline-Ultimate.png'
  | 'Calendar-Question--Streamline-Ultimate.png'
  | 'Calendar-Remove--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Check-1--Streamline-Ultimate.png'
  | 'Remove-Square--Streamline-Ultimate.png'
  | 'Navigation-Menu-Horizontal--Streamline-Ultimate.png';

/** Ícone de prazo no padrão calendário: no prazo, próximo, vencido, vencido há mais de 3 dias ou concluído. */
export function DueMark({ dueStatus, daysUntilDue, stageCategory, nearDays }: { dueStatus: string; daysUntilDue: number | null; stageCategory?: string; nearDays?: number }) {
  return <StreamIcon name={DEADLINE_ICON[deadlineState({ dueStatus, daysUntilDue, stageCategory }, nearDays)]} />;
}

export function StreamIcon({ name, size = 14, rotate = 0, className }: { name: StreamIconName; size?: number; rotate?: number; className?: string }) {
  return (
    <img
      className={`stream-icon${className ? ` ${className}` : ''}`}
      src={`/icons/streamline/${name}`}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      style={rotate ? { transform: `rotate(${rotate}deg)` } : undefined}
    />
  );
}

const TEXT_GLYPHS: Record<string, { name: StreamIconName; rotate: number }> = {
  '→': { name: 'Keyboard-Arrow-Right--Streamline-Ultimate.png', rotate: 0 },
  '▲': { name: 'Graph-Stats-Ascend--Streamline-Ultimate.png', rotate: 0 },
  '▼': { name: 'Graph-Stats-Descend--Streamline-Ultimate.png', rotate: 0 },
  '↑': { name: 'Arrow-Down-1--Streamline-Ultimate.png', rotate: 180 },
  '↓': { name: 'Arrow-Down-1--Streamline-Ultimate.png', rotate: 0 },
};

/** Texto com setas e triângulos: cada símbolo vira o PNG correspondente, o resto segue como texto. */
export function GlyphText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(→|▲|▼|↑|↓)/).map((part, index) => {
        const glyph = TEXT_GLYPHS[part];
        return glyph
          ? <StreamIcon key={index} name={glyph.name} rotate={glyph.rotate} />
          : <Fragment key={index}>{part}</Fragment>;
      })}
    </>
  );
}

const STATUS_ICON: Record<string, StreamIconName> = {
  open: 'Single-Man-Actions-Information--Streamline-Ultimate.png',
  doing: 'Single-Man-Actions-Edit-1--Streamline-Ultimate.png',
  waiting: 'Single-Man-Actions-Time--Streamline-Ultimate.png',
  completed: 'Single-Man-Actions-Check-1--Streamline-Ultimate.png',
  done: 'Single-Man-Actions-Check-1--Streamline-Ultimate.png',
  closed: 'Single-Man-Actions-Check-1--Streamline-Ultimate.png',
};

/** Ícone PNG da etapa da tarefa (aberta, em andamento, aguardando, concluída). */
export function StatusIcon({ category }: { category: string }) {
  return <StreamIcon name={STATUS_ICON[category] ?? STATUS_ICON.open} />;
}
