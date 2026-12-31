import type { LawConsultationHealth } from '@fokus/contracts';
import { plural } from '../tasks/format';

/** Texto do card de saúde da fila (REI-853), sem React, para o teste. */
export function consultationHealthInsight(health: LawConsultationHealth): string {
  if (!health.available) return 'Nenhuma fonte externa está configurada neste ambiente: as consultas ficam desligadas.';
  const parts: string[] = [];
  if (health.pending > 0) parts.push(`${plural(health.pending, 'consulta na fila', 'consultas na fila')}`);
  if (health.running > 0) parts.push(`${plural(health.running, 'em execução', 'em execução')}`);
  if (health.failed > 0) parts.push(`${plural(health.failed, 'consulta com falha', 'consultas com falha')}`);
  if (parts.length === 0) return 'A fila do DataJud e do DJEN está em dia: nada pendente nem com falha.';
  return `${parts.join('; ')}.`;
}
