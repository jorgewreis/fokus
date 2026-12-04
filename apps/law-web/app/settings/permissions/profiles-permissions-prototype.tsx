'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { PageHeading, PageShell } from '@fokus/ui';

type Role = 'judge' | 'lead' | 'server' | 'administrator';
type UserStatus = 'Ativo' | 'Inativo';
type DemoUser = { id: string; name: string; identifier: string; role: Role; status: UserStatus; changedAt: string };

const roleNames: Record<Role, string> = {
  judge: 'Magistrada', lead: 'Chefia', server: 'Servidor', administrator: 'Administrador',
};

const roles: Role[] = ['judge', 'lead', 'server', 'administrator'];

const permissionGroups = [
  { title: 'Expedições e tarefas', items: [
    { id: 'work.read', label: 'Consultar tarefas e expedições' },
    { id: 'work.create', label: 'Criar tarefas e expedições' },
    { id: 'work.manage', label: 'Gerenciar atribuições e etapas' },
  ] },
  { title: 'Acesso e governança', items: [
    { id: 'secrecy.include', label: 'Conceder ou retirar inclusão individual' },
    { id: 'profiles.read', label: 'Consultar perfis da unidade' },
    { id: 'profiles.manage', label: 'Gerenciar perfis e permissões' },
  ] },
];

const roleDefaults: Record<Role, string[]> = {
  judge: ['work.read', 'work.create', 'work.manage', 'secrecy.include', 'profiles.read'],
  lead: ['work.read', 'work.create', 'work.manage', 'secrecy.include', 'profiles.read'],
  server: ['work.read', 'work.create'],
  administrator: ['profiles.read', 'profiles.manage'],
};

const initialUsers: DemoUser[] = [
  { id: 'demo-001', name: 'Marina Costa', identifier: 'Conta demonstrativa · 001', role: 'judge', status: 'Ativo', changedAt: '04/12/2026 10:24' },
  { id: 'demo-002', name: 'Joana Duarte', identifier: 'Conta demonstrativa · 002', role: 'lead', status: 'Ativo', changedAt: '04/12/2026 10:18' },
  { id: 'demo-003', name: 'Lucas Almeida', identifier: 'Conta demonstrativa · 003', role: 'server', status: 'Ativo', changedAt: '03/12/2026 16:03' },
  { id: 'demo-004', name: 'Suporte temporário', identifier: 'Conta demonstrativa · 004', role: 'administrator', status: 'Inativo', changedAt: '02/12/2026 09:47' },
];

const initialAudit = [
  { id: 'audit-1', date: '04/12/2026 10:24', action: 'Perfil alterado', detail: 'Joana Duarte: perfil Servidor → Chefia.' },
  { id: 'audit-2', date: '03/12/2026 16:03', action: 'Inclusão revogada', detail: 'Lucas Almeida: inclusão demonstrativa em item sigiloso (grau 2–5).' },
];

export function ProfilesPermissionsPrototype() {
  const [users, setUsers] = useState(initialUsers);
  const [activeRole, setActiveRole] = useState<Role>('judge');
  const [search, setSearch] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [personName, setPersonName] = useState('');
  const [personRole, setPersonRole] = useState<Role>('server');
  const [permissions, setPermissions] = useState<Record<Role, string[]>>(roleDefaults);
  const [notice, setNotice] = useState('');
  const [audit, setAudit] = useState(initialAudit);

  useEffect(() => {
    if (!inviteOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setInviteOpen(false);
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [inviteOpen]);

  const visibleUsers = useMemo(() => {
    const normalized = search.trim().toLocaleLowerCase('pt-BR');
    return users.filter((user) => !normalized || `${user.name} ${roleNames[user.role]} ${user.identifier}`.toLocaleLowerCase('pt-BR').includes(normalized));
  }, [users, search]);

  function updatePermission(permissionId: string, enabled: boolean) {
    setPermissions((current) => ({
      ...current,
      [activeRole]: enabled
        ? [...new Set([...current[activeRole], permissionId])]
        : current[activeRole].filter((id) => id !== permissionId),
    }));
    setNotice('Prévia local atualizada. Nenhuma permissão real foi alterada.');
  }

  function changeStatus(user: DemoUser) {
    const nextStatus: UserStatus = user.status === 'Ativo' ? 'Inativo' : 'Ativo';
    setUsers((current) => current.map((item) => item.id === user.id ? { ...item, status: nextStatus, changedAt: '04/12/2026 10:30' } : item));
    setAudit((current) => [{ id: `audit-${Date.now()}`, date: '04/12/2026 10:30', action: nextStatus === 'Ativo' ? 'Conta ativada' : 'Conta suspensa', detail: `${user.name}: mudança apenas na demonstração.` }, ...current].slice(0, 3));
    setNotice('Situação atualizada apenas nesta demonstração; nenhum acesso real foi alterado.');
  }

  function addDemoUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = personName.trim();
    if (!name) return;
    const id = `demo-${String(users.length + 1).padStart(3, '0')}`;
    setUsers((current) => [...current, { id, name, identifier: `Conta demonstrativa · ${id.slice(-3)}`, role: personRole, status: 'Ativo', changedAt: '04/12/2026 10:32' }]);
    setAudit((current) => [{ id: `audit-${Date.now()}`, date: '04/12/2026 10:32', action: 'Pessoa adicionada', detail: `${name}: perfil ${roleNames[personRole]}, somente nesta demonstração.` }, ...current].slice(0, 3));
    setPersonName('');
    setInviteOpen(false);
    setNotice('Conta sintética adicionada à prévia local. Nada foi enviado ou salvo no servidor.');
  }

  return (
    <PageShell className="permissions-page">
      <PageHeading
        title="Perfis e permissões"
        description="Acesso por unidade, com trilha de auditoria."
        actions={<button className="permissions-primary-button" type="button" onClick={() => setInviteOpen(true)}>＋ <span>Adicionar pessoa</span></button>}
      />

      <p className="demo-banner permissions-demo-banner" role="note">
        <span aria-hidden="true">ⓘ</span> Contas e alterações demonstrativas. Esta prévia não salva dados nem altera acessos.
      </p>

      <section className="permissions-section" aria-labelledby="people-list-title">
        <div className="permissions-toolbar">
          <h2 id="people-list-title">Pessoas da unidade <span>{users.length}</span></h2>
          <label className="permissions-search">
            <span aria-hidden="true">⌕</span>
            <input aria-label="Buscar pessoas" type="search" placeholder="Buscar pessoas" value={search} onChange={(event) => setSearch(event.target.value)} />
            <kbd>⌘ K</kbd>
          </label>
        </div>
        <div className="permissions-table-scroll">
          <table className="permissions-table">
            <thead><tr><th scope="col">Pessoa</th><th scope="col">Identificador</th><th scope="col">Perfil</th><th scope="col">Situação</th><th scope="col">Última alteração</th><th scope="col"><span className="visually-hidden">Ações</span></th></tr></thead>
            <tbody>
              {visibleUsers.map((user) => (
                <tr key={user.id}>
                  <td><span className="person-cell"><span className="person-avatar" aria-hidden="true">{user.name.split(' ').slice(0, 2).map((part) => part[0]).join('')}</span><strong>{user.name}</strong></span></td>
                  <td className="muted-cell">{user.identifier}</td>
                  <td><span className={`role-label role-label--${user.role}`}>{roleNames[user.role]}</span></td>
                  <td><span className={`status-label${user.status === 'Inativo' ? ' is-inactive' : ''}`}><span aria-hidden="true" />{user.status}</span></td>
                  <td className="muted-cell">{user.changedAt}</td>
                  <td><button className="permissions-row-action" type="button" aria-label={`${user.status === 'Ativo' ? 'Suspender' : 'Ativar'} ${user.name}`} onClick={() => changeStatus(user)}>{user.status === 'Ativo' ? 'Suspender' : 'Ativar'}</button></td>
                </tr>
              ))}
              {visibleUsers.length === 0 && <tr><td className="permissions-empty" colSpan={6}>Nenhuma pessoa corresponde a essa busca.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="permissions-section permissions-profile-section" aria-labelledby="profile-permissions-title">
        <div className="permissions-section-heading">
          <div><h2 id="profile-permissions-title">Permissões do perfil</h2><p>Prévia da matriz de acesso para os perfis desta unidade.</p></div>
          <span className="permissions-draft-label">Não salvo</span>
        </div>
        <div className="permissions-tabs" role="tablist" aria-label="Selecionar perfil">
          {roles.map((role) => <button key={role} type="button" role="tab" id={`tab-${role}`} aria-selected={activeRole === role} aria-controls="profile-permission-panel" className={activeRole === role ? 'is-selected' : ''} onClick={() => setActiveRole(role)}>{roleNames[role]}</button>)}
        </div>
        <div className="permission-list" id="profile-permission-panel" role="tabpanel" aria-labelledby={`tab-${activeRole}`}>
          {permissionGroups.map((group) => (
            <fieldset className="permission-group" key={group.title}>
              <legend>{group.title}</legend>
              {group.items.map((permission) => {
                const forcedOff = activeRole === 'administrator' && permission.id === 'secrecy.include';
                const checked = !forcedOff && permissions[activeRole].includes(permission.id);
                return <label className={`permission-row${forcedOff ? ' is-locked' : ''}`} key={permission.id}>
                  <input type="checkbox" checked={checked} disabled={forcedOff} onChange={(event) => updatePermission(permission.id, event.target.checked)} />
                  <span className="permission-row__copy"><strong>{permission.label}</strong>{permission.id === 'secrecy.include' && <small>Disponível somente para magistrada e chefia.</small>}</span>
                </label>;
              })}
            </fieldset>
          ))}
        </div>
      </section>

      <div className="permissions-security-note" role="note"><span className="permissions-lock" aria-hidden="true">▣</span><p><strong>Sigilo 2–5 exige inclusão individual no item.</strong> Administrador não visualiza conteúdo sigiloso. Acesso temporário de suporte também precisa de inclusão e auditoria.</p></div>

      <section className="permissions-section permissions-audit-section" aria-labelledby="permissions-audit-title">
        <div className="permissions-section-heading"><div><h2 id="permissions-audit-title">Últimas alterações</h2><p>Eventos de demonstração, sem dados pessoais reais.</p></div><button type="button" className="permissions-link-button" onClick={() => setNotice('A trilha completa de auditoria ainda não faz parte desta prévia.')}>Ver trilha <span aria-hidden="true">→</span></button></div>
        <div className="permissions-table-scroll"><table className="permissions-table permissions-audit-table"><thead><tr><th scope="col">Data e hora</th><th scope="col">Alteração</th><th scope="col">Detalhes</th></tr></thead><tbody>
          {audit.map((entry) => <tr key={entry.id}><td className="muted-cell">{entry.date}</td><td><strong>{entry.action}</strong></td><td>{entry.detail}</td></tr>)}
        </tbody></table></div>
      </section>

      {notice && <p className="permissions-live-notice" role="status">{notice}<button type="button" aria-label="Fechar aviso" onClick={() => setNotice('')}>×</button></p>}

      {inviteOpen && <div className="permissions-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setInviteOpen(false); }}>
        <section className="permissions-dialog" role="dialog" aria-modal="true" aria-labelledby="add-person-title">
          <div className="permissions-dialog-heading"><div><h2 id="add-person-title">Adicionar pessoa à prévia</h2><p>Use apenas um nome fictício; nenhuma conta será criada.</p></div><button type="button" aria-label="Fechar" onClick={() => setInviteOpen(false)}>×</button></div>
          <form onSubmit={addDemoUser}>
            <label className="permissions-field">Nome demonstrativo<input autoFocus maxLength={80} required value={personName} onChange={(event) => setPersonName(event.target.value)} placeholder="Ex.: Ana Silva" /></label>
            <label className="permissions-field">Perfil<select value={personRole} onChange={(event) => setPersonRole(event.target.value as Role)}>{roles.map((role) => <option key={role} value={role}>{roleNames[role]}</option>)}</select></label>
            <p className="permissions-form-note">O identificador será sintético. Não informe CPF, e-mail ou nome de pessoa real.</p>
            <div className="permissions-form-actions"><button type="button" className="permissions-secondary-button" onClick={() => setInviteOpen(false)}>Cancelar</button><button type="submit" className="permissions-primary-button">Adicionar à prévia</button></div>
          </form>
        </section>
      </div>}
    </PageShell>
  );
}
