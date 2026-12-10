'use client';

import { LAW_PERSON_KINDS, type LawPeopleSummary, type LawPerson, type LawPersonKind } from '@fokus/contracts';
import { PageShell } from '@fokus/ui';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import Button from '../action-button';
import { shortDate } from '../processes/labels';
import { useLawSession } from '../session-context';
import { personKindLabel, personKindPlural } from './kinds';

/** Mesmo teto da API (LAW_PEOPLE_LIST_LIMIT): acima dele, a lista pede uma busca mais precisa. */
const LIST_LIMIT = 200;

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; people: LawPerson[] };
type Editing = { mode: 'create' } | { mode: 'edit'; person: LawPerson };

/** Contatos e partes (REI-701): lista do cadastro de pessoas da unidade, com busca, filtro por tipo e cadastro. */
export function PeopleWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('person.read'));
  const canManage = Boolean(allowed && authorization?.permissions.includes('person.manage'));
  return (
    <PageShell className="tasks processes people">
      <header className="tasks-heading">
        <h1>Contatos e partes</h1>
        <p>Réus, vítimas, testemunhas, advogados e demais pessoas cadastradas na unidade.</p>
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
  // O painel abre a lista já filtrada (?tipo=victim, por exemplo).
  const [kind, setKind] = useState<LawPersonKind | null>(() => kindParam(params.get('tipo')));
  const [view, setView] = useState<View>({ status: 'loading' });
  const [summary, setSummary] = useState<LawPeopleSummary | null>(null);
  const [reloads, setReloads] = useState(0);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  // "Nova pessoa" no menu lateral abre o cadastro (?nova=pessoa).
  const wantsNew = params.get('nova') === 'pessoa';
  const shown: Editing | null = editing ?? (wantsNew && canManage ? { mode: 'create' } : null);

  useEffect(() => {
    let live = true;
    const search = new URLSearchParams();
    if (query.trim()) search.set('q', query.trim());
    if (kind) search.set('kind', kind);
    const suffix = search.size > 0 ? `?${search.toString()}` : '';
    // A busca roda no servidor, sobre todo o cadastro, e espera a digitação parar.
    const timer = window.setTimeout(() => {
      lawGet<{ people: LawPerson[] }>(`/people${suffix}`)
        .then((result) => { if (live) setView({ status: 'ready', people: result.people }); })
        .catch(() => { if (live) setView({ status: 'failed' }); });
    }, query ? 250 : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [query, kind, reloads]);

  useEffect(() => {
    let live = true;
    lawGet<LawPeopleSummary>('/people/summary')
      .then((result) => { if (live) setSummary(result); })
      .catch(() => { if (live) setSummary(null); });
    return () => { live = false; };
  }, [reloads]);

  function close() {
    setEditing(null);
    if (wantsNew) router.replace(pathname);
  }

  function done(person: LawPerson, created: boolean) {
    setSaved(`${person.fullName} ${created ? 'cadastrado' : 'atualizado'} como ${personKindLabel[person.kind].toLowerCase()}.`);
    close();
    setReloads((current) => current + 1);
  }

  const filtering = Boolean(query.trim() || kind);
  return (
    <>
      {saved && <p className="people-saved" role="status">{saved}</p>}
      <section className="tasks-panel processes-panel" aria-label="Lista de pessoas">
        <div className="processes-toolbar">
          <input type="search" placeholder="Buscar por nome" aria-label="Buscar por nome" value={query}
            onChange={(event) => setQuery(event.target.value)} />
          {canManage && (
            <div className="processes-actions-group">
              <Button appearance="primary" onClick={() => setEditing({ mode: 'create' })}>Cadastrar pessoa</Button>
            </div>
          )}
        </div>
        <div className="processes-chips" role="group" aria-label="Filtrar por tipo">
          <button type="button" className="task-chip" aria-pressed={kind === null} onClick={() => setKind(null)}>
            Todos{summary ? ` ${summary.total}` : ''}
          </button>
          {LAW_PERSON_KINDS.map((item) => (
            <button key={item} type="button" className="task-chip" aria-pressed={kind === item} onClick={() => setKind(kind === item ? null : item)}>
              {personKindPlural[item]}{summary ? ` ${summary.byKind[item]}` : ''}
            </button>
          ))}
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
              ? 'Confira a grafia do nome ou limpe o filtro de tipo.'
              : 'Cadastre réus, vítimas, testemunhas e advogados para usá-los nas expedições e nos processos.'}</p>
          </div>
        )}
        {view.status === 'ready' && view.people.length > 0 && (
          <div className="task-table-scroll">
            <table className="task-table people-table">
              <thead><tr>
                <th>Nome</th>
                <th>Tipo</th>
                <th>Cadastro</th>
                <th>Última alteração</th>
                {canManage && <th aria-label="Ações" />}
              </tr></thead>
              <tbody>
                {view.people.map((person) => (
                  <tr key={person.id}>
                    <td className="people-name">{person.fullName}</td>
                    <td><span className={`people-kind people-kind--${person.kind}`}>{personKindLabel[person.kind]}</span></td>
                    <td className="processes-date">{shortDate(person.createdAt)}</td>
                    <td className="processes-date">{person.updatedAt === person.createdAt ? '—' : shortDate(person.updatedAt)}</td>
                    {canManage && (
                      <td className="people-actions">
                        <Button appearance="subtle" aria-label={`Editar ${person.fullName}`} onClick={() => setEditing({ mode: 'edit', person })}>Editar</Button>
                      </td>
                    )}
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
      {shown && <PersonDialog key={shown.mode === 'edit' ? shown.person.id : 'new'} editing={shown} onCancel={close} onSaved={done} />}
    </>
  );
}

function kindParam(raw: string | null): LawPersonKind | null {
  return LAW_PERSON_KINDS.find((kind) => kind === raw) ?? null;
}

const failures: Record<string, string> = {
  invalid_person: 'Confira o nome e o tipo informados.',
  person_not_found: 'Esta pessoa não está mais no cadastro da unidade. Atualize a lista.',
  permission_denied: 'Seu perfil não permite alterar o cadastro de pessoas.',
};

/** Cadastro e edição de uma pessoa: nome e tipo. O cadastro não guarda CPF (REI-512). */
function PersonDialog({ editing, onCancel, onSaved }: {
  editing: Editing;
  onCancel: () => void;
  onSaved: (person: LawPerson, created: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const original = editing.mode === 'edit' ? editing.person : null;
  const [fullName, setFullName] = useState(original?.fullName ?? '');
  const [kind, setKind] = useState<LawPersonKind | ''>(original?.kind ?? '');
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { const element = dialog.current; if (element && !element.open) element.showModal(); }, []);

  const name = fullName.trim().replace(/\s+/g, ' ');
  const nameError = name.length === 0 ? 'Informe o nome completo.' : null;
  const kindError = kind === '' ? 'Escolha o tipo.' : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (nameError || kindError || kind === '') return;
    setSaving(true);
    setProblem(null);
    try {
      if (original) {
        const changes: { fullName?: string; kind?: LawPersonKind } = {};
        if (name !== original.fullName) changes.fullName = name;
        if (kind !== original.kind) changes.kind = kind;
        if (Object.keys(changes).length === 0) { onCancel(); return; }
        const response = await lawSend('PATCH', `/people/${encodeURIComponent(original.id)}`, changes);
        onSaved(((await response.json()) as { person: LawPerson }).person, false);
      } else {
        const response = await lawSend('POST', '/people', { fullName: name, kind });
        onSaved(((await response.json()) as { person: LawPerson }).person, true);
      }
    } catch (failure) {
      setProblem(failure instanceof LawApiError ? failures[failure.code] ?? 'Não foi possível salvar. Tente de novo.' : 'Não foi possível salvar. Tente de novo.');
      setSaving(false);
    }
  }

  const title = original ? 'Editar pessoa' : 'Cadastrar pessoa';
  return (
    <dialog ref={dialog} className="task-panel people-dialog" aria-label={title} onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <h2>{title}</h2>
        <p className="panel-note">Contatos e partes processuais da unidade. O cadastro não guarda CPF.</p>
        <label>Nome completo
          <input type="text" value={fullName} maxLength={255} autoFocus aria-invalid={tried && nameError !== null}
            aria-describedby={tried && nameError ? 'person-name-error' : undefined}
            onChange={(event) => setFullName(event.target.value)} />
        </label>
        {tried && nameError && <p className="panel-error" id="person-name-error">{nameError}</p>}
        <fieldset className="people-kinds" aria-describedby={tried && kindError ? 'person-kind-error' : undefined}>
          <legend>Tipo</legend>
          {LAW_PERSON_KINDS.map((item) => (
            <label key={item} className="people-kinds__option">
              <input type="radio" name="person-kind" value={item} checked={kind === item} onChange={() => setKind(item)} />
              {personKindLabel[item]}
            </label>
          ))}
        </fieldset>
        {tried && kindError && <p className="panel-error" id="person-kind-error">{kindError}</p>}
        {problem && <p className="panel-error" role="alert">{problem}</p>}
        <div className="panel-actions">
          <Button appearance="subtle" onClick={onCancel} isDisabled={saving}>Cancelar</Button>
          <Button type="submit" appearance="primary" isDisabled={saving}>{original ? 'Salvar alterações' : 'Cadastrar'}</Button>
        </div>
      </form>
    </dialog>
  );
}
