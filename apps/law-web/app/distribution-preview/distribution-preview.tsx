'use client';

import Button from '@atlaskit/button/default/button';
import { PageShell } from '@fokus/ui';
import { useMemo, useState } from 'react';
import { useLawSession } from '../session-context';
import {
  SAMPLE_PEOPLE,
  cancelledOutcome,
  confirmedOutcome,
  conflictOutcome,
  idleOutcome,
  invalidatedOutcome,
  simulateSuggestion,
  type PreviewOutcome,
  type PreviewPerson,
} from './simulate';

function daysLabel(days: number): string {
  return Number.isFinite(days) ? `Último sorteio: há ${days} dias` : 'Não recebeu por sorteio desde a implantação';
}

export function DistributionPreviewWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && (
    authorization.permissions.includes('work.catalog.manage')
    || authorization.permissions.includes('work.confirm_assignment')
  ));

  return (
    <PageShell className="tasks distribution-preview">
      <header className="tasks-heading">
        <h1>Distribuição de tarefas</h1>
        <p>Prévia sintética da proposta e da confirmação da chefia, com dados fictícios.</p>
      </header>
      {allowed ? <DistributionPreview /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para ver a prévia</h2>
          <p>Somente a chefia e quem gerencia o catálogo consultam esta simulação.</p>
        </section>
      )}
    </PageShell>
  );
}

function DistributionPreview() {
  const [limit, setLimit] = useState('8');
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(SAMPLE_PEOPLE.map((person) => [person.id, person.enabledByDefault])));
  const [outcome, setOutcome] = useState<PreviewOutcome>(idleOutcome);
  const [actionsOpen, setActionsOpen] = useState(false);

  const selected = useMemo(
    () => SAMPLE_PEOPLE.filter((person) => enabled[person.id]),
    [enabled],
  );

  function invalidateSuggestion() {
    if (!actionsOpen) return;
    setActionsOpen(false);
    setOutcome(invalidatedOutcome());
  }

  function togglePerson(person: PreviewPerson) {
    setEnabled((current) => ({ ...current, [person.id]: !current[person.id] }));
    invalidateSuggestion();
  }

  function runSimulation() {
    const next = simulateSuggestion(selected, Number(limit));
    setOutcome(next);
    setActionsOpen(next.kind === 'suggestion');
  }

  function finish(next: PreviewOutcome) {
    setOutcome(next);
    setActionsOpen(false);
  }

  return (
    <div className="distribution-preview__layout">
      <p className="distribution-preview__notice" role="note">
        <strong>Prévia de funcionamento.</strong> Valores, pessoas e resultados são fictícios.
        Alterações nesta tela não são salvas nem distribuem tarefas.
      </p>

      <div className="distribution-preview__grid">
        <div className="distribution-preview__main">
          <section className="distribution-preview__card" aria-labelledby="distribution-parameters">
            <h2 id="distribution-parameters">Critérios de distribuição</h2>
            <p>As configurações abaixo são apenas exemplos para esta prévia.</p>
            <label className="distribution-preview__field">
              Limite de pendências
              <input
                type="number"
                min={1}
                max={50}
                value={limit}
                aria-describedby="distribution-limit-help"
                onChange={(event) => {
                  setLimit(event.target.value);
                  invalidateSuggestion();
                }}
              />
            </label>
            <p className="distribution-preview__help" id="distribution-limit-help">Entre 1 e 50 pendências neste exemplo.</p>
            <p className="distribution-preview__help">
              Cada tarefa concluída contribui para a produção ponderada do mês. A amostra abaixo usa totais
              fictícios já somados; a parcela própria da tarefa na produção ainda não tem valor definitivo nesta prévia.
            </p>
          </section>

          <section className="distribution-preview__card" aria-labelledby="distribution-people">
            <h2 id="distribution-people">Pessoas habilitadas</h2>
            <p>Exemplo de participantes. A elegibilidade real será verificada pelo servidor.</p>
            <ul className="distribution-preview__people">
              {SAMPLE_PEOPLE.map((person) => (
                <li key={person.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={Boolean(enabled[person.id])}
                      onChange={() => togglePerson(person)}
                    />
                    <span>
                      <strong>{person.name}</strong>
                      <small>Produção: {person.score} pontos · {person.pending} pendências</small>
                    </span>
                  </label>
                  <span className="distribution-preview__meta">{daysLabel(person.days)}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="distribution-preview__card" aria-labelledby="distribution-simulation">
            <h2 id="distribution-simulation">Prévia da distribuição</h2>
            <p>Altere os participantes ou o limite para observar os critérios com esta amostra.</p>
            <Button appearance="primary" onClick={runSimulation}>Simular distribuição</Button>
            <div className="distribution-preview__outcome" aria-live="polite" aria-atomic="true">
              <strong>{outcome.title}</strong>
              <p>{outcome.message}</p>
            </div>
            {actionsOpen ? (
              <div className="distribution-preview__actions" role="group" aria-label="Ações da sugestão">
                <Button appearance="primary" onClick={() => finish(confirmedOutcome())}>Confirmar nesta prévia</Button>
                <Button onClick={() => finish(cancelledOutcome())}>Cancelar prévia</Button>
                <Button onClick={() => finish(conflictOutcome())}>Simular conflito</Button>
              </div>
            ) : null}
          </section>
        </div>

        <aside className="distribution-preview__card distribution-preview__side" aria-labelledby="distribution-order">
          <h2 id="distribution-order">Como a escolha funciona</h2>
          <p className="distribution-preview__help">Ordem dos critérios aprovados</p>
          <ol className="distribution-preview__steps">
            <li>
              <strong>Verificar pendências</strong>
              <span>Considerar habilitados abaixo do limite; se todos estiverem no limite ou acima, considerar todos.</span>
            </li>
            <li>
              <strong>Comparar produção</strong>
              <span>Priorizar a menor produção ponderada do mês.</span>
            </li>
            <li>
              <strong>Desempatar</strong>
              <span>Menos pendências; depois, maior intervalo desde o último recebimento por sorteio. Quem não recebeu por sorteio desde a implantação tem prioridade nesse critério. Se persistir, sorteio.</span>
            </li>
          </ol>
        </aside>
      </div>
    </div>
  );
}
