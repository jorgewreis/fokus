'use client';

import Button from '@atlaskit/button/default/button';
import { ConfidentialityBadge, PageHeading, PageShell } from '@fokus/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

export default function NewExpeditionPage() {
  const [taskCount, setTaskCount] = useState(1);
  const [confidentiality, setConfidentiality] = useState(1);
  const [submitted, setSubmitted] = useState(false);

  function submitPrototype(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
  }

  return (
    <PageShell>
      <PageHeading eyebrow="EXPEDIÇÕES" title="Nova expedição" description="Organize um registro e as tarefas que serão acompanhadas pela unidade." />
      <p className="demo-banner" role="note"><span aria-hidden="true">ⓘ</span> Protótipo com dados fictícios. O formulário não envia nem salva dados.</p>
      <form className="form-panel fs-card" onSubmit={submitPrototype} aria-describedby="form-demo-note">
        <div className="form-section-heading"><span className="form-step" aria-hidden="true">1</span><div><h2>Dados da expedição</h2><p>Informações gerais e classificação de acesso.</p></div></div>
        <div className="form-grid">
          <div className="form-field form-field--wide"><label htmlFor="expedition-title">Título <span aria-hidden="true">*</span></label><input autoFocus id="expedition-title" name="title" required maxLength={160} placeholder="Ex.: Requisição de informações" /></div>
          <div className="form-field"><label htmlFor="synthetic-reference">Referência fictícia</label><input id="synthetic-reference" name="reference" placeholder="Processo sintético 04" /></div>
          <div className="form-field"><label htmlFor="confidentiality">Grau de sigilo</label><select id="confidentiality" value={confidentiality} onChange={(event) => setConfidentiality(Number(event.target.value))}>{['0 · Público', '1 · Reservado', '2 · Restrito', '3 · Sigiloso', '4 · Sigilo elevado', '5 · Sigilo máximo'].map((option, level) => <option value={level} key={level}>{option}</option>)}</select><div className="field-preview"><ConfidentialityBadge level={confidentiality as 0 | 1 | 2 | 3 | 4 | 5} /></div></div>
        </div>
        <div className="form-section-heading form-section-heading--tasks"><span className="form-step" aria-hidden="true">2</span><div><h2>Tarefas iniciais</h2><p>As tarefas podem aguardar confirmação da chefia.</p></div></div>
        <div className="task-composer-list">
          {Array.from({ length: taskCount }, (_, index) => (
            <fieldset className="task-composer" key={index}>
              <legend>Tarefa {index + 1}</legend>
              <div className="form-grid">
                <div className="form-field form-field--wide"><label htmlFor={`task-${index}-title`}>Descrição</label><input id={`task-${index}-title`} name={`tasks[${index}].title`} placeholder="Ex.: Revisar minuta de ofício" /></div>
                <div className="form-field"><label htmlFor={`task-${index}-owner`}>Sugestão de responsável</label><input id={`task-${index}-owner`} name={`tasks[${index}].assignee`} placeholder="Equipe de secretaria" /></div>
                <div className="form-field"><label htmlFor={`task-${index}-status`}>Situação inicial</label><select id={`task-${index}-status`} name={`tasks[${index}].status`} defaultValue="pending-confirmation"><option value="pending-confirmation">Aguardando confirmação</option><option value="in-progress">Em andamento</option></select></div>
              </div>
            </fieldset>
          ))}
        </div>
        <button className="fs-btn fs-btn-outline-primary add-task-button" type="button" onClick={() => setTaskCount((count) => Math.min(count + 1, 8))} disabled={taskCount >= 8}>+ Adicionar tarefa</button>
        <div id="form-demo-note" className="form-note">Na versão operacional, responsáveis e grau de sigilo serão validados no servidor conforme o perfil da sessão e as regras da unidade.</div>
        <div className="form-actions"><Link href="/expeditions" className="fs-btn fs-btn-outline-primary">Cancelar</Link><Button appearance="primary" type="submit">Revisar expedição</Button></div>
        {submitted && <p className="form-feedback" role="status">Protótipo validado. Nenhum dado foi enviado ou armazenado.</p>}
      </form>
    </PageShell>
  );
}
