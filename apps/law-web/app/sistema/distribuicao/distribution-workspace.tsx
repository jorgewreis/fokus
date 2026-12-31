'use client';

import type { LawProductionDistributionPreview, LawProductionDistributionStatus } from '@fokus/contracts';
import { EmptyState, LoadingState, PageHeading, PageShell, StateCard } from '@fokus/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { lawSend } from '../../../lib/law-api';
import { invalidateLaw, lawQuery, lawQueryKey } from '../../../lib/law-query';
import { useLawSession } from '../../session-context';
import { plural } from '../../tasks/format';
import { distributionPeopleLabel, distributionPreviewInsight, productionPoints } from './distribution-model';
import './distribuicao.css';

/**
 * Sistema › Distribuição (REI-854): prévia com membros reais, política ativa e `selectByProduction`.
 * Não grava responsável na tarefa (fase 2 do rollout).
 */
export function DistributionWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.permissions.includes('work.catalog.manage'));
  if (!allowed) {
    return (
      <PageShell className="tasks sistema-distribuicao">
        <PageHeading title="Distribuição" description="Produção ponderada e prévia da próxima indicação." />
        <StateCard title="Sem permissão para gerenciar a distribuição">
          <p>Só quem gerencia o catálogo de tarefas vê esta prévia. Fale com a chefia.</p>
        </StateCard>
      </PageShell>
    );
  }
  return <Board />;
}

async function readJson<T>(response: Response): Promise<T> {
  return response.json() as Promise<T>;
}

function enabledSubjects(status: LawProductionDistributionStatus): Set<string> {
  return new Set(status.people.filter((person) => person.enabled && !person.absent).map((person) => person.subject));
}

function statusKeyOf(status: LawProductionDistributionStatus): string {
  return `${status.policyVersionId ?? 'off'}:${status.people.map((person) => `${person.subject}:${person.enabled ? 1 : 0}`).join(',')}`;
}

function Board() {
  const client = useQueryClient();
  const query = useQuery(lawQuery<LawProductionDistributionStatus>('/unit/production/distribution'));
  const [draft, setDraft] = useState<{ key: string; picked: Set<string>; preview: LawProductionDistributionPreview | null } | null>(null);

  const saveEligibility = useMutation({
    mutationFn: async (subjects: string[]) => readJson<LawProductionDistributionStatus>(
      await lawSend('PUT', '/unit/production/eligibility', { subjects }),
    ),
    onSuccess: (body) => {
      client.setQueryData(lawQueryKey('/unit/production/distribution'), body);
      setDraft(null);
    },
  });

  const runPreview = useMutation({
    mutationFn: async (input: { key: string; subjects: string[]; picked: Set<string> }) => ({
      key: input.key,
      picked: input.picked,
      preview: await readJson<LawProductionDistributionPreview>(
        await lawSend('POST', '/unit/production/distribution/preview', { subjects: input.subjects }),
      ),
    }),
    onSuccess: (body) => {
      setDraft({ key: body.key, picked: body.picked, preview: body.preview });
      void invalidateLaw('/unit/production/distribution');
    },
  });

  if (query.isPending) {
    return (
      <PageShell className="tasks sistema-distribuicao">
        <PageHeading title="Distribuição" description="Produção ponderada e prévia da próxima indicação." />
        <LoadingState variant="dashboard" label="Carregando a distribuição…" />
      </PageShell>
    );
  }
  if (query.isError || !query.data) {
    return (
      <PageShell className="tasks sistema-distribuicao">
        <PageHeading title="Distribuição" description="Produção ponderada e prévia da próxima indicação." />
        <StateCard tone="alert" title="Não foi possível carregar a distribuição">
          <p>Nenhuma informação foi alterada. Tente novamente em instantes.</p>
        </StateCard>
      </PageShell>
    );
  }

  const status = query.data;
  const statusKey = statusKeyOf(status);
  const picked = draft?.key === statusKey ? draft.picked : enabledSubjects(status);
  const preview = draft?.key === statusKey ? draft.preview : null;

  const toggle = (subject: string) => {
    const next = new Set(picked);
    if (next.has(subject)) next.delete(subject);
    else next.add(subject);
    setDraft({ key: statusKey, picked: next, preview: null });
  };

  return (
    <PageShell className="tasks sistema-distribuicao">
      <PageHeading title="Distribuição" description={status.active ? 'Defina quem pode receber tarefas e simule a próxima indicação.' : 'Quantas tarefas cada pessoa tem hoje.'} />
      {!status.active ? (
        <StateCard title="Como as tarefas são distribuídas">
          <p>A tarefa que o modelo entrega a um setor vai para quem teve menos pontos nos últimos 30 dias. No sorteio, vai para quem tem menos tarefas abertas. Quem está afastado na Agenda fica de fora dos dois.</p>
        </StateCard>
      ) : (
        <p className="distribution-note" role="note">
          Sorteio por produção ligado. Limite de tarefas abertas por pessoa: {status.pendingLimit}. A simulação não atribui tarefas.
        </p>
      )}

      {status.people.length === 0 ? (
        <EmptyState title="Nenhum servidor na unidade">
          <p>Cadastre pessoas com perfil de servidor para habilitá-las na distribuição.</p>
        </EmptyState>
      ) : !status.active ? (
        <section className="distribution-panel" aria-labelledby="distribution-people-title">
          <header>
            <h2 id="distribution-people-title">Tarefas abertas por pessoa</h2>
          </header>
          <ul className="distribution-people">
            {status.people.map((person) => (
              <li key={person.subject} className="distribution-load"><strong>{distributionPeopleLabel(person)}</strong><span>{plural(person.pendingTasks, 'tarefa aberta', 'tarefas abertas')}</span></li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="distribution-panel" aria-labelledby="distribution-people-title">
          <header>
            <h2 id="distribution-people-title">Pessoas habilitadas</h2>
            <p>Afastados pela Agenda ficam de fora do sorteio, mesmo marcados.</p>
          </header>
          <ul className="distribution-people">
            {status.people.map((person) => (
              <li key={person.subject}>
                <label className="distribution-person">
                  <input
                    type="checkbox"
                    checked={picked.has(person.subject)}
                    disabled={person.absent}
                    onChange={() => toggle(person.subject)}
                  />
                  <span>
                    <strong>{distributionPeopleLabel(person)}</strong>
                    <small>
                      {productionPoints(person.productionUnits)} de produção · {plural(person.pendingTasks, 'tarefa aberta', 'tarefas abertas')}
                      {person.elapsedSinceLastDraw === null
                        ? ' · nunca sorteado'
                        : ` · último sorteio há ${person.elapsedSinceLastDraw} dia${person.elapsedSinceLastDraw === 1 ? '' : 's'}`}
                    </small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="distribution-actions">
            <button
              type="button"
              className="fs-btn act-confirm"
              disabled={saveEligibility.isPending}
              onClick={() => saveEligibility.mutate([...picked])}
            >
              Salvar habilitados
            </button>
            <button
              type="button"
              className="fs-btn act-advance"
              disabled={runPreview.isPending || picked.size === 0}
              onClick={() => runPreview.mutate({ key: statusKey, subjects: [...picked], picked })}
            >
              Simular distribuição
            </button>
          </div>
          {(saveEligibility.isError || runPreview.isError) && (
            <p className="distribution-error" role="alert">Não foi possível concluir a ação. Confira a política e tente de novo.</p>
          )}
          <div className="distribution-outcome" role="status" aria-live="polite">
            {preview ? (
              <>
                <strong>{preview.suggestedSubject ? 'Prévia pronta' : 'Sem sugestão'}</strong>
                <p>{distributionPreviewInsight(preview, status.people)}</p>
              </>
            ) : (
              <>
                <strong>Nenhuma simulação realizada</strong>
                <p>O resultado aparecerá aqui. Nenhuma tarefa é atribuída nesta tela.</p>
              </>
            )}
          </div>
        </section>
      )}
    </PageShell>
  );
}
