'use client';

import { ConfidentialityBadge, PageHeading, PageShell, WorkStatusBadge } from '@fokus/ui';
import { useState } from 'react';
import { demoExpeditions } from '../demo-data';
import { NewExpeditionButton } from '../new-expedition-button';

type Expedition = (typeof demoExpeditions)[number];

export default function ExpeditionsPage() {
  const [selected, setSelected] = useState<Expedition>(demoExpeditions[0]);
  return (
    <PageShell>
      <PageHeading eyebrow="ESPAÇO DE TRABALHO" title="Expedições" description="Lista, prazos e tarefas vinculadas à unidade." actions={<NewExpeditionButton />} />
      <p className="demo-banner" role="note"><span aria-hidden="true">ⓘ</span> Registros demonstrativos. Use somente dados fictícios neste ambiente.</p>
      <div className="expedition-workspace">
        <section className="panel fs-card" aria-labelledby="expedition-list-title">
          <header className="panel__header"><div><p className="eyebrow">12 REGISTROS</p><h2 id="expedition-list-title">Lista de expedições</h2></div></header>
          <div className="expedition-list" role="list" aria-label="Expedições da unidade">
            {demoExpeditions.map((expedition) => (
              <button
                className={`expedition-row${selected.code === expedition.code ? ' is-selected' : ''}`}
                type="button"
                key={expedition.code}
                aria-pressed={selected.code === expedition.code}
                onClick={() => setSelected(expedition)}
              >
                <span className="expedition-row__main"><strong>{expedition.title}</strong><small>{expedition.code} · {expedition.tasks} tarefas</small></span>
                <span className="expedition-row__meta"><WorkStatusBadge status={expedition.status} /><ConfidentialityBadge level={expedition.confidentiality} /></span>
              </button>
            ))}
          </div>
        </section>
        <aside id="expedition-details" className="detail-panel fs-card" aria-labelledby="expedition-detail-title" aria-live="polite">
          <header className="detail-panel__header"><p className="eyebrow">DETALHES DA EXPEDIÇÃO</p><span className="detail-panel__code">{selected.code}</span></header>
          <h2 id="expedition-detail-title">{selected.title}</h2>
          <div className="detail-panel__badges"><WorkStatusBadge status={selected.status} /><ConfidentialityBadge level={selected.confidentiality} /></div>
          <dl className="detail-list">
            <div><dt>Responsável</dt><dd>{selected.assignee}</dd></div>
            <div><dt>Prazo</dt><dd>{selected.due}</dd></div>
            <div><dt>Tarefas</dt><dd>{selected.tasks} vinculadas</dd></div>
          </dl>
          <section className="pending-task" aria-labelledby="pending-task-title">
            <p className="eyebrow">TAREFA PRINCIPAL</p>
            <h3 id="pending-task-title">{selected.task}</h3>
            {selected.status === 'Aguardando confirmação'
              ? <p className="pending-task__notice">Aguardando confirmação da chefia.</p>
              : <p className="pending-task__notice">Tarefa em acompanhamento pela unidade.</p>}
          </section>
          <p className="prototype-note">Ações e dados são demonstrativos; nenhuma alteração é persistida.</p>
        </aside>
      </div>
    </PageShell>
  );
}
