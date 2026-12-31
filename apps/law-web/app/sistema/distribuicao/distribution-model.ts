import { lawShortName, type LawProductionDistributionPerson, type LawProductionDistributionPreview } from '@fokus/contracts';

/** A API soma em décimos de ponto; a tela mostra pontos. */
export function productionPoints(tenths: number): string {
  const points = tenths / 10;
  return `${points.toLocaleString('pt-BR')} ${points === 1 ? 'ponto' : 'pontos'}`;
}

/** Texto da prévia (REI-854), sem React, para o teste. */
export function distributionPreviewInsight(
  preview: Pick<LawProductionDistributionPreview, 'suggestedSubject' | 'draw'>,
  people: readonly LawProductionDistributionPerson[],
): string {
  const subject = preview.suggestedSubject;
  if (!subject) return 'Nenhuma pessoa elegível para a distribuição com os critérios atuais.';
  const person = people.find((row) => row.subject === subject);
  const name = lawShortName(person?.displayName) || subject;
  const tied = preview.draw.tied.length;
  const below = preview.draw.considered.some((row) => row.pendingTasks < preview.draw.pendingLimit);
  const pool = below ? 'Há quem esteja abaixo do limite de tarefas abertas.' : 'Todas as pessoas selecionadas estão no limite ou acima.';
  return `${pool} Sugestão: ${name}. Produção: ${productionPoints(person?.productionUnits ?? 0)}; tarefas abertas: ${person?.pendingTasks ?? 0}.${tied > 1 ? ` Sorteio entre ${tied} empatados.` : ''}`;
}

export function distributionPeopleLabel(person: LawProductionDistributionPerson): string {
  const name = lawShortName(person.displayName) || person.subject;
  if (person.absent) return `${name} (afastado)`;
  return name;
}
