/**
 * Ícones do Law sobre o `Icon` do @fokus/ui (Fokus Icons, base Lucide): prazo, etapa da tarefa e as setas e
 * triângulos escritos no texto. Decorativos: quem precisa de nome acessível usa o rótulo do próprio controle.
 */
import { Fragment } from 'react';
import { Icon, type IconName, type IconTone } from '@fokus/ui';
import { DEADLINE_ICON, deadlineState, type DeadlineState } from './tasks/deadline-state';

export function DeadlineIcon({ state, size }: { state: DeadlineState; size?: number }) {
  const icon = DEADLINE_ICON[state];
  return <Icon name={icon.name} tone={icon.tone} strong={icon.strong} size={size} />;
}

/** Ícone de prazo no padrão calendário: no prazo, próximo, vencido, vencido há mais de 3 dias ou concluído. */
export function DueMark({ dueStatus, daysUntilDue, stageCategory, nearDays }: { dueStatus: string; daysUntilDue: number | null; stageCategory?: string; nearDays?: number }) {
  return <DeadlineIcon state={deadlineState({ dueStatus, daysUntilDue, stageCategory }, nearDays)} />;
}

const TEXT_GLYPHS: Record<string, { name: IconName; tone?: IconTone }> = {
  '→': { name: 'arrow-right' },
  '▲': { name: 'trending-up', tone: 'success' },
  '▼': { name: 'trending-down', tone: 'danger' },
  '↑': { name: 'arrow-up' },
  '↓': { name: 'arrow-down' },
};

/** Texto com setas e triângulos: cada símbolo vira o ícone correspondente, o resto segue como texto. */
export function GlyphText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(→|▲|▼|↑|↓)/).map((part, index) => {
        const glyph = TEXT_GLYPHS[part];
        return glyph
          ? <Icon key={index} name={glyph.name} tone={glyph.tone} />
          : <Fragment key={index}>{part}</Fragment>;
      })}
    </>
  );
}

const STATUS_ICON: Record<string, { name: IconName; tone: IconTone }> = {
  open: { name: 'circle-dashed', tone: 'neutral' },
  doing: { name: 'circle-dot', tone: 'primary' },
  waiting: { name: 'circle-pause', tone: 'warning' },
  completed: { name: 'circle-check', tone: 'success' },
  done: { name: 'circle-check', tone: 'success' },
  closed: { name: 'circle-check', tone: 'success' },
};

/** Ícone da etapa da tarefa (aberta, em andamento, aguardando, concluída). */
export function StatusIcon({ category }: { category: string }) {
  const icon = STATUS_ICON[category] ?? STATUS_ICON.open!;
  return <Icon name={icon.name} tone={icon.tone} />;
}
