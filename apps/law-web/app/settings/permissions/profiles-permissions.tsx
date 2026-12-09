'use client';

import { tipProps } from '../../hint-layer';
import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { PageHeading, PageShell } from '@fokus/ui';
import { FloatingMenu } from '../../floating-menu';
import { Count, percent, stagger } from '../../analytics/charts';
import {
  lawGet,
  lawSend,
  roleNames,
  type LawAuthorizationView,
  type LawProfileAuditView,
  type LawRoleProfileView,
  type LawUnitMemberView,
} from '../../../lib/law-api';
import './permissions-panel.css';
import { StreamIcon } from '../../stream-icon';
import { SubstitutesCard } from './substitutes-card';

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

/** Tons de uma mesma matiz (roxo do guia), com o verde oliva como último tom de apoio. */
const profileShades = ['#3B1F5C', '#6B4A8A', '#9B84B5', '#C5B8D6', '#B7BE7E'];
const situationColors = { active: '#5F6D1A', suspended: '#B0463A' };

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function identifier(subject: string): string {
  return subject.length > 16 ? `${subject.slice(0, 8)}…${subject.slice(-4)}` : subject;
}

const sortedKey = (list: string[]) => [...new Set(list)].sort().join('|');

export function ProfilesPermissionsPrototype() {
  const [profiles, setProfiles] = useState<LawRoleProfileView[] | null>(null);
  const [members, setMembers] = useState<LawUnitMemberView[]>([]);
  const [audit, setAudit] = useState<LawProfileAuditView[]>([]);
  const [activeProfileCode, setActiveProfileCode] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [baseRole, setBaseRole] = useState<LawAuthorizationView['role']>('server');
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [authorization, setAuthorization] = useState<LawAuthorizationView | null>(null);
  const [linkingMember, setLinkingMember] = useState<LawUnitMemberView | null>(null);
  const [inspectedSubject, setInspectedSubject] = useState<string | null>(null);
  const [cpf, setCpf] = useState('');
  const [editingMember, setEditingMember] = useState<LawUnitMemberView | null>(null);
  const [editingCodes, setEditingCodes] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    const [currentAuthorization, nextProfiles, nextMembers, nextAudit] = await Promise.all([
      lawGet<LawAuthorizationView>('/auth/authorization'),
      lawGet<LawRoleProfileView[]>('/authorization/profiles'),
      lawGet<LawUnitMemberView[]>('/authorization/members'),
      lawGet<LawProfileAuditView[]>('/authorization/audit'),
    ]);
    setAuthorization(currentAuthorization);
    setCanManage(currentAuthorization.role === 'administrator' && currentAuthorization.permissions.includes('profiles.manage'));
    setProfiles(nextProfiles);
    setMembers(nextMembers);
    setAudit(nextAudit);
    setActiveProfileCode((current) => nextProfiles.some((profile) => profile.profileCode === current)
      ? current : nextProfiles[0]?.profileCode ?? '');
    setFailed(false);
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(refresh).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [refresh]);

  // Atualização a cada 30 s, sem interromper formulários, diálogos nem gravações em curso.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!creating && !linkingMember && !saving) void refresh().catch(() => undefined);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [refresh, creating, linkingMember, saving]);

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

  const suspendedCount = members.filter((member) => member.status === 'suspended').length;
  const activeCount = members.length - suspendedCount;
  const activeShare = percent(activeCount, members.length);
  const withoutCpfCount = members.filter((member) => !member.cpfLinked).length;
  const baseRolesInUse = new Set((profiles ?? []).map((profile) => profile.baseRole)).size;
  const profileBars = (profiles ?? []).map((profile) => ({
    profile,
    count: members.filter((member) => member.profileCode === profile.profileCode).length,
  }));
  const largestProfile = Math.max(1, ...profileBars.map((bar) => bar.count));

  function draftOf(profile: LawRoleProfileView): string[] {
    return drafts[profile.profileCode] ?? profile.permissions;
  }

  function isDirtyProfile(profile: LawRoleProfileView): boolean {
    return sortedKey(draftOf(profile)) !== sortedKey(profile.permissions);
  }

  const isDirty = activeProfile !== null && isDirtyProfile(activeProfile);

  function permissionLocked(profile: LawRoleProfileView, permission: string): boolean {
    if (permission === 'process.inclusions.manage' && !['judge', 'lead'].includes(profile.baseRole)) return true;
    if (['profiles.manage', 'unit.policies.manage'].includes(permission) && profile.baseRole !== 'administrator') return true;
    if (permission === 'profiles.manage' && profile.baseRole === 'administrator') return true;
    return false;
  }

  function togglePermission(profile: LawRoleProfileView, permission: string) {
    if (!canManage || permissionLocked(profile, permission)) return;
    const current = draftOf(profile);
    const next = current.includes(permission)
      ? current.filter((id) => id !== permission)
      : [...current, permission];
    setDrafts((existing) => ({ ...existing, [profile.profileCode]: next }));
    setActiveProfileCode(profile.profileCode);
  }

  async function savePermissions() {
    if (!activeProfile || !canManage) return;
    setSaving(true);
    try {
      await lawSend('PUT', `/authorization/profiles/${encodeURIComponent(activeProfile.profileCode)}`, { permissions: draftOf(activeProfile) });
      setDrafts((existing) => {
        const next = { ...existing };
        delete next[activeProfile.profileCode];
        return next;
      });
      await refresh();
      setNotice(`Permissões de ${activeProfile.displayName} atualizadas e auditadas.`);
    } catch {
      setNotice('Não foi possível salvar as permissões. Nenhuma alteração foi confirmada.');
    } finally {
      setSaving(false);
    }
  }

  function openProfileEditor(member: LawUnitMemberView) {
    setEditingMember(member);
    setEditingCodes((member.profiles ?? [{ profileCode: member.profileCode }]).map((profile) => profile.profileCode));
  }

  async function saveMemberProfiles(member: LawUnitMemberView, profileCodes: string[]) {
    try {
      await lawSend('PUT', `/authorization/members/${encodeURIComponent(member.subject)}/profiles`, { profileCodes });
      setEditingMember(null);
      await refresh();
      setNotice(`Perfis de ${member.displayName ?? identifier(member.subject)} atualizados e auditados.`);
    } catch {
      setNotice('Não foi possível alterar os perfis dessa conta. Mantenha ao menos um perfil.');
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
    return <PageShell className="permissions-page perm-page"><PageHeading title="Pessoas e permissões" description="Acesso por unidade, com trilha de auditoria." />
      <p className="permissions-live-notice" role="alert">Não foi possível carregar os perfis desta unidade. Confira sua permissão de acesso e tente novamente.</p>
      <button className="permissions-secondary-button" type="button" onClick={() => { setFailed(false); void refresh().catch(() => setFailed(true)); }}>Tentar novamente</button>
    </PageShell>;
  }

  return (
    <PageShell className="permissions-page perm-page">
      <PageHeading title="Pessoas e permissões" description="Acesso por unidade, com trilha de auditoria."
        actions={canManage && <button className="permissions-primary-button" type="button" onClick={() => setCreating(true)}><StreamIcon name="Add-Square--Streamline-Ultimate.png" /> <span>Novo perfil</span></button>} />

      <section className="perm-kpis" aria-label="Resumo da unidade">
        <article className="perm-card perm-kpi" style={stagger(0)}>
          <span>Pessoas na unidade</span>
          <strong><Count value={members.length} /></strong>
          <small>contas cadastradas</small>
        </article>
        <article className="perm-card perm-kpi" style={stagger(1)}>
          <span>Perfis</span>
          <strong><Count value={profiles?.length ?? 0} /></strong>
          <small>{baseRolesInUse} perfis-base em uso</small>
        </article>
        <article className="perm-card perm-kpi perm-kpi--danger" style={stagger(2)}>
          <span>Contas suspensas</span>
          <strong><Count value={suspendedCount} /></strong>
          <small>sem acesso</small>
        </article>
        <article className="perm-card perm-kpi" style={stagger(3)}>
          <span>Sem CPF vinculado</span>
          <strong><Count value={withoutCpfCount} /></strong>
          <small>a vincular</small>
        </article>
      </section>

      <p className="perm-insight" role="note" style={stagger(4)}>
        <strong>Insight:</strong> {suspendedCount} de {members.length} contas estão suspensas e {withoutCpfCount} pessoas ainda não têm CPF vinculado; sem o vínculo, o login pelo Fokus Cloud não as reconhece.
      </p>

      <section className="perm-charts" aria-label="Indicadores da unidade">
        <article className="perm-card" style={stagger(5)} aria-labelledby="perm-profiles-chart-title">
          <header className="perm-card__head">
            <div><h2 id="perm-profiles-chart-title">Pessoas por perfil</h2><p>Quantidade de contas em cada perfil</p></div>
          </header>
          <ul className="perm-bars">
            {profileBars.map((bar, index) => (
              <li key={bar.profile.profileCode} {...tipProps(`${bar.profile.displayName}: ${bar.count}`)}>
                <span className="perm-bars__label">{bar.profile.displayName}</span>
                <span className="perm-bars__track" aria-hidden="true">
                  <span className="perm-bars__fill" style={{ width: `${(bar.count / largestProfile) * 100}%`, background: profileShades[index % profileShades.length] }} />
                </span>
                <b>{bar.count}</b>
              </li>
            ))}
          </ul>
        </article>

        <article className="perm-card" style={stagger(6)} aria-labelledby="perm-situation-chart-title">
          <header className="perm-card__head">
            <div><h2 id="perm-situation-chart-title">Situação das contas</h2><p>Sobre {members.length} pessoas da unidade</p></div>
          </header>
          <div className="perm-donut">
            <svg viewBox="0 0 42 42" width="132" height="132" role="img" aria-label={`${activeShare}% das contas ativas`}>
              <circle cx="21" cy="21" r="15.9155" pathLength="100" className="perm-donut__track" />
              <circle cx="21" cy="21" r="15.9155" pathLength="100" fill="none" stroke={situationColors.active}
                strokeDasharray={`${activeShare} ${100 - activeShare}`} transform="rotate(-90 21 21)" className="perm-donut__segment" />
              <circle cx="21" cy="21" r="15.9155" pathLength="100" fill="none" stroke={situationColors.suspended}
                strokeDasharray={`${100 - activeShare} ${activeShare}`} strokeDashoffset={-activeShare} transform="rotate(-90 21 21)" className="perm-donut__segment" />
            </svg>
            <strong className="perm-donut__value">{activeShare}%</strong>
            <ul className="perm-legend">
              <li><i style={{ background: situationColors.active }} aria-hidden="true" />Ativas<b>{activeCount}</b></li>
              <li><i style={{ background: situationColors.suspended }} aria-hidden="true" />Suspensas<b>{suspendedCount}</b></li>
            </ul>
          </div>
        </article>
      </section>

      <section className="perm-card perm-matrix" style={stagger(7)} aria-labelledby="matrix-title">
        <header className="perm-card__head">
          <div><h2 id="matrix-title">Matriz de permissões</h2><p>Perfis nas colunas, permissões nas linhas; clique em um ponto para alterar.</p></div>
          {canManage && <span className={`permissions-draft-label${isDirty ? ' is-dirty' : ''}`}>{isDirty ? 'Alterações não salvas' : 'Salvo'}</span>}
        </header>
        <div className="perm-matrix__scroll">
          <table className="perm-matrix__table">
            <thead>
              <tr>
                <th scope="col"><span className="visually-hidden">Permissão</span></th>
                {(profiles ?? []).map((profile) => (
                  <th scope="col" key={profile.profileCode}>
                    <button type="button" role="tab" id={`tab-${profile.profileCode}`} className={`perm-matrix__profile${profile.profileCode === activeProfileCode ? ' is-active' : ''}`}
                      aria-selected={profile.profileCode === activeProfileCode} onClick={() => setActiveProfileCode(profile.profileCode)}>
                      {profile.displayName}{isDirtyProfile(profile) && <i className="perm-matrix__pending" role="img" aria-label="alterações não salvas" />}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {permissionGroups.map((group) => (
                <Fragment key={group.title}>
                  <tr className="perm-matrix__group"><th scope="colgroup" colSpan={(profiles?.length ?? 0) + 1}>{group.title}</th></tr>
                  {group.items.map((permission) => (
                    <tr key={permission.id}>
                      <th scope="row">{permission.label}</th>
                      {(profiles ?? []).map((profile) => {
                        const on = draftOf(profile).includes(permission.id);
                        const locked = !canManage || permissionLocked(profile, permission.id);
                        return (
                          <td key={profile.profileCode}>
                            <button type="button" className={`perm-dot${on ? ' is-on' : ''}`} aria-pressed={on} disabled={locked}
                              aria-label={`${permission.label} para ${profile.displayName}`}
                              {...tipProps(locked ? 'Permissão restrita pelo perfil-base' : undefined)}
                              onClick={() => togglePermission(profile, permission.id)} />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {canManage && <div className="perm-card__footer">
          <p className="task-muted">Permissões de {activeProfile?.displayName ?? 'nenhum perfil'} são salvas uma de cada vez.</p>
          <button type="button" className="permissions-primary-button" disabled={!isDirty || saving} onClick={() => void savePermissions()}>{saving ? 'Salvando…' : 'Salvar permissões'}</button>
        </div>}
      </section>

      {authorization && <SubstitutesCard members={members} authorization={authorization} />}

      <section className="perm-people-grid" aria-labelledby="people-list-title">
        <div className="perm-card">
          <div className="permissions-toolbar">
            <h2 id="people-list-title">Pessoas da unidade <span>{members.length}</span></h2>
            <label className="permissions-search"><StreamIcon name="Search-1--Streamline-Ultimate.png" />
              <input aria-label="Buscar pessoas" type="search" placeholder="Buscar pessoas" value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
          </div>
          <div className="permissions-table-scroll"><table className="permissions-table">
            <thead><tr><th scope="col">Pessoa</th><th scope="col">Identificador</th><th scope="col">Perfis</th><th scope="col">Situação</th><th scope="col">Última alteração</th>{canManage && <th scope="col"><span className="visually-hidden">Ações</span></th>}</tr></thead>
            <tbody>
              {visibleMembers.map((member) => <tr key={member.subject} className={member.subject === inspectedSubject ? 'is-inspected' : undefined}>
                <td><button type="button" className="perm4-person" aria-pressed={member.subject === inspectedSubject}
                  onClick={() => setInspectedSubject(member.subject === inspectedSubject ? null : member.subject)}>
                  <span className="person-avatar" aria-hidden="true">{(member.displayName ?? '?').split(' ').slice(0, 2).map((part) => part[0]).join('')}</span><strong>{member.displayName ?? 'Sem nome cadastrado'}</strong>
                </button></td>
                <td className="muted-cell">{member.userIdentifier}</td>
                <td className="perm-chips">{(member.profiles ?? [{ profileCode: member.profileCode, profileName: member.profileName, role: member.role }])
                  .map((profile) => <span key={profile.profileCode} className={`perm-chip role-label role-label--${profile.role}`}>{profile.profileName}</span>)}</td>
                <td><span className={`status-label${member.status === 'suspended' ? ' is-inactive' : ''}`}><span aria-hidden="true" />{member.status === 'active' ? 'Ativo' : 'Inativo'}</span></td>
                <td className="muted-cell">{dateLabel(member.updatedAt)}</td>
                {canManage && <td className="perm-row-actions">
                  <FloatingMenu label={`Mais ações para ${member.displayName ?? identifier(member.subject)}`} triggerClassName="perm-menu-trigger"
                    triggerContent={<StreamIcon name="Navigation-Menu-Horizontal--Streamline-Ultimate.png" />} menuClassName="perm-menu" menuWidth={168}>
                    {({ close }) => <button type="button" role="menuitem" onClick={() => { close(); openProfileEditor(member); }}><StreamIcon name="Pencil-1--Streamline-Ultimate.png" /> Editar perfil</button>}
                  </FloatingMenu>
                </td>}
              </tr>)}
              {visibleMembers.length === 0 && <tr><td className="permissions-empty" colSpan={5}>Nenhuma pessoa corresponde a essa busca.</td></tr>}
            </tbody>
          </table></div>
        </div>

        {inspected && <aside className="perm-card perm4-panel" aria-label={`Dados de ${inspected.displayName ?? 'pessoa'}`}>
          <div className="perm4-panel__heading">
            <div><h3>{inspected.displayName ?? 'Sem nome cadastrado'}</h3><p className="task-muted">{inspected.userIdentifier}</p></div>
            <button type="button" className="perm4-panel__close" aria-label="Fechar painel" onClick={() => setInspectedSubject(null)}><StreamIcon name="Remove-Square--Streamline-Ultimate.png" /></button>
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
      </section>

      <div className="permissions-security-note" role="note"><span className="permissions-lock" aria-hidden="true"><StreamIcon name="Lock-1--Streamline-Ultimate.png" /></span><p><strong>Magistrada e chefia veem todos os graus de sigilo.</strong> Os demais precisam de inclusão individual nos graus 2–5; o administrador, só com inclusão temporária de suporte. Uma permissão de perfil nunca libera esse acesso.</p></div>

      <section className="perm-card perm-events" style={stagger(8)} aria-labelledby="permissions-audit-title">
        <header className="perm-card__head">
          <div><h2 id="permissions-audit-title">Últimas alterações</h2><p>Eventos reais da unidade, sem CPF ou credenciais.</p></div>
        </header>
        {audit.length === 0
          ? <p className="task-muted">Nenhuma alteração registrada.</p>
          : <ol className="perm-events__list">{audit.map((entry, index) => <li key={`${entry.occurredAt}-${entry.action}-${index}`}>
              <time dateTime={entry.occurredAt}>{dateLabel(entry.occurredAt)}</time>
              <strong>{entry.action.replaceAll('.', ' ')}</strong>
              <span>{entry.resourceId} · por {identifier(entry.actorSubject)}</span>
            </li>)}</ol>}
      </section>

      {notice && <p className="permissions-live-notice" role="status">{notice}<button type="button" aria-label="Fechar aviso" onClick={() => setNotice('')}><StreamIcon name="Remove-Square--Streamline-Ultimate.png" /></button></p>}

      {creating && <div className="permissions-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCreating(false); }}>
        <section className="permissions-dialog" role="dialog" aria-modal="true" aria-labelledby="add-profile-title">
          <div className="permissions-dialog-heading"><div><h2 id="add-profile-title">Criar perfil</h2><p>O novo perfil herda as permissões iniciais do perfil-base.</p></div>
            <button type="button" aria-label="Fechar" onClick={() => setCreating(false)}><StreamIcon name="Remove-Square--Streamline-Ultimate.png" /></button></div>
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

      {editingMember && <div className="permissions-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditingMember(null); }}>
        <section className="permissions-dialog perm-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-profile-title">
          <div className="permissions-dialog-heading"><div><h2 id="edit-profile-title">Editar perfil</h2><p>{editingMember.displayName ?? 'Servidor'} · as permissões são a união dos perfis marcados.</p></div>
            <button type="button" aria-label="Fechar" onClick={() => setEditingMember(null)}><StreamIcon name="Remove-Square--Streamline-Ultimate.png" /></button></div>
          <fieldset className="perm-profile-options">
            <legend>Perfis</legend>
            {(profiles ?? []).map((profile) => <label key={profile.profileCode} className="perm-profile-option">
              <input type="checkbox" checked={editingCodes.includes(profile.profileCode)}
                onChange={(event) => setEditingCodes((current) => event.target.checked
                  ? [...current, profile.profileCode] : current.filter((code) => code !== profile.profileCode))} />
              <span>{profile.displayName}</span>
            </label>)}
          </fieldset>
          <div className="perm-dialog-actions">
            <button type="button" className="perm-secondary-button" onClick={() => setEditingMember(null)}>Cancelar</button>
            <button type="button" className="perm-primary-button" disabled={editingCodes.length === 0}
              onClick={() => void saveMemberProfiles(editingMember, editingCodes)}>Salvar perfis</button>
          </div>
        </section>
      </div>}
      {linkingMember && <div className="permissions-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setLinkingMember(null); }}>
        <section className="permissions-dialog" role="dialog" aria-modal="true" aria-labelledby="link-cpf-title">
          <div className="permissions-dialog-heading"><div><h2 id="link-cpf-title">Vincular CPF</h2><p>{linkingMember.displayName ?? 'Servidor'} · o CPF será usado como identificador desta pessoa.</p></div>
            <button type="button" aria-label="Fechar" onClick={() => setLinkingMember(null)}><StreamIcon name="Remove-Square--Streamline-Ultimate.png" /></button></div>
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
