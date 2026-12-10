'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { FloatingMenu } from '../../floating-menu';
import { stagger } from '../../analytics/charts';
import { StreamIcon } from '../../stream-icon';
import { lawGet, lawSend, type LawAuthorizationView, type LawSessionView, type LawSubstituteView, type LawUnitMemberView } from '../../../lib/law-api';

const DAY = 86_400_000;
const WINDOW_DAYS = 60;
const stateLabels: Record<LawSubstituteView['state'], string> = {
  active: 'Em vigor', scheduled: 'Agendada', ended: 'Encerrada', revoked: 'Encerrada antes do prazo',
};

const rolesOf = (member: LawUnitMemberView) => (member.profiles ?? [{ role: member.role }]).map((profile) => profile.role);
const day = (value: string | number) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(new Date(value));
const shortDay = (value: number) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(value));
const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/**
 * Substituições de chefia em linha do tempo (REI-674, proposta C aprovada em 09/12/2026).
 * Só aparece para quem tem `substitutes.manage`: o administrador da unidade gerencia todas; a chefia, só a própria.
 */
export function SubstitutesCard({ members, authorization }: { members: LawUnitMemberView[]; authorization: LawAuthorizationView }) {
  const allowed = authorization.permissions.includes('substitutes.manage');
  const isAdministrator = authorization.role === 'administrator';
  const [items, setItems] = useState<LawSubstituteView[] | null>(null);
  const [self, setSelf] = useState('');
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [lead, setLead] = useState('');
  const [substitute, setSubstitute] = useState('');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [windowStart] = useState(() => new Date().setHours(0, 0, 0, 0));

  const refresh = useCallback(async () => {
    const [list, session] = await Promise.all([
      lawGet<LawSubstituteView[]>('/authorization/substitutes'),
      lawGet<LawSessionView>('/auth/session'),
    ]);
    setItems(list);
    setSelf(session.subject);
    setFailed(false);
  }, []);

  useEffect(() => {
    if (!allowed) return undefined;
    let active = true;
    void Promise.resolve().then(refresh).catch(() => { if (active) setFailed(true); });
    const timer = window.setInterval(() => { if (!creating) void refresh().catch(() => undefined); }, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [allowed, refresh, creating]);

  const leads = useMemo(() => members.filter((member) => member.status === 'active'
    && rolesOf(member).includes('lead') && (isAdministrator || member.subject === self)), [members, isAdministrator, self]);
  const servers = useMemo(() => members.filter((member) => member.status === 'active'
    && rolesOf(member).includes('server') && member.subject !== lead), [members, lead]);

  const windowEnd = windowStart + WINDOW_DAYS * DAY;
  const visible = (items ?? []).filter((item) => new Date(item.validFrom).getTime() < windowEnd
    && (item.validUntil === null || new Date(item.validUntil).getTime() > windowStart));
  const active = (items ?? []).filter((item) => item.state === 'active');
  const nextEnd = active.map((item) => item.validUntil).filter((value): value is string => value !== null)
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0];

  useEffect(() => {
    if (!creating) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setCreating(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [creating]);

  if (!allowed) return null;

  function openDialog() {
    setLead(leads[0]?.subject ?? '');
    setSubstitute('');
    setFrom(localInput(new Date()));
    setUntil('');
    setCreating(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await lawSend('POST', '/authorization/substitutes', {
        leadSubject: lead, substituteSubject: substitute,
        validFrom: new Date(from).toISOString(), validUntil: until ? new Date(until).toISOString() : null,
      });
      setCreating(false);
      await refresh();
      setNotice('Substituição registrada e auditada.');
    } catch (error) {
      const code = (error as { code?: string }).code;
      setNotice(code === 'unit_policy_denied'
        ? 'A política da unidade não permite substituições de chefia.'
        : 'Não foi possível registrar a substituição. Confira se o substituto é servidor ativo e se o fim é depois do início.');
    } finally {
      setSaving(false);
    }
  }

  async function end(item: LawSubstituteView) {
    try {
      await lawSend('DELETE', `/authorization/substitutes/${encodeURIComponent(item.leadSubject)}`);
      await refresh();
      setNotice('Substituição encerrada e auditada.');
    } catch {
      setNotice('Não foi possível encerrar a substituição.');
    }
  }

  const ticks = [0, 15, 30, 45, 60].map((offset) => windowStart + offset * DAY);

  return (
    <>
      <section className="perm-card perm-subs" style={stagger(7)} aria-labelledby="subs-title">
        <header className="perm-card__head">
          <div><h2 id="subs-title">Substituições de chefia</h2><p>Linha do tempo dos próximos {WINDOW_DAYS} dias, a partir de {day(windowStart)}.</p></div>
          <button type="button" className="permissions-primary-button" onClick={openDialog} disabled={leads.length === 0}><span>Nova substituição</span></button>
        </header>
        {failed && <p className="task-muted" role="alert">Não foi possível carregar as substituições.</p>}
        {!failed && items !== null && <>
          <div className="perm-subs__scale" aria-hidden="true"><span /><span className="perm-subs__ticks">{ticks.map((tick) => <span key={tick}>{shortDay(tick)}</span>)}</span><span /></div>
          {visible.length === 0
            ? <p className="task-muted perm-subs__empty">Nenhuma substituição neste período.</p>
            : <ul className="perm-subs__list">{visible.map((item, index) => {
              const start = Math.max(windowStart, new Date(item.validFrom).getTime());
              const stop = Math.min(windowEnd, item.validUntil === null ? windowEnd : new Date(item.validUntil).getTime());
              const left = ((start - windowStart) / (WINDOW_DAYS * DAY)) * 100;
              const width = Math.max(1.5, ((stop - start) / (WINDOW_DAYS * DAY)) * 100);
              const endable = item.state === 'active' || item.state === 'scheduled';
              return <li key={`${item.leadSubject}-${item.validFrom}`} className="perm-subs__row" style={stagger(index)}>
                <div className="perm-subs__who"><strong>{item.leadName ?? item.leadSubject}</strong>
                  <span className="task-muted">→ {item.substituteName ?? item.substituteSubject}</span></div>
                <div className="perm-subs__track" role="img"
                  aria-label={`${stateLabels[item.state]}: de ${day(item.validFrom)} ${item.validUntil ? `até ${day(item.validUntil)}` : 'sem prazo final'}`}>
                  <span className={`perm-subs__bar perm-subs__bar--${item.state}`} style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }}
                    title={`${stateLabels[item.state]} · ${day(item.validFrom)} a ${item.validUntil ? day(item.validUntil) : 'sem prazo'}`} />
                </div>
                <div className="perm-row-actions">{endable && <FloatingMenu label={`Mais ações da substituição de ${item.leadName ?? item.leadSubject}`}
                  triggerClassName="perm-menu-trigger" triggerContent={<StreamIcon name="Navigation-Menu-Horizontal--Streamline-Ultimate.png" />}
                  menuClassName="perm-menu" menuWidth={200}>
                  {({ close }) => <button type="button" role="menuitem" onClick={() => { close(); void end(item); }}><StreamIcon name="Remove-Square--Streamline-Ultimate.png" /> Encerrar substituição</button>}
                </FloatingMenu>}</div>
              </li>;
            })}</ul>}
          <p className="perm-insight perm-subs__insight" role="note">
            <strong>Insight:</strong> {active.length === 0 ? 'nenhuma substituição em vigor agora; a chefia responde sozinha.'
              : `${active.length} ${active.length === 1 ? 'substituição em vigor' : 'substituições em vigor'}${nextEnd ? `; a próxima termina em ${day(nextEnd)}` : ', sem prazo final'}.`}
            {' '}O substituto só atribui e confirma tarefas; não gerencia perfis nem sigilo.
          </p>
        </>}
      </section>
      {notice && <p className="permissions-live-notice" role="status">{notice}<button type="button" aria-label="Fechar aviso" onClick={() => setNotice('')}><StreamIcon name="Remove-Square--Streamline-Ultimate.png" /></button></p>}
      {creating && <div className="permissions-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCreating(false); }}>
        <section className="permissions-dialog" role="dialog" aria-modal="true" aria-labelledby="new-sub-title">
          <div className="permissions-dialog-heading"><div><h2 id="new-sub-title">Nova substituição</h2><p>Uma substituição por chefia; uma nova troca a anterior.</p></div>
            <button type="button" aria-label="Fechar" onClick={() => setCreating(false)}><StreamIcon name="Remove-Square--Streamline-Ultimate.png" /></button></div>
          <form onSubmit={(event) => void submit(event)}>
            <label className="permissions-field">Chefia<select autoFocus required value={lead} onChange={(event) => setLead(event.target.value)}>
              {leads.map((member) => <option key={member.subject} value={member.subject}>{member.displayName ?? member.userIdentifier}</option>)}</select></label>
            <label className="permissions-field">Substituto<select required value={substitute} onChange={(event) => setSubstitute(event.target.value)}>
              <option value="">Escolha uma pessoa</option>
              {servers.map((member) => <option key={member.subject} value={member.subject}>{member.displayName ?? member.userIdentifier}</option>)}</select></label>
            <label className="permissions-field">Início<input type="datetime-local" required value={from} onChange={(event) => setFrom(event.target.value)} /></label>
            <label className="permissions-field">Fim (opcional)<input type="datetime-local" min={from} value={until} onChange={(event) => setUntil(event.target.value)} /></label>
            <div className="permissions-form-actions"><button type="button" className="permissions-secondary-button" onClick={() => setCreating(false)}>Cancelar</button>
              <button type="submit" className="permissions-primary-button" disabled={saving || !substitute}>{saving ? 'Salvando…' : 'Registrar substituição'}</button></div>
          </form>
        </section>
      </div>}
    </>
  );
}
