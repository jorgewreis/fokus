'use client';

import { isValidCnjNumber, type LawProcess } from '@fokus/contracts';
import { useEffect, useState } from 'react';
import { LawApiError, lawGet } from '../../lib/law-api';
import { legalPriorityLabels } from './format';

export type ProcessState =
  | { status: 'idle' | 'invalid' | 'loading' | 'missing' | 'failed' }
  | { status: 'found'; process: LawProcess };

const COMPLETE_DIGITS = 20;

/** Looks the case up once the typed number is a valid CNJ. Nothing is shown for an invalid one. */
export function useProcess(value: string, allowed: boolean): ProcessState {
  const cnj = value.trim();
  const valid = allowed && isValidCnjNumber(cnj);
  const [found, setFound] = useState<{ cnj: string; state: ProcessState } | null>(null);

  useEffect(() => {
    if (!valid) return;
    let active = true;
    lawGet<LawProcess>(`/processes/${encodeURIComponent(cnj)}`).then(
      (process) => { if (active) setFound({ cnj, state: { status: 'found', process } }); },
      (error: unknown) => {
        if (active) setFound({ cnj, state: { status: error instanceof LawApiError && error.status === 404 ? 'missing' : 'failed' } });
      },
    );
    return () => { active = false; };
  }, [cnj, valid]);

  if (!allowed) return { status: 'idle' };
  if (!valid) return { status: cnj.replace(/\D/g, '').length >= COMPLETE_DIGITS ? 'invalid' : 'idle' };
  return found?.cnj === cnj ? found.state : { status: 'loading' };
}

const messages = {
  invalid: 'Número CNJ inválido: os dados do processo não são exibidos.',
  loading: 'Consultando o processo…',
  missing: 'Processo não encontrado. Se ele ainda não existe, será cadastrado automaticamente só com o número ao salvar.',
  failed: 'Não foi possível consultar os dados do processo.',
} as const;

/** Read-only summary of the case: priorities belong to its registration and are not edited here. */
export function ProcessBlock({ state }: { state: ProcessState }) {
  if (state.status === 'idle') return null;
  if (state.status !== 'found') return <p className="panel-note" role="status">{messages[state.status]}</p>;
  const { process } = state;
  return (
    <section className="panel-process" aria-label="Dados do processo">
      <dl>
        <dt>Classe</dt><dd>{process.className ?? 'Não informada'}</dd>
        <dt>Assuntos</dt><dd>{process.subjects.join(', ') || 'Não informados'}</dd>
        <dt>Réu</dt><dd>{process.defendantName ?? 'Não informado'}</dd>
        <dt>Prioridades legais</dt>
        <dd>{process.legalPriorities.map((priority) => legalPriorityLabels[priority.code]).join(', ') || 'Nenhuma'}</dd>
      </dl>
    </section>
  );
}
