'use client';

import { Button, DataTable } from '@fokus/ui';
import { templateSteps, type LawExpeditionTemplate, type LawOpenTemplateExpedition } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { formatInCourt } from '../../lib/dates';
import { lawQuery, useRefetchWhenChanged } from '../../lib/law-query';
import { describeMigration, migrationChangesAnything, previewMigration } from './migration-preview';
import { failureMessages, messageFor, statusNames, templatesPath } from './template-messages';
import { compareVersions, daysLabel, entryText, type TaskChange } from './template-versions';

type Version = LawExpeditionTemplate['versions'][number];

const describeChange = (change: TaskChange): string | null => {
  switch (change.kind) {
    case 'added': return `Incluída: ${change.title}, em ${change.to} dias`;
    case 'removed': return `Removida: ${change.title}, que tinha ${change.from} dias`;
    case 'changed': return `Prazo alterado: ${change.title}, de ${change.from} para ${change.to} dias`;
    case 'unchanged': return null;
  }
};

/** Versões publicadas de um modelo, comparação entre elas, expedições antigas a migrar, arquivamento e exclusão. */
export function TemplateDetail({ spaceId, template, asking, onBack, onEdit, onChanged, onRemoved }: {
  spaceId: string; template: LawExpeditionTemplate; asking: 'archive' | 'delete' | null; onBack: () => void; onEdit: () => void; onChanged: () => void; onRemoved: () => void;
}) {
  const versions = template.versions;
  const [viewNumber, setViewNumber] = useState(template.currentVersion);
  const [fromNumber, setFromNumber] = useState(Math.max(1, template.currentVersion - 1));
  const [toNumber, setToNumber] = useState(template.currentVersion);
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(asking);
  const [typedName, setTypedName] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const viewed: Version | undefined = versions.find((version) => version.number === viewNumber) ?? versions.at(-1);
  const from = versions.find((version) => version.number === fromNumber);
  const to = versions.find((version) => version.number === toNumber);
  const differences = from && to ? compareVersions(from.tasks, to.tasks).map(describeChange).filter(Boolean) : [];
  const active = template.status === 'active';
  const path = `${templatesPath(spaceId)}/${encodeURIComponent(template.id)}`;

  async function remove(permanent: boolean) {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    try {
      await lawSend('DELETE', path, { permanent });
      if (permanent) { onRemoved(); return; }
      setConfirm(null);
      setNotice('Modelo arquivado. Ele sai da criação de expedições, e as versões e o histórico continuam consultáveis.');
      onChanged();
    } catch (error) {
      if (error instanceof LawApiError && error.code === 'template_archived_in_use') {
        setConfirm(null);
        setNotice(failureMessages.template_archived_in_use ?? null);
        onChanged();
      } else {
        setProblem(messageFor(error));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="templates-detail" aria-labelledby="templates-detail-title">
      <header className="templates-detail__heading">
        <h2 id="templates-detail-title">{template.name}</h2>
        <span className={`templates-status templates-status--${template.status}`}>{statusNames[template.status]}</span>
        <span className="templates-meta">Versão atual: {template.currentVersion}</span>
        <span className="templates-buttons">
          <Button action="back" onClick={onBack} isDisabled={busy}>Voltar aos modelos</Button>
          {active && <Button action="edit" onClick={onEdit} isDisabled={busy}>Editar</Button>}
          {active && <Button action="interrupt" onClick={() => { setConfirm('archive'); setNotice(null); }} isDisabled={busy}>Arquivar</Button>}
          <Button action="delete" onClick={() => { setConfirm('delete'); setTypedName(''); setNotice(null); }} isDisabled={busy}>Excluir definitivamente</Button>
        </span>
      </header>

      {notice && <p className="templates-notice" role="status">{notice}</p>}
      {problem && <p className="tasks-alert" role="alert">{problem}</p>}

      {confirm === 'archive' && (
        <section className="templates-confirm" aria-label="Confirmar arquivamento">
          <p>O modelo deixa de aparecer na criação de expedições. As versões e o histórico são preservados.</p>
          <Button action="interrupt" onClick={() => void remove(false)} isDisabled={busy}>Confirmar arquivamento</Button>
          <Button action="cancel" onClick={() => setConfirm(null)} isDisabled={busy}>Cancelar</Button>
        </section>
      )}
      {confirm === 'delete' && (
        <section className="templates-confirm templates-confirm--danger" aria-label="Confirmar exclusão definitiva">
          <p>
            A exclusão definitiva apaga o modelo e todas as versões. Ela só é possível se nenhuma expedição usou o modelo;
            caso contrário, o modelo é arquivado. O ato fica registrado na auditoria com seu nome e a data.
          </p>
          <label className="templates-field">Digite <strong>{template.name}</strong> para confirmar
            <input value={typedName} onChange={(event) => setTypedName(event.target.value)} autoComplete="off" />
          </label>
          <Button action="delete-final" onClick={() => void remove(true)} isDisabled={busy || typedName !== template.name}>
            Excluir definitivamente
          </Button>
          <Button action="cancel" onClick={() => setConfirm(null)} isDisabled={busy}>Cancelar</Button>
        </section>
      )}

      {!active && <p className="templates-note">Modelo arquivado: não é possível publicar novas versões nem criar expedições a partir dele.</p>}

      <section className="templates-versions" aria-label="Versões">
        <h3>Versões</h3>
        <div className="templates-version-list">
          {versions.map((version) => (
            <button key={version.number} type="button" className="task-chip" aria-pressed={viewed?.number === version.number}
              onClick={() => setViewNumber(version.number)}>
              Versão {version.number}{version.number === template.currentVersion ? ' (atual)' : ''}
            </button>
          ))}
        </div>
        {viewed && (
          <>
            <p className="templates-meta">Publicada em {formatInCourt(viewed.publishedAt)}</p>
            <DataTable className="task-table task-table--comfortable" aria-label={`Tarefas da versão ${viewed.number}`} rows={viewed.tasks}
              getRowId={(task) => String(task.position)}
              columns={[
                { id: 'position', header: 'Passo', cell: (task) => templateSteps(viewed.tasks)[task.position - 1] },
                { id: 'title', header: 'Tarefa', cell: (task) => task.title },
                { id: 'due', header: 'Prazo', cell: (task) => daysLabel(task.dueInDays, task.deadlineRule) },
                { id: 'entry', header: 'Entra', cell: (task) => entryText(task, viewed.questions ?? []) },
              ]} />
          </>
        )}
      </section>

      <section className="templates-compare" aria-label="Comparar versões">
        <h3>Comparar versões</h3>
        <div className="templates-buttons">
          <label className="templates-field">Versão de origem
            <select value={fromNumber} onChange={(event) => setFromNumber(Number(event.target.value))}>
              {versions.map((version) => <option key={version.number} value={version.number}>Versão {version.number}</option>)}
            </select>
          </label>
          <label className="templates-field">Versão de comparação
            <select value={toNumber} onChange={(event) => setToNumber(Number(event.target.value))}>
              {versions.map((version) => <option key={version.number} value={version.number}>Versão {version.number}</option>)}
            </select>
          </label>
        </div>
        {fromNumber === toNumber
          ? <p className="templates-note">Escolha duas versões diferentes para ver o que mudou.</p>
          : differences.length === 0
            ? <p className="templates-note">Nenhuma diferença de tarefas ou prazos entre as versões.</p>
            : <ul className="templates-differences">{differences.map((line) => <li key={line}>{line}</li>)}</ul>}
      </section>

      {active && template.currentVersion > 1 && <OpenExpeditions spaceId={spaceId} template={template} />}
    </article>
  );
}

/** Expedições abertas em versão anterior: a chefia revisa o efeito e confirma a migração, uma expedição por vez (REI-677). */
function OpenExpeditions({ spaceId, template }: { spaceId: string; template: LawExpeditionTemplate }) {
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const path = `${templatesPath(spaceId)}/${encodeURIComponent(template.id)}`;
  const current = template.versions.find((version) => version.number === template.currentVersion);
  // Uma versão nova muda quais expedições ficaram para trás: a lista é lida de novo.
  const open = useQuery({ ...lawQuery<LawOpenTemplateExpedition[]>(`${path}/open-expeditions`), staleTime: 0 });
  const items = open.data ?? null;
  const failed = open.isError;
  useRefetchWhenChanged(template.currentVersion, open.refetch);

  async function migrate(item: LawOpenTemplateExpedition) {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    try {
      await lawSend('POST', `/workspaces/${encodeURIComponent(spaceId)}/expeditions/${encodeURIComponent(item.id)}/migrate-template`, { templateId: template.id });
      setReviewing(null);
      setNotice(`A expedição do processo ${item.processCnj} passou para a versão ${template.currentVersion}. A migração ficou registrada na auditoria.`);
      void open.refetch();
    } catch (error) {
      setProblem(messageFor(error));
    } finally {
      setBusy(false);
    }
  }

  if (failed) return <p className="tasks-alert" role="alert">Não foi possível carregar as expedições abertas deste modelo.</p>;
  if (!items) return null;
  const selected = items.find((item) => item.id === reviewing) ?? null;
  const changes = selected && current ? previewMigration(selected, current.tasks) : [];
  return (
    <section className="templates-open" aria-label="Expedições abertas em versão anterior">
      <h3>Expedições abertas em versão anterior</h3>
      <p className="templates-note">Nada muda sozinho: a chefia migra expedição por expedição. Tarefas concluídas e a produção registrada nunca mudam.</p>
      {notice && <p className="templates-notice" role="status">{notice}</p>}
      {problem && <p className="tasks-alert" role="alert">{problem}</p>}
      {items.length === 0
        ? <p className="templates-note">Nenhuma expedição aberta usa uma versão anterior deste modelo.</p>
        : (
          <table className="task-table task-table--comfortable" aria-label="Expedições abertas em versão anterior">
            <thead><tr><th scope="col">Processo</th><th scope="col">Em uso</th><th scope="col">Andamento</th><th scope="col"><span className="sr-only">Ação</span></th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="templates-open__cnj">{item.processCnj}</td>
                  <td><span className="templates-open__tag">Versão {item.version}</span></td>
                  <td>{item.tasks.filter((task) => task.done).length} de {item.tasks.length} tarefas concluídas</td>
                  <td><Button action="open" onClick={() => { setReviewing(item.id); setProblem(null); setNotice(null); }} isDisabled={busy}>Revisar e migrar</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {selected && (
        <section className="templates-open__review" aria-label={`Revisar migração de ${selected.processCnj}`}>
          <p><strong className="templates-open__cnj">{selected.processCnj}</strong> · versão {selected.version} para a versão {template.currentVersion}</p>
          <ul className="templates-open__changes">
            {changes.map((change) => {
              const line = describeMigration(change);
              return <li key={`${change.kind}-${change.position}`} className={`templates-open__change templates-open__change--${change.kind}`}>
                <span className="templates-open__label">{line.label}</span><span>{line.text}</span></li>;
            })}
          </ul>
          {!migrationChangesAnything(changes) && <p className="templates-note">Esta expedição já está como a versão atual: a migração só atualiza a versão registrada.</p>}
          <div className="templates-buttons">
            <Button action="cancel" onClick={() => setReviewing(null)} isDisabled={busy}>Cancelar</Button>
            <Button action="confirm" onClick={() => void migrate(selected)} isDisabled={busy}>Migrar para a versão {template.currentVersion}</Button>
          </div>
        </section>
      )}
    </section>
  );
}
