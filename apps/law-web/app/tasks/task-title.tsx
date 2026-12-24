import type { ReactNode } from 'react';
import { fullTaskCode, shortTaskTitle } from './task-code-display';

export { shortTaskTitle };

/** Nome da tarefa para a tela: forma curta no texto e ID completo na dica. */
export function TaskTitle({ title }: { title: string }): ReactNode {
  const code = fullTaskCode(title);
  if (!code) return title;
  const [id, ...name] = shortTaskTitle(title).split(' - ');
  return <span data-tip={`ID completo: ${code}`}><span className="task-code">{id} - </span>{name.join(' - ')}</span>;
}
