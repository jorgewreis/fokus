'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { PageHeading, PageShell } from '@fokus/ui';
import {
  lawGet,
  lawSend,
  roleNames,
  type LawAuthorizationView,
  type LawProfileAuditView,
  type LawRoleProfileView,
  type LawUnitMemberView,
} from '../../../lib/law-api';

const permissionGroups = [
  { title: 'Expedições, processos e tarefas', items: [
    { id: 'work.read', label: 'Consultar tarefas e expedições' },
    { id: 'work.create', label: 'Criar tarefas e expedições' },
    { id: 'work.update', label: 'Atualizar tarefas e etapas' },
    { id: 'work.assign', label: 'Atribuir responsáveis' },
    { id: 'work.confirm_assignment', label: 'Confirmar atribuições' },
    { id: 'work.catalog.manage', label: 'Gerenciar tipos e fluxos' },
    { id: 'process.read', label: 'Consultar processos' },
    { id: 'process.create', label: 'Criar processos' },
  ] },
  { title: 'Acesso e governança', items: [
    { id: 'process.inclusions.manage', label: 'Conceder acesso a itens sigilosos' },
    { id: 'profiles.read', label: 'Consultar perfis da unidade' },
    { id: 'profiles.manage', label: 'Gerenciar perfis e permissões' },
    { id: 'unit.policies.manage', label: 'Gerenciar políticas da unidade' },
    { id: 'substitutes.manage', label: 'Gerenciar substituições' },
    { id: 'audit.read', label: 'Consultar a auditoria' },
  ] },
];

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function identifier(subject: string): string {
  return subject.length > 16 ? `${subject.slice(0, 8)}…${subject.slice(-4)}` : subject;
}

export function ProfilesPermissionsPrototype() {
  const [profiles, setProfiles] = useState<LawRoleProfileView[] | null>(null);
  const [members, setMembers] = useState<LawUnitMemberView[]>([]);
  const [audit, setAudit] = useState<LawProfileAuditView[]>([]);
  const [activeProfileCode, setActiveProfileCode] = useState('');
  const [draftPermissions, setDraftPermissions] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [baseRole, setBaseRole] = useState<LawAuthorizationView['role']>('server');
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [linkingMember, setLinkingMember] = useState<LawUnitMemberView | null>(null);
  const [inspectedSubject, setInspectedSubject] = useState<string | null>(null);
  const [cpf, setCpf] = useState('');

  const refresh = useCallback(async () => {
    const [currentAuthorization, nextProfiles, nextMembers, nextAudit] = await Promise.all([
      lawGet<LawAuthorizationView>('/auth/authorization'),
      lawGet<LawRoleProfileView[]>('/authorization/profiles'),
      lawGet<LawUnitMemberView[]>('/authorization/members'),
      lawGet<LawProfileAuditView[]>('/authorization/audit'),
    ]);
    setCanManage(currentAuthorization.role === 'administrator' && currentAuthorization.permissions.includes('profiles.manage'));
    setProfiles(nextProfiles);
    setMembers(nextMembers);
    setAudit(nextAudit);
    setActiveProfileCode((current) => nextProfiles.some((profile) => profile.profileCode === current)
      ? current : nextProfiles[0]?.profileCode ?? '');
    setDraftPermissions((current) => {
      const selected = nextProfiles.find((profile) => profile.profileCode === activeProfileCode);
      return selected ? [...selected.permissions] : current;
    });
    setFailed(false);
  }, [activeProfileCode]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(refresh).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    if (!creating) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setCreating(false);
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [creating]);

  const activeProfile = profiles?.find((profile) => profile.profileCode === activeProfileCode) ?? null;
  const normalizedSearch = search.trim().toLocaleLowerCase('pt-BR');
  const visibleMembers = useMemo(() => members.filter((member) => !normalizedSearch
    || `${member.displayName ?? ''} ${member.userIdentifier} ${member.profileName}`.toLocaleLowerCase('pt-BR').includes(normalizedSearch)),
  [members, normalizedSearch]);
  const inspected = members.find((member) => member.subject === inspectedSubject) ?? null;
  const inspectedAudit = inspected ? audit.filter((entry) => entry.resourceId === inspected.subject) : [];
  const isDirty = activeProfile !== null
    && [...new Set(draftPermissions)].sort().join('|') !== [...activeProfile.permissions].sort().join('|');

  function selectProfile(profile: LawRoleProfileView) {
    setActiveProfileCode(profile.profileCode);
    setDraftPermissions([...profile.permissions]);
  }

  function permissionLocked(permission: string): boolean {
    if (!activeProfile) return true;
    if (permission === 'process.inclusions.manage' && !['judge', 'lead'].includes(activeProfile.baseRole)) return true;
    if (['profiles.manage', 'unit.policies.manage'].includes(permission) && activeProfile.baseRole !== 'administrator') return true;
    if (permission === 'profiles.manage' && activeProfile.baseRole === 'administrator') return true;
    return false;
  }

  async function savePermissions() {
    if (!activeProfile || !canManage) return;
    setSaving(true);
    try {
      await lawSend('PUT', `/authorization/profiles/${encodeURIComponent(activeProfile.profileCode)}`, { permissions: draftPermissions });
      await refresh();
      setNotice(`Permissões de ${activeProfile.displayName} atualizadas e auditadas.`);
    } catch {
      setNotice('Não foi possível salvar as permissões. Nenhuma alteração foi confirmada.');
    } finally {
      setSaving(false);
    }
  }

  async function changeMemberProfile(member: LawUnitMemberView, nextProfileCode: string) {
    try {
      await lawSend('PATCH', `/authorization/members/${encodeURIComponent(member.subject)}/profile`, { profileCode: nextProfileCode });
      await refresh();
      setNotice(`Perfil de ${member.displayName ?? identifier(member.subject)} atualizado e auditado.`);
    } catch {
      setNotice('Não foi possível alterar o perfil dessa conta.');
    }
  }

  async function changeMemberStatus(member: LawUnitMemberView) {
    const nextStatus = member.status === 'active' ? 'suspended' : 'active';
    try {
      await lawSend('PATCH', `/authorization/members/${encodeURIComponent(member.subject)}/status`, { status: nextStatus });
      await refresh();
      setNotice(`Conta ${nextStatus === 'active' ? 'ativada' : 'suspensa'} e alteração auditada.`);
    } catch {
      setNotice('Não foi possível alterar a situação dessa conta.');
    }
  }

  async function linkCpf(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!linkingMember || !canManage) return;
    setSaving(true);
    try {
      await lawSend('PUT', `/authorization/members/${encodeURIComponent(linkingMember.subject)}/identity`, { cpf });
      setNotice(`CPF de ${linkingMember.displayName ?? 'servidor'} vinculado e auditado.`);
      setLinkingMember(null);
      setCpf('');
      await refresh();
    } catch { setFailed(true); }
    finally { setSaving(false); }
  }

  async function createProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const base = profiles?.find((profile) => profile.profileCode === baseRole);
    if (!base) return;
    setSaving(true);
    try {
      const response = await lawSend('POST', '/authorization/profiles', {
        displayName: profileName.trim(), baseRole, permissions: base.permissions,
      });
      const result = await response.json() as { profileCode: string };
      await refresh();
      setActiveProfileCode(result.profileCode);
      setDraftPermissions([...base.permissions]);
      setProfileName('');
      setCreating(false);
      setNotice('Novo perfil criado com as permissões auditadas do perfil-base.');
    } catch {
      setNotice('Não foi possível criar o perfil.');
    } finally {
      setSaving(false);
    }
  }

  if (failed) {
    return <PageShell className="permissions-page"><PageHeading title="Perfis e permissões" description="Acesso por unidade, com trilha de auditoria." />
      <p className="permissions-live-notice" role="alert">Não foi possível carregar os perfis desta unidade. Confira sua permissão de acesso e tente novamente.</p>
      <button className="permissions-secondary-button" type="button" onClick={() => { setFailed(false); void refresh().catch(() => setFailed(true)); }}>Tentar novamente</button>
    </PageShell>;
  }

  return (
    <PageShell className="permissions-page">
      <PageHeading title="Perfis e permissões" description="Acesso por unidade, com trilha de auditoria."
        actions={canManage && <button className="permissions-primary-button" type="button" onClick={() => setCreating(true)}>＋ <span>Novo perfil</span></button>} />

      <p className="demo-banner permissions-demo-banner" role="note">
        <span aria-hidden="true">ⓘ</span> Contas da unidade. Permissões, vínculos e suspensões são aplicados no servidor e registrados na auditoria.
      </p>

      <div className="perm4-grid">
        <aside className="perm4-card perm4-profiles" aria-labelledby="profiles-list-title">
          <h2 id="profiles-list-title">Perfis da unidade</h2>
          <div className="perm4-profile-list" role="tablist" aria-label="Selecionar perfil" aria-orientation="vertical">
            {(profiles ?? []).map((profile) => <button key={profile.profileCode} type="button" role="tab" id={`tab-${profile.profileCode}`} aria-selected={activeProfileCode === profile.profileCode}
              aria-controls="profile-permission-panel" className={activeProfileCode === profile.profileCode ? 'is-selected' : ''} onClick={() => selectProfile(profile)}>
              {profile.displayName}
            </button>)}
          </div>
        </aside>

        <section className="perm4-card perm4-matrix" aria-labelledby="profile-permissions-title">
          <div className="perm4-matrix__heading">
            <div><h2 id="profile-permissions-title">Permissões do perfil</h2><p>Permissões efetivas por perfil-base, aplicadas pela API.</p></div>
            {canManage && <span className={`permissions-draft-label${isDirty ? ' is-dirty' : ''}`}>{isDirty ? 'Alterações não salvas' : 'Salvo'}</span>}
          </div>
          <div className="permission-list perm4-permissions" id="profile-permission-panel" role="tabpanel" aria-labelledby={`tab-${activeProfileCode}`}>
            {permissionGroups.map((group) => <fieldset className="permission-group" key={group.title}>
              <legend>{group.title}</legend>
              {group.items.map((permission) => {
                const locked = !canManage || permissionLocked(permission.id);
                const checked = draftPermissions.includes(permission.id);
                return <label className={`permission-row${locked ? ' is-locked' : ''}`} key={permission.id}>
                  <input type="checkbox" checked={checked} disabled={locked} onChange={(event) => setDraftPermissions((current) => event.target.checked
                    ? [...new Set([...current, permission.id])]
                    : current.filter((id) => id !== permission.id))} />
                  <span className="permission-row__copy"><strong>{permission.label}</strong>
                    {permission.id === 'process.inclusions.manage' && <small>Somente magistrada e chefia; não concede leitura sem inclusão individual.</small>}
                    {permission.id === 'profiles.manage' && <small>Somente administrador.</small>}
                  </span>
                </label>;
              })}
            </fieldset>)}
          </div>
          {canManage && <div className="perm4-matrix__footer"><button type="button" className="permissions-primary-button" disabled={!isDirty || saving} onClick={() => void savePermissions()}>{saving ? 'Salvando…' : 'Salvar permissões'}</button></div>}
        </section>
      </div>

      <section className="permissions-section" aria-labelledby="people-list-title">
        <div className="permissions-toolbar">
          <h2 id="people-list-title">Pessoas da unidade <span>{members.length}</span></h2>
          <label className="permissions-search"><span aria-hidden="true">⌕</span>
            <input aria-label="Buscar pessoas" type="search" placeholder="Buscar pessoas" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
        </div>
        <div className={`perm4-people${inspected ? ' has-panel' : ''}`}>
        <div className="permissions-table-scroll"><table className="permissions-table">
          <thead><tr><th scope="col">Pessoa</th><th scope="col">Identificador</th><th scope="col">Perfil</th><th scope="col">Situação</th><th scope="col">Última alteração</th></tr></thead>
          <tbody>
            {visibleMembers.map((member) => <tr key={member.subject} className={member.subject === inspectedSubject ? 'is-inspected' : undefined}>
              <td><button type="button" className="perm4-person" aria-pressed={member.subject === inspectedSubject}
                onClick={() => setInspectedSubject(member.subject === inspectedSubject ? null : member.subject)}>
                <span className="person-avatar" aria-hidden="true">{(member.displayName ?? '?').split(' ').slice(0, 2).map((part) => part[0]).join('')}</span><strong>{member.displayName ?? 'Sem nome cadastrado'}</strong>
              </button></td>
              <td className="muted-cell">{member.userIdentifier}</td>
              <td>{canManage
                ? <select className="permissions-member-profile" aria-label={`Perfil de ${member.displayName ?? identifier(member.subject)}`}
                  value={member.profileCode} onChange={(event) => void changeMemberProfile(member, event.target.value)}>
                  {(profiles ?? []).map((profile) => <option key={profile.profileCode} value={profile.profileCode}>{profile.displayName}</option>)}
                </select>
                : <span className={`role-label role-label--${member.role}`}>{member.profileName}</span>}</td>
              <td><span className={`status-label${member.status === 'suspended' ? ' is-inactive' : ''}`}><span aria-hidden="true" />{member.status === 'active' ? 'Ativo' : 'Inativo'}</span></td>
              <td className="muted-cell">{dateLabel(member.updatedAt)}</td>
            </tr>)}
            {visibleMembers.length === 0 && <tr><td className="permissions-empty" colSpan={5}>Nenhuma pessoa corresponde a essa busca.</td></tr>}
          </tbody>
        </table></div>
        {inspected && <aside className="perm4-card perm4-panel" aria-label={`Dados de ${inspected.displayName ?? 'pessoa'}`}>
          <div className="perm4-panel__heading">
            <div><h3>{inspected.displayName ?? 'Sem nome cadastrado'}</h3><p className="task-muted">{inspected.userIdentifier}</p></div>
            <button type="button" className="perm4-panel__close" aria-label="Fechar painel" onClick={() => setInspectedSubject(null)}>×</button>
          </div>
          <dl className="perm4-panel__facts">
            <div><dt>Perfil</dt><dd>{inspected.profileName}</dd></div>
            <div><dt>Situação</dt><dd>{inspected.status === 'active' ? 'Ativo' : 'Inativo'}</dd></div>
            <div><dt>Última alteração</dt><dd>{dateLabel(inspected.updatedAt)}</dd></div>
          </dl>
          {canManage && <div className="perm4-panel__actions">
            <button type="button" className="permissions-secondary-button" onClick={() => { setLinkingMember(inspected); setCpf(''); }}>Vincular CPF</button>
            <button type="button" className="permissions-secondary-button" onClick={() => void changeMemberStatus(inspected)}>{inspected.status === 'active' ? 'Suspender' : 'Ativar'}</button>
          </div>}
          <h3 className="perm4-panel__subtitle">Alterações desta pessoa</h3>
          {inspectedAudit.length === 0
            ? <p className="task-muted">Nenhuma alteração registrada.</p>
            : <ul className="perm4-panel__audit">{inspectedAudit.map((entry, index) => <li key={`${entry.occurredAt}-${index}`}>
                <strong>{entry.action.replaceAll('.', ' ')}</strong> <span className="task-muted">{dateLabel(entry.occurredAt)} · por {identifier(entry.actorSubject)}</span>
              </li>)}</ul>}
        </aside>}
        </div>
      </section>

      <div className="permissions-security-note" role="note"><span className="permissions-lock" aria-hidden="true">▣</span><p><strong>Magistrada e chefia veem todos os graus de sigilo.</strong> Os demais precisam de inclusão individual nos graus 2–5; o administrador, só com inclusão temporária de suporte. Uma permissão de perfil nunca libera esse acesso.</p></div>

      <section className="permissions-section permissions-audit-section" aria-labelledby="permissions-audit-title">
        <div className="permissions-section-heading"><div><h2 id="permissions-audit-title">Últimas alterações</h2><p>Eventos reais da unidade, sem CPF ou credenciais.</p></div></div>
        <div className="permissions-table-scroll"><table className="permissions-table permissions-audit-table">
          <thead><tr><th scope="col">Data e hora</th><th scope="col">Alteração</th><th scope="col">Detalhes</th></tr></thead>
          <tbody>{audit.map((entry, index) => <tr key={`${entry.occurredAt}-${entry.action}-${index}`}>
            <td className="muted-cell">{dateLabel(entry.occurredAt)}</td><td><strong>{entry.action.replaceAll('.', ' ')}</strong></td>
            <td>{entry.resourceId} · por {identifier(entry.actorSubject)}</td>
          </tr>)}
          {audit.length === 0 && <tr><td className="permissions-empty" colSpan={3}>Nenhuma alteração registrada.</td></tr>}
          </tbody>
        </table></div>
      </section>

      {notice && <p className="permissions-live-notice" role="status">{notice}<button type="button" aria-label="Fechar aviso" onClick={() => setNotice('')}>×</button></p>}

      {creating && <div className="permissions-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCreating(false); }}>
        <section className="permissions-dialog" role="dialog" aria-modal="true" aria-labelledby="add-profile-title">
          <div className="permissions-dialog-heading"><div><h2 id="add-profile-title">Criar perfil</h2><p>O novo perfil herda as permissões iniciais do perfil-base.</p></div>
            <button type="button" aria-label="Fechar" onClick={() => setCreating(false)}>×</button></div>
          <form onSubmit={(event) => void createProfile(event)}>
            <label className="permissions-field">Nome do perfil<input autoFocus maxLength={80} required value={profileName} onChange={(event) => setProfileName(event.target.value)} /></label>
            <label className="permissions-field">Perfil-base<select value={baseRole} onChange={(event) => setBaseRole(event.target.value as LawAuthorizationView['role'])}>
              {(['judge', 'lead', 'server', 'administrator'] as const).map((role) => <option key={role} value={role}>{roleNames[role]}</option>)}
            </select></label>
            <p className="permissions-form-note">O perfil-base continua controlando as regras de sigilo. Alterações ficam na trilha da unidade.</p>
            <div className="permissions-form-actions"><button type="button" className="permissions-secondary-button" onClick={() => setCreating(false)}>Cancelar</button><button type="submit" className="permissions-primary-button" disabled={saving}>{saving ? 'Criando…' : 'Criar perfil'}</button></div>
          </form>
        </section>
      </div>}

      {linkingMember && <div className="permissions-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setLinkingMember(null); }}>
        <section className="permissions-dialog" role="dialog" aria-modal="true" aria-labelledby="link-cpf-title">
          <div className="permissions-dialog-heading"><div><h2 id="link-cpf-title">Vincular CPF</h2><p>{linkingMember.displayName ?? 'Servidor'} · o CPF será usado como identificador desta pessoa.</p></div>
            <button type="button" aria-label="Fechar" onClick={() => setLinkingMember(null)}>×</button></div>
          <form onSubmit={(event) => void linkCpf(event)}>
            <label className="permissions-field">CPF<input autoFocus required inputMode="numeric" autoComplete="off" maxLength={14} placeholder="000.000.000-00" value={cpf} onChange={(event) => setCpf(event.target.value)} /></label>
            <p className="permissions-form-note">O sistema valida os dígitos, guarda somente um identificador criptográfico e registra a alteração na auditoria.</p>
            <div className="permissions-form-actions"><button type="button" className="permissions-secondary-button" onClick={() => setLinkingMember(null)}>Cancelar</button><button type="submit" className="permissions-primary-button" disabled={saving}>{saving ? 'Vinculando…' : 'Vincular CPF'}</button></div>
          </form>
        </section>
      </div>}
    </PageShell>
  );
}
