'use client';

import Button from '@atlaskit/button/default/button';
import { PageShell } from '@fokus/ui';
import { useMemo, useRef, useState } from 'react';
import { useLawSession } from '../session-context';
import {
  WEIGHT_TENTHS,
  formatProductionScore,
  parseTaskPoints,
  productionScore,
  productionScoreDenominator,
  productionScorePossible,
  readPreviewTaskPoints,
  weightLabel,
  type WeightTenths,
} from '../tasks/task-production-score';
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

function eligibilityLabel(person: PreviewPerson): string {
  if (person.eligible) return 'Elegível neste exemplo';
  return person.ineligibilityReason ?? 'Inelegível neste exemplo';
}

function needsReviewActions(outcome: PreviewOutcome): boolean {
  return outcome.kind === 'empty' || outcome.kind === 'unavailable' || outcome.kind === 'conflict';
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
        <p>Protótipo ilustrativo — o modo ponderado operacional está indisponível.</p>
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
  const peopleHeadingRef = useRef<HTMLHeadingElement>(null);
  const [limit, setLimit] = useState('8');
  const [complexity, setComplexity] = useState<WeightTenths>(6);
  const [taskPriority, setTaskPriority] = useState<WeightTenths>(6);
  const [processPriorities, setProcessPriorities] = useState('2');
  const [taskPoints, setTaskPoints] = useState(() => String(readPreviewTaskPoints()));
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(SAMPLE_PEOPLE.map((person) => [person.id, person.enabledByDefault])));
  const [outcome, setOutcome] = useState<PreviewOutcome>(idleOutcome);
  const [actionsOpen, setActionsOpen] = useState(false);

  const selected = useMemo(
    () => SAMPLE_PEOPLE.filter((person) => enabled[person.id]),
    [enabled],
  );

  const processCount = /^\d+$/.test(processPriorities.trim()) ? Number(processPriorities.trim()) : NaN;
  const points = parseTaskPoints(taskPoints);
  const taskScore = points !== null && Number.isInteger(processCount) && processCount >= 0
    ? productionScore(complexity, taskPriority, processCount, points)
    : null;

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
    if (taskScore === null || points === null) {
      setActionsOpen(false);
      setOutcome({
        kind: 'invalid_limit',
        title: 'Informe a pontuação da tarefa',
        message: 'Use a pontuação definida na criação (inteiro de 1 a 5) e um número de prioridades processuais válido.',
        tone: 'blocked',
        reason: 'Sem pontuação válida a prévia não propõe responsável.',
        reviewAlternative: 'Informe a pontuação da tarefa e as prioridades processuais, depois simule novamente.',
        noAssignment: 'Nenhuma tarefa foi atribuída. A aprovação humana continua obrigatória nesta prévia.',
      });
      return;
    }
    const next = simulateSuggestion(selected, Number(limit), taskScore);
    setOutcome(next);
    setActionsOpen(next.kind === 'suggestion');
  }

  function finish(next: PreviewOutcome) {
    setOutcome(next);
    setActionsOpen(false);
  }

  function focusPeople() {
    peopleHeadingRef.current?.focus();
    peopleHeadingRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  return (
    <div className="distribution-preview__layout">
      <p className="distribution-preview__notice" role="status">
        <strong>Modo ponderado operacional indisponível (REI-672).</strong>
        {' '}Esta tela é só protótipo: pessoas e métricas são fictícias e não usam membros reais nem a
        política de produção da unidade. Nada é salvo e nenhuma tarefa é atribuída. A pontuação da
        tarefa já persiste no cadastro via API; a distribuição ponderada ligada a essa política fica
        para ativação posterior (ver documentação de rollout).
      </p>

      <div className="distribution-preview__grid">
        <div className="distribution-preview__main">
          <section className="distribution-preview__card" aria-labelledby="distribution-parameters">
            <h2 id="distribution-parameters">Critérios de distribuição</h2>
            <p>As configurações abaixo são apenas exemplos para esta prévia.</p>
            <div className="distribution-preview__controls">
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
              <label className="distribution-preview__field">
                Complexidade (ct)
                <select
                  value={complexity}
                  aria-label="Complexidade da tarefa"
                  onChange={(event) => {
                    setComplexity(Number(event.target.value) as WeightTenths);
                    invalidateSuggestion();
                  }}
                >
                  {WEIGHT_TENTHS.map((value) => (
                    <option key={value} value={value}>{weightLabel(value)}</option>
                  ))}
                </select>
              </label>
              <label className="distribution-preview__field">
                Prioridade da tarefa (pt)
                <select
                  value={taskPriority}
                  aria-label="Prioridade da tarefa"
                  onChange={(event) => {
                    setTaskPriority(Number(event.target.value) as WeightTenths);
                    invalidateSuggestion();
                  }}
                >
                  {WEIGHT_TENTHS.map((value) => (
                    <option key={value} value={value}>{weightLabel(value)}</option>
                  ))}
                </select>
              </label>
              <label className="distribution-preview__field">
                Prioridades processuais (pp)
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={processPriorities}
                  aria-label="Quantidade de prioridades processuais"
                  onChange={(event) => {
                    setProcessPriorities(event.target.value);
                    invalidateSuggestion();
                  }}
                />
              </label>
              <label className="distribution-preview__field">
                Pontuação da tarefa (p)
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={taskPoints}
                  aria-describedby="distribution-points-help"
                  aria-label="Pontuação da tarefa"
                  onChange={(event) => {
                    setTaskPoints(event.target.value);
                    invalidateSuggestion();
                  }}
                />
              </label>
            </div>
            <p className="distribution-preview__help" id="distribution-limit-help">Entre 1 e 50 pendências neste exemplo.</p>
            <p className="distribution-preview__help" id="distribution-points-help">
              p é o número informado na criação da tarefa (1 a 5). A prévia lê o último valor sintético
              gravado na criação, quando houver.
            </p>
            <p className="distribution-preview__help">
              Soma = (ct + pt + pp + p) / (total possível / 5), com ct e pt na escala existente em décimos
              (0,2 a 1,0), pp = 10 × prioridades processuais e p = pontuação informada. O total possível
              usa o máximo de ct, pt e p mais o pp deste processo, para o teto da tarefa ser 5.
              {taskScore === null || points === null || !Number.isInteger(processCount) || processCount < 0
                ? ' Informe valores válidos para ver a pontuação desta tarefa.'
                : ` Total possível ${productionScorePossible(processCount)}; denominador ${formatProductionScore(productionScoreDenominator(processCount))}. Esta tarefa: ${formatProductionScore(taskScore)} pontos.`}
            </p>
          </section>

          <section className="distribution-preview__card" aria-labelledby="distribution-people">
            <h2 id="distribution-people" ref={peopleHeadingRef} tabIndex={-1}>Pessoas habilitadas</h2>
            <p>
              Exemplo de participantes. Elegíveis neste exemplo: ativas na unidade, habilitadas pela chefia
              e com acesso ao processo. A elegibilidade real será verificada pelo servidor.
            </p>
            <ul className="distribution-preview__people">
              {SAMPLE_PEOPLE.map((person) => (
                <li key={person.id} className={person.eligible ? undefined : 'is-ineligible'}>
                  <label>
                    <input
                      type="checkbox"
                      checked={Boolean(enabled[person.id])}
                      onChange={() => togglePerson(person)}
                    />
                    <span>
                      <strong>{person.name}</strong>
                      <small>Produção: {person.score} pontos · {person.pending} pendências</small>
                      <small className={person.eligible ? 'distribution-preview__eligible' : 'distribution-preview__blocked'}>
                        {eligibilityLabel(person)}
                      </small>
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
            <div
              className={`distribution-preview__outcome is-${outcome.tone}`}
              aria-live="polite"
              aria-atomic="true"
              data-kind={outcome.kind}
            >
              <strong>{outcome.title}</strong>
              <p>{outcome.message}</p>
              {outcome.reason ? (
                <p className="distribution-preview__reason">
                  <span className="distribution-preview__label">Motivo</span>
                  {outcome.reason}
                </p>
              ) : null}
              {outcome.reviewAlternative ? (
                <p className="distribution-preview__review">
                  <span className="distribution-preview__label">Revisão</span>
                  {outcome.reviewAlternative}
                </p>
              ) : null}
              {outcome.noAssignment ? (
                <p className="distribution-preview__guard">{outcome.noAssignment}</p>
              ) : null}
            </div>
            {actionsOpen ? (
              <div className="distribution-preview__actions" role="group" aria-label="Ações da sugestão">
                <Button appearance="primary" onClick={() => finish(confirmedOutcome())}>Confirmar nesta prévia</Button>
                <Button onClick={() => finish(cancelledOutcome())}>Cancelar prévia</Button>
                <Button onClick={() => finish(conflictOutcome())}>Simular conflito</Button>
              </div>
            ) : null}
            {needsReviewActions(outcome) ? (
              <div className="distribution-preview__actions" role="group" aria-label="Alternativas de revisão">
                <Button appearance="primary" onClick={runSimulation}>Simular novamente</Button>
                <Button onClick={focusPeople}>Revisar habilitados</Button>
              </div>
            ) : null}
          </section>
        </div>

        <aside className="distribution-preview__card distribution-preview__side" aria-labelledby="distribution-order">
          <h2 id="distribution-order">Como a escolha funciona</h2>
          <p className="distribution-preview__help">Ordem dos critérios aprovados</p>
          <ol className="distribution-preview__steps">
            <li>
              <strong>Verificar elegibilidade</strong>
              <span>Só entram pessoas ativas, habilitadas pela chefia e com acesso ao processo. Sem elegíveis, a prévia explica o motivo e não atribui.</span>
            </li>
            <li>
              <strong>Verificar pendências</strong>
              <span>Considerar habilitados abaixo do limite; se todos estiverem no limite ou acima, considerar todos.</span>
            </li>
            <li>
              <strong>Comparar produção</strong>
              <span>Priorizar a menor produção ponderada do mês, com cada tarefa somando (ct + pt + pp + p) / (total possível / 5), teto 5.</span>
            </li>
            <li>
              <strong>Desempatar e confirmar</strong>
              <span>Menos pendências; depois, maior intervalo desde o último recebimento por sorteio. A sugestão só vira atribuição após confirmação humana; conflito ou indisponibilidade nunca atribuem em silêncio.</span>
            </li>
          </ol>
        </aside>
      </div>
    </div>
  );
}
