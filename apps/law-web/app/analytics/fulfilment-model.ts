import type { LawFulfilmentReport } from '@fokus/contracts';

/** Da decisão ao cumprimento: textos sem React, para os testes. */
export const FEW = 'poucos casos';
export const daysText = (value: number): string => `${value.toLocaleString('pt-BR')} ${value === 1 ? 'dia' : 'dias'}`;
export const daysOr = (value: number | null): string => (value === null ? FEW : daysText(value));
const expeditions = (count: number): string => (count === 1 ? '1 expedição' : `${count} expedições`);

/** O que ficou fora da conta e o que ainda corre: sem isso, a mediana pareceria falar de tudo. */
export function fulfilmentNotes(report: LawFulfilmentReport): string[] {
  const { overall, waiting, minimumGroupSize } = report;
  const notes: string[] = [];
  const without = overall.completed - overall.measured;
  if (without > 0) notes.push(`${expeditions(without)} sem movimentação do DataJud ligada: não há data da decisão, e ${without === 1 ? 'ela conta' : 'elas contam'} só da abertura em diante.`);
  if (waiting.count > 0) notes.push(`${expeditions(waiting.count)} com data da decisão ainda em andamento${waiting.median === null ? '' : `, há ${daysText(waiting.median)} (mediana)`}. Só ${waiting.count === 1 ? 'entra' : 'entram'} na conta quando ${waiting.count === 1 ? 'for cumprida' : 'forem cumpridas'}.`);
  if (report.unfulfilled > 0) notes.push(`${expeditions(report.unfulfilled)} ${report.unfulfilled === 1 ? 'concluída' : 'concluídas'} sem nenhum destinatário cumprido: fora da conta.`);
  notes.push(`Mediana é o valor do meio: metade levou menos, metade levou mais. Com menos de ${minimumGroupSize} casos, o tempo não é mostrado.`);
  return notes;
}
