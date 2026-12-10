'use client';

import type { LawPeopleSummary, LawPerson, LawPersonDetail } from '@fokus/contracts';
import { PageShell } from '@fokus/ui';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';
import Button from '../action-button';
import { shortDate } from '../processes/labels';
import { useLawSession } from '../session-context';
import { PersonDialog, type PersonDialogTarget } from './person-dialog';
import { ageOn, calendarDate } from './person-format';

/** Mesmo teto da API (LAW_PEOPLE_LIST_LIMIT): acima dele, a lista pede uma busca mais precisa. */
const LIST_LIMIT = 200;

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; people: LawPerson[] };

/** Contatos e partes (REI-701): lista do cadastro de pessoas da unidade, com busca, ficha e cadastro. */
export function PeopleWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('person.read'));
  const canManage = Boolean(allowed && authorization?.permissions.includes('person.manage'));
  return (
    <PageShell className="tasks processes people">
      <header className="tasks-heading">
        <h1>Contatos e partes</h1>
        <p>Pessoas cadastradas na unidade. O papel de cada uma (réu, vítima, testemunha…) é definido no vínculo com o processo.</p>
      </header>
      {allowed ? <People canManage={canManage} /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para ver as pessoas</h2>
          <p>Seu perfil não permite consultar o cadastro de pessoas. Fale com a chefia.</p>
        </section>
      )}
    </PageShell>
  );
}

function People({ canManage }: { canManage: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>({ status: 'loading' });
  const [summary, setSummary] = useState<LawPeopleSummary | null>(null);
  const [reloads, setReloads] = useState(0);
  const [target, setTarget] = useState<PersonDialogTarget | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  // "Nova pessoa" no menu lateral abre o cadastro (?nova=pessoa).
  const wantsNew = params.get('nova') === 'pessoa';
  const shown: PersonDialogTarget | null = target ?? (wantsNew && canManage ? { mode: 'create' } : null);

  useEffect(() => {
    let live = true;
    const suffix = query.trim() ? `?${new URLSearchParams({ q: query.trim() }).toString()}` : '';
    // A busca roda no servidor, sobre todo o cadastro, e espera a digitação parar.
    const timer = window.setTimeout(() => {
      lawGet<{ people: LawPerson[] }>(`/people${suffix}`)
        .then((result) => { if (live) setView({ status: 'ready', people: result.people }); })
        .catch(() => { if (live) setView({ status: 'failed' }); });
    }, query ? 250 : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [query, reloads]);

  useEffect(() => {
    let live = true;
    lawGet<LawPeopleSummary>('/people/summary')
      .then((result) => { if (live) setSummary(result); })
      .catch(() => { if (live) setSummary(null); });
    return () => { live = false; };
  }, [reloads]);

  function close() {
    setTarget(null);
    if (wantsNew) router.replace(pathname);
  }

  function done(person: LawPersonDetail, created: boolean) {
    setSaved(`${person.fullName} ${created ? 'cadastrada' : 'atualizada'}.`);
    close();
    setReloads((current) => current + 1);
  }

  const today = new Date().toISOString().slice(0, 10);
  const filtering = Boolean(query.trim());
  return (
    <>
      {saved && <p className="people-saved" role="status">{saved}</p>}
      <section className="tasks-panel processes-panel" aria-label="Lista de pessoas">
        <div className="processes-toolbar">
          <div className="people-toolbar__search">
            <input type="search" placeholder="Buscar por nome" aria-label="Buscar por nome" value={query}
              onChange={(event) => setQuery(event.target.value)} />
            {summary && <span className="panel-note">{summary.total.toLocaleString('pt-BR')} {summary.total === 1 ? 'pessoa' : 'pessoas'} na unidade</span>}
          </div>
          {canManage && (
            <div className="processes-actions-group">
              <Button appearance="primary" onClick={() => setTarget({ mode: 'create' })}>Cadastrar pessoa</Button>
            </div>
          )}
        </div>
        {view.status === 'loading' && <p className="panel-note" role="status" style={{ padding: 16 }}>Carregando as pessoas…</p>}
        {view.status === 'failed' && (
          <div className="route-state" role="alert" style={{ padding: 16 }}>
            <h2>Não foi possível carregar as pessoas</h2>
            <p>Nenhuma informação foi alterada. Tente de novo em instantes.</p>
            <Button onClick={() => { setView({ status: 'loading' }); setReloads((current) => current + 1); }}>Tentar de novo</Button>
          </div>
        )}
        {view.status === 'ready' && view.people.length === 0 && (
          <div className="route-state" style={{ padding: 16 }}>
            <h2>{filtering ? 'Nenhuma pessoa encontrada' : 'Nenhuma pessoa cadastrada'}</h2>
            <p>{filtering
              ? 'Confira a grafia do nome.'
              : 'Cadastre as pessoas com documentos, endereços e contatos para vinculá-las depois aos processos.'}</p>
          </div>
        )}
        {view.status === 'ready' && view.people.length > 0 && (
          <div className="task-table-scroll">
            <table className="task-table people-table">
              <thead><tr>
                <th>Nome</th>
                <th>Nascimento</th>
                <th>Naturalidade</th>
                <th>Cadastro</th>
                <th>Última alteração</th>
              </tr></thead>
              <tbody>
                {view.people.map((person) => (
                  <tr key={person.id}>
                    <td className="people-name">
                      <button type="button" className="processes-row" onClick={() => setTarget({ mode: 'open', personId: person.id })}>{person.fullName}</button>
                    </td>
                    <td className="processes-date">{person.birthDate ? `${calendarDate(person.birthDate)} · ${ageOn(person.birthDate, today)} anos` : '—'}</td>
                    <td>{person.birthplace ?? '—'}</td>
                    <td className="processes-date">{shortDate(person.createdAt)}</td>
                    <td className="processes-date">{person.updatedAt === person.createdAt ? '—' : shortDate(person.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {view.status === 'ready' && view.people.length >= LIST_LIMIT && (
          <p className="panel-note people-limit" role="status">Mostrando as primeiras {LIST_LIMIT} pessoas em ordem alfabética. Busque pelo nome para encontrar as demais.</p>
        )}
      </section>
      {shown && (
        <PersonDialog key={shown.mode === 'open' ? shown.personId : 'new'} target={shown} canManage={canManage} onCancel={close} onSaved={done} />
      )}
    </>
  );
}
