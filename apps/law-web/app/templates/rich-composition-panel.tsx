'use client';

import Button from '@atlaskit/button/default/button';
import { useState, type FormEvent } from 'react';
import {
  addRichModel,
  addRichTask,
  moveRichModelTask,
  removeRichModel,
  removeRichTask,
  tasksOfModel,
  useRichTemplateCatalog,
} from './rich-template-catalog';

type StageDraft = { name: string; does: string };

export function RichCompositionPanel() {
  const catalog = useRichTemplateCatalog();
  return (
    <section className="templates-composition" aria-label="Composição sintética de modelos">
      <header className="templates-composition__intro">
        <h2>Composição sintética</h2>
        <p>
          Demonstração sem API: primeiro defina tarefas com etapas (nome, ordem e o que fazem);
          depois monte o modelo escolhendo e ordenando essas tarefas. O cadastro de expedição
          mostra as etapas quando o modelo sintético estiver ligado ao template usado.
        </p>
      </header>
      <div className="templates-composition__grid">
        <RichTasksPanel />
        <RichModelsPanel />
      </div>
      {catalog.models.length > 0 && (
        <section className="templates-composition__preview" aria-label="Prévia dos modelos compostos">
          <h3>O que entra na expedição</h3>
          {catalog.models.map((model) => (
            <article key={model.id} className="templates-composition__model-card">
              <h4>{model.name}</h4>
              <ol className="templates-composition__task-tree">
                {tasksOfModel(model, catalog.tasks).map((task) => (
                  <li key={task.id}>
                    <strong>{task.title}</strong>
                    <span className="templates-meta">{task.dueInDays} dias</span>
                    <ol>
                      {task.stages.map((stage) => (
                        <li key={stage.id}>
                          <span>{stage.order}. {stage.name}</span>
                          <span className="templates-meta">{stage.does}</span>
                        </li>
                      ))}
                    </ol>
                  </li>
                ))}
              </ol>
            </article>
          ))}
        </section>
      )}
    </section>
  );
}

function RichTasksPanel() {
  const catalog = useRichTemplateCatalog();
  const [title, setTitle] = useState('');
  const [dueInDays, setDueInDays] = useState('2');
  const [stages, setStages] = useState<StageDraft[]>([{ name: '', does: '' }]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const days = Number(dueInDays);
    const result = addRichTask({ title, dueInDays: Number.isFinite(days) ? days : NaN, stages });
    if (!result.ok) { setError(result.error); setNotice(null); return; }
    setTitle('');
    setDueInDays('2');
    setStages([{ name: '', does: '' }]);
    setError(null);
    setNotice('Tarefa incluída na biblioteca sintética.');
  }

  return (
    <section className="templates-composition__panel" aria-labelledby="rich-tasks-title">
      <h3 id="rich-tasks-title">Tarefas completas</h3>
      <ol className="templates-composition__list" aria-label="Biblioteca de tarefas">
        {catalog.tasks.map((task) => (
          <li key={task.id}>
            <div className="templates-composition__row">
              <strong>{task.title}</strong>
              <span className="templates-meta">{task.dueInDays} dias · {task.stages.length} etapas</span>
              <Button appearance="subtle" onClick={() => {
                const result = removeRichTask(task.id);
                if (!result.ok) { setError(result.error); setNotice(null); return; }
                setError(null);
                setNotice('Tarefa excluída.');
              }}>Excluir</Button>
            </div>
            <ol>
              {task.stages.map((stage) => (
                <li key={stage.id}><span>{stage.order}. {stage.name}</span><span className="templates-meta">{stage.does}</span></li>
              ))}
            </ol>
          </li>
        ))}
      </ol>
      <form className="templates-composition__form" onSubmit={submit} aria-label="Nova tarefa completa">
        <label>Título
          <input value={title} maxLength={500} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label>Prazo em dias
          <input value={dueInDays} inputMode="numeric" maxLength={4} onChange={(event) => setDueInDays(event.target.value)} />
        </label>
        <fieldset>
          <legend>Etapas</legend>
          {stages.map((stage, index) => (
            <div className="templates-composition__stage" key={index}>
              <label>Nome
                <input value={stage.name} maxLength={120} aria-label={`Nome da etapa ${index + 1}`}
                  onChange={(event) => setStages((current) => current.map((item, position) => (position === index ? { ...item, name: event.target.value } : item)))} />
              </label>
              <label>O que a etapa faz
                <input value={stage.does} maxLength={240} aria-label={`O que a etapa ${index + 1} faz`}
                  onChange={(event) => setStages((current) => current.map((item, position) => (position === index ? { ...item, does: event.target.value } : item)))} />
              </label>
              <Button appearance="subtle" type="button" onClick={() => setStages((current) => current.filter((_, position) => position !== index))}
                isDisabled={stages.length <= 1}>Remover etapa {index + 1}</Button>
            </div>
          ))}
          <Button type="button" onClick={() => setStages((current) => [...current, { name: '', does: '' }])}>Adicionar etapa</Button>
        </fieldset>
        <Button type="submit" appearance="primary">Incluir tarefa</Button>
      </form>
      {error && <p className="panel-error" role="alert">{error}</p>}
      {notice && <p className="panel-note" role="status">{notice}</p>}
    </section>
  );
}

function RichModelsPanel() {
  const catalog = useRichTemplateCatalog();
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function toggle(taskId: string) {
    setSelected((current) => (current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId]));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = addRichModel({ name, taskIds: selected });
    if (!result.ok) { setError(result.error); setNotice(null); return; }
    setName('');
    setSelected([]);
    setError(null);
    setNotice('Modelo composto incluído.');
  }

  return (
    <section className="templates-composition__panel" aria-labelledby="rich-models-title">
      <h3 id="rich-models-title">Modelos compostos</h3>
      <ol className="templates-composition__list" aria-label="Modelos compostos">
        {catalog.models.map((model) => (
          <li key={model.id}>
            <div className="templates-composition__row">
              <strong>{model.name}</strong>
              <span className="templates-meta">{model.taskIds.length} tarefas</span>
              <Button appearance="subtle" onClick={() => {
                const result = removeRichModel(model.id);
                if (!result.ok) { setError(result.error); setNotice(null); return; }
                setError(null);
                setNotice('Modelo excluído.');
              }}>Excluir</Button>
            </div>
            <ol>
              {tasksOfModel(model, catalog.tasks).map((task) => (
                <li key={task.id}>
                  <div className="templates-composition__row">
                    <span>{task.title}</span>
                    <Button appearance="subtle" onClick={() => moveRichModelTask(model.id, task.id, -1)}>Subir</Button>
                    <Button appearance="subtle" onClick={() => moveRichModelTask(model.id, task.id, 1)}>Descer</Button>
                  </div>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ol>
      <form className="templates-composition__form" onSubmit={submit} aria-label="Novo modelo composto">
        <label>Nome do modelo
          <input value={name} maxLength={160} onChange={(event) => setName(event.target.value)} />
        </label>
        <fieldset>
          <legend>Tarefas do modelo</legend>
          {catalog.tasks.map((task) => (
            <label key={task.id} className="templates-composition__check">
              <input type="checkbox" checked={selected.includes(task.id)} onChange={() => toggle(task.id)} />
              {task.title} ({task.stages.length} etapas)
            </label>
          ))}
        </fieldset>
        <Button type="submit" appearance="primary">Incluir modelo</Button>
      </form>
      {error && <p className="panel-error" role="alert">{error}</p>}
      {notice && <p className="panel-note" role="status">{notice}</p>}
    </section>
  );
}
