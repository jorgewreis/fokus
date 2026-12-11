'use client';

import { tipProps } from '../../hint-layer';
import { Fragment, useEffect, useState, type FormEvent } from 'react';
import { PageHeading, PageShell } from '@fokus/ui';
import { Count, stagger } from '../../analytics/charts';
import { lawSend, roleNames, type LawAuthorizationView, type LawRoleProfileView } from '../../../lib/law-api';
import './permissions-panel.css';
import { StreamIcon } from '../../stream-icon';
import { dateLabel, identifier, profileShades, useUnitAccess } from './unit-access';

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
    { id: 'process.catalog.manage', label: 'Gerenciar setores dos processos' },
    { id: 'person.delete', label: 'Excluir contatos sem vínculo com processo' },
  ] },
  { title: 'Acesso e governança', items: [
    { id: 'process.inclusions.manage', label: 'Conceder acesso a itens sigilosos' },
    { id: 'profiles.read', label: 'Consultar perfis da unidade' },
    { id: 'profiles.manage', label: 'Gerenciar perfis e permissões' },
    { id: 'unit.policies.manage', label: 'Gerenciar políticas da unidade' },
    { id: 'subscription.read', label: 'Consultar a assinatura da unidade' },
    { id: 'members.invite', label: 'Convidar e cadastrar pessoas' },
    { id: 'substitutes.manage', label: 'Gerenciar substituições' },
    { id: 'audit.read', label: 'Consultar a auditoria' },
  ] },
  { title: 'Agenda da unidade', items: [
    { id: 'agenda.manage', label: 'Gerenciar feriados e dias sem expediente' },
    { id: 'absences.manage', label: 'Gerenciar afastamentos de servidores' },
  ] },
];

const sortedKey = (list: string[]) => [...new Set(list)].sort().join('|');

function permissionLocked(profile: LawRoleProfileView, permission: string): boolean {
  if (['process.inclusions.manage', 'absences.manage'].includes(permission) && !['judge', 'lead'].includes(profile.baseRole)) return true;
  if (permission === 'members.invite' && !['administrator', 'lead'].includes(profile.baseRole)) return true;
  if (['profiles.manage', 'unit.policies.manage', 'subscription.read'].includes(permission) && profile.baseRole !== 'administrator') return true;
  if (permission === 'profiles.manage' && profile.baseRole === 'administrator') return true;
  return false;
}

/**
 * Perfis (REI-714): os perfis da unidade, quantas pessoas usam cada um e a matriz do que cada perfil
 * pode fazer. A atribuição de perfis a cada pessoa fica na tela Usuários.
 */
export function ProfilesWorkspace() {
  const [activeProfileCode, setActiveProfileCode] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const [creating, setCreating] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [baseRole, setBaseRole] = useState<LawAuthorizationView['role']>('server');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const { profiles, members, audit, failed, canManage, refresh, retry } = useUnitAccess(creating || saving);

  useEffect(() => {
    if (!creating) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setCreating(false);
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [creating]);

  const currentCode = profiles?.some((profile) => profile.profileCode === activeProfileCode)
    ? activeProfileCode : profiles?.[0]?.profileCode ?? '';
  const activeProfile = profiles?.find((profile) => profile.profileCode === currentCode) ?? null;
  const baseRolesInUse = new Set((profiles ?? []).map((profile) => profile.baseRole)).size;
  const customCount = (profiles ?? []).filter((profile) => profile.custom).length;
  const profileBars = (profiles ?? []).map((profile) => ({
    profile,
    count: members.filter((member) => (member.profiles ?? [{ profileCode: member.profileCode }])
      .some((assigned) => assigned.profileCode === profile.profileCode)).length,
  }));
  const largestProfile = Math.max(1, ...profileBars.map((bar) => bar.count));
  const unusedCount = profileBars.filter((bar) => bar.count === 0).length;

  function draftOf(profile: LawRoleProfileView): string[] {
    return drafts[profile.profileCode] ?? profile.permissions;
  }

  function isDirtyProfile(profile: LawRoleProfileView): boolean {
    return sortedKey(draftOf(profile)) !== sortedKey(profile.permissions);
  }

  const isDirty = activeProfile !== null && isDirtyProfile(activeProfile);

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

  const heading = <PageHeading title="Perfis" description="O que cada perfil pode fazer na unidade, com trilha de auditoria."
    actions={canManage && <button className="fs-btn fs-btn-primary" type="button" onClick={() => setCreating(true)}><StreamIcon name="Add-Square--Streamline-Ultimate.png" /> <span>Novo perfil</span></button>} />;

  if (failed) {
    return <PageShell className="permissions-page perm-page">{heading}
      <p className="permissions-live-notice" role="alert">Não foi possível carregar os perfis desta unidade. Confira sua permissão de acesso e tente novamente.</p>
      <button className="fs-btn" type="button" onClick={retry}>Tentar novamente</button>
    </PageShell>;
  }

  return (
    <PageShell className="permissions-page perm-page">
      {heading}

      <section className="perm-kpis" aria-label="Resumo dos perfis">
        <article className="perm-card perm-kpi" style={stagger(0)}>
          <span>Perfis</span>
          <strong><Count value={profiles?.length ?? 0} /></strong>
          <small>{baseRolesInUse} perfis-base em uso</small>
        </article>
        <article className="perm-card perm-kpi" style={stagger(1)}>
          <span>Perfis criados na unidade</span>
          <strong><Count value={customCount} /></strong>
          <small>além dos perfis padrão</small>
        </article>
        <article className="perm-card perm-kpi" style={stagger(2)}>
          <span>Perfis sem pessoas</span>
          <strong><Count value={unusedCount} /></strong>
          <small>sem nenhuma conta</small>
        </article>
        <article className="perm-card perm-kpi" style={stagger(3)}>
          <span>Pessoas na unidade</span>
          <strong><Count value={members.length} /></strong>
          <small>com ao menos um perfil</small>
        </article>
      </section>

      <section className="perm-charts perm-charts--single" aria-label="Indicadores dos perfis">
        <article className="perm-card" style={stagger(4)} aria-labelledby="perm-profiles-chart-title">
          <header className="perm-card__head">
            <div><h2 id="perm-profiles-chart-title">Pessoas por perfil</h2><p>Quantidade de contas em cada perfil; uma pessoa com dois perfis conta nos dois</p></div>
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
      </section>

      <section className="perm-card perm-matrix" style={stagger(5)} aria-labelledby="matrix-title">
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
                    <button type="button" id={`tab-${profile.profileCode}`} className={`perm-matrix__profile${profile.profileCode === currentCode ? ' is-active' : ''}`}
                      aria-pressed={profile.profileCode === currentCode} onClick={() => setActiveProfileCode(profile.profileCode)}>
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
                              {...tipProps(locked && canManage ? 'Permissão restrita pelo perfil-base' : undefined)}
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
          <button type="button" className="fs-btn fs-btn-primary" disabled={!isDirty || saving} onClick={() => void savePermissions()}>{saving ? 'Salvando…' : 'Salvar permissões'}</button>
        </div>}
      </section>

      <section className="perm-card perm-events" style={stagger(6)} aria-labelledby="permissions-audit-title">
        <header className="perm-card__head">
          <div><h2 id="permissions-audit-title">Últimas alterações</h2><p>Eventos reais da unidade, sem CPF ou credenciais. O histórico completo fica em Auditoria.</p></div>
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
            <div className="permissions-form-actions"><button type="button" className="fs-btn" onClick={() => setCreating(false)}>Cancelar</button><button type="submit" className="fs-btn fs-btn-primary" disabled={saving}>{saving ? 'Criando…' : 'Criar perfil'}</button></div>
          </form>
        </section>
      </div>}
    </PageShell>
  );
}
