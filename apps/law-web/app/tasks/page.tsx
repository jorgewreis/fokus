import { ConfidentialityBadge, EmptyState, PageHeading, PageShell, WorkStatusBadge } from '@fokus/ui';
import Link from 'next/link';
import { demoTasks } from '../demo-data';

export default function TasksPage() {
  const tasks = demoTasks.filter((task) => task.status !== 'Concluída');
  return (
    <PageShell>
      <PageHeading eyebrow="ESPAÇO DE TRABALHO" title="Tarefas" description="Acompanhe tarefas autorizadas da unidade e suas confirmações." />
      <p className="demo-banner" role="note"><span aria-hidden="true">ⓘ</span> Lista ilustrativa, sem conexão com dados do sistema legado.</p>
      {tasks.length === 0 ? <EmptyState title="Nenhuma tarefa pendente"><p>Quando houver novas tarefas, elas aparecerão aqui.</p></EmptyState> : (
        <section className="panel fs-card" aria-labelledby="tasks-list-title">
          <header className="panel__header"><div><p className="eyebrow">2 TAREFAS</p><h2 id="tasks-list-title">Tarefas abertas</h2></div></header>
          <div className="table-scroll"><table className="law-table">
            <thead><tr><th scope="col">Tarefa</th><th scope="col">Expedição</th><th scope="col">Responsável</th><th scope="col">Status</th><th scope="col">Sigilo</th></tr></thead>
            <tbody>{tasks.map((task) => <tr key={task.id}>
              <td><Link className="table-link" href="/expeditions"><strong>{task.title}</strong><small>{task.id}</small></Link></td>
              <td>{task.expedition}</td><td>{task.assignee}</td><td><WorkStatusBadge status={task.status} /></td><td><ConfidentialityBadge level={task.confidentiality} /></td>
            </tr>)}</tbody>
          </table></div>
        </section>
      )}
    </PageShell>
  );
}
