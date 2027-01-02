'use client';

import { LAW_WHATSAPP_DAILY_LIMIT_MAX, LAW_WHATSAPP_LINK_MINUTES, lawShortName, type LawWhatsApp, type LawWhatsAppAudience, type LawWhatsAppMember } from '@fokus/contracts';
import { Button, Field } from '@fokus/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { LawApiError, lawSend } from '../../../lib/law-api';
import { lawQuery, lawQueryKey } from '../../../lib/law-query';
import { CHANNELS_PATH } from './paths';

const PATH = '/me/whatsapp';
const MEMBERS_PATH = '/unit/whatsapp/members';
const FAILURES: Readonly<Record<string, string>> = {
  whatsapp_disabled: 'A chefia desligou o WhatsApp na unidade.',
  whatsapp_not_chosen: 'A unidade escolheu quem recebe pelo WhatsApp, e você não está na lista. Fale com a chefia.',
  whatsapp_member_unknown: 'A equipe mudou desde que a lista foi aberta. Atualize a página e confira a escolha.',
  whatsapp_members_required: 'Escolha ao menos uma pessoa.',
  whatsapp_link_limit: 'O limite de conexões de hoje acabou. Tente de novo amanhã.',
  channel_unavailable: 'O envio pelo WhatsApp está desligado no momento.',
  permission_denied: 'Seu perfil não permite esta mudança.',
};
const failureText = (failure: unknown) => (failure instanceof LawApiError ? FAILURES[failure.code] : undefined) ?? 'Não foi possível concluir. Tente de novo.';
const count = (value: number, one: string, many: string) => `${value.toLocaleString('pt-BR')} ${value === 1 ? one : many}`;

/**
 * Avisos pelo WhatsApp (Jorge, 01/01/2027). A pessoa conecta o número mandando uma mensagem já pronta, do WhatsApp dela: nada a digitar.
 * Enquanto o pedido está aberto, a tela pergunta ao servidor a cada 3 segundos se a mensagem chegou.
 */
export function WhatsAppCards() {
  const client = useQueryClient();
  const query = useQuery({ ...lawQuery<LawWhatsApp>(PATH), staleTime: 0, refetchInterval: (state) => (state.state.data?.pending ? 3_000 : false) });
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saves, setSaves] = useState(0);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const view = query.data;
  const connected = view?.connected ?? null;
  // A conexão muda a grade: o canal deixa de estar sem contato.
  useEffect(() => { void client.invalidateQueries({ queryKey: lawQueryKey(CHANNELS_PATH) }); }, [client, connected, view?.unit.enabled]);
  // Falha de leitura ou API anterior a esta versão: a tela segue com os outros canais.
  if (!view?.available) return null;

  async function send(method: 'POST' | 'DELETE' | 'PUT', path: string, done: string, body?: unknown): Promise<LawWhatsApp | null> {
    if (busy) return null;
    setBusy(true); setNotice(''); setError('');
    try {
      const next = await (await lawSend(method, path, body)).json() as LawWhatsApp;
      client.setQueryData(lawQueryKey(PATH), next);
      setNotice(done);
      return next;
    } catch (failure) { setError(failureText(failure)); return null; } finally { setBusy(false); }
  }
  const { unit, pending } = view;
  // API anterior a esta versão: sem escolha, todos recebem.
  const allowed = view.allowed ?? true;
  async function save(settings: Settings) {
    const done = !settings.enabled ? 'WhatsApp desligado na unidade.' : unit.enabled ? 'Ajustes do WhatsApp salvos.' : 'WhatsApp ligado na unidade.';
    if (!await send('PUT', '/unit/whatsapp', done, settings)) return;
    await client.invalidateQueries({ queryKey: lawQueryKey(MEMBERS_PATH) });
    setSaves((value) => value + 1);
  }
  const waiting = pending !== null && link !== null;

  return (
    <>
      {((unit.enabled && allowed) || connected) && (
        <section className="perm-card notice-contact" aria-labelledby="whatsapp-title">
          <h2 id="whatsapp-title">Seu WhatsApp para os avisos</h2>
          {connected && !waiting ? <>
            <p>Os avisos vão para o número <strong>{connected}</strong>{!unit.enabled ? ', mas a chefia desligou o WhatsApp na unidade.' : !allowed ? ', mas a unidade escolheu quem recebe, e você não está na lista. Nada sai para ele.' : '.'} Para parar, toque em Retirar ou responda SAIR por lá.</p>
            <div className="permissions-form-actions">
              <Button action="delete" isDisabled={busy} onClick={() => void send('DELETE', PATH, 'WhatsApp retirado. Os avisos continuam no sino.')}>Retirar</Button>
              {unit.enabled && allowed && <Button action="edit" isDisabled={busy} onClick={() => void send('POST', PATH, '').then((next) => setLink(next?.link ?? null))}>Trocar de número</Button>}
            </div>
          </> : waiting ? <>
            <p>Abra o WhatsApp e envie a mensagem que já vem pronta, sem mudar o código. Esta tela confirma sozinha. O pedido vale por {LAW_WHATSAPP_LINK_MINUTES} minutos.</p>
            <div className="permissions-form-actions">
              <Button action="cancel" isDisabled={busy} onClick={() => void send('DELETE', `${PATH}/pending`, '').then((next) => { if (next) setLink(null); })}>Cancelar</Button>
              <a className="fs-btn act-advance" href={link} target="_blank" rel="noreferrer">Abrir o WhatsApp</a>
            </div>
          </> : <>
            <p>Você recebe um resumo por dia, só com títulos e contagens: sem nome de parte nem número de processo. As mensagens passam pela Meta, dona do WhatsApp.</p>
            <div className="permissions-form-actions">
              <Button action="confirm" isDisabled={busy} onClick={() => void send('POST', PATH, '').then((next) => setLink(next?.link ?? null))}>Conectar meu WhatsApp</Button>
            </div>
          </>}
        </section>
      )}
      {unit.canManage && <UnitCard key={`${unit.enabled}-${unit.dailyLimit}-${unit.audience}-${saves}`} unit={unit} busy={busy} onSave={(settings) => void save(settings)} />}
      {error && <p className="panel-error" role="alert">{error}</p>}
      <p className="notice-contact__status" role="status">{notice || (link && connected && !waiting ? 'WhatsApp conectado. Escolha na coluna WhatsApp da tabela quais avisos quer receber.' : '')}</p>
    </>
  );
}

type Settings = { enabled: boolean; dailyLimit: number; audience: LawWhatsAppAudience; members?: string[] };

/** Quem gerencia liga o canal na unidade, define quantas mensagens cada pessoa pode receber por dia e quem recebe (Jorge, 02/01/2027). */
function UnitCard({ unit, busy, onSave }: { unit: LawWhatsApp['unit']; busy: boolean; onSave: (settings: Settings) => void }) {
  const saved = unit.audience ?? 'all';
  const [limit, setLimit] = useState(String(unit.dailyLimit));
  const [audience, setAudience] = useState<LawWhatsAppAudience>(saved);
  // Nulo enquanto ninguém mexe na lista: vale o que está gravado.
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const people = useQuery({ ...lawQuery<LawWhatsAppMember[]>(MEMBERS_PATH), staleTime: 0, enabled: audience === 'chosen' });
  const chosen = picked ?? new Set((people.data ?? []).filter((person) => person.chosen).map((person) => person.subject));
  const changed = limit !== String(unit.dailyLimit) || audience !== saved || (audience === 'chosen' && picked !== null);
  const empty = audience === 'chosen' && chosen.size === 0;
  const toggle = (subject: string) => { const next = new Set(chosen); if (!next.delete(subject)) next.add(subject); setPicked(next); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({ enabled: true, dailyLimit: Number(limit), audience, ...(audience === 'chosen' && people.data ? { members: [...chosen] } : {}) });
  };
  return (
    <section className="perm-card notice-contact" aria-labelledby="whatsapp-unit-title">
      <h2 id="whatsapp-unit-title">WhatsApp na unidade</h2>
      <p>Saldo: <strong>{count(unit.balance, 'crédito', 'créditos')}</strong>. Cada mensagem gasta um.{' '}
        {unit.balance === 0 ? 'Sem saldo, nada sai pelo WhatsApp; o sino e o e-mail continuam.' : !unit.ready ? 'O envio está suspenso até a Meta confirmar o modelo da mensagem.' : unit.enabled ? 'O envio está ligado.' : 'O envio está desligado.'}</p>
      <form onSubmit={submit}>
        <Field className="permissions-field" label="Máximo de mensagens por pessoa em 24 horas">{(control) => (
          <input {...control} type="number" inputMode="numeric" min={1} max={LAW_WHATSAPP_DAILY_LIMIT_MAX} required value={limit} onChange={(event) => setLimit(event.target.value)} />)}</Field>
        <fieldset className="notice-audience">
          <legend>Quem pode receber</legend>
          <label><input type="radio" name="whatsapp-audience" checked={audience === 'all'} onChange={() => setAudience('all')} /><span>Toda a equipe</span></label>
          <label><input type="radio" name="whatsapp-audience" checked={audience === 'chosen'} onChange={() => setAudience('chosen')} /><span>Só quem eu escolher</span></label>
        </fieldset>
        {audience === 'chosen' && (people.isPending ? <p role="status">Carregando a equipe…</p> : people.isError ? (
          <p className="panel-error" role="alert">Não foi possível carregar a equipe. <button className="fs-btn act-retry" type="button" onClick={() => void people.refetch()}>Tentar de novo</button></p>
        ) : (
          <fieldset className="notice-audience notice-audience--people">
            <legend>{count(chosen.size, 'pessoa escolhida', 'pessoas escolhidas')}, de {people.data.length}</legend>
            <ul>{people.data.map((person) => (
              <li key={person.subject}><label><input type="checkbox" checked={chosen.has(person.subject)} onChange={() => toggle(person.subject)} />
                <span>{lawShortName(person.name) || 'Pessoa sem nome'}</span><small>{person.connected ? 'Número conectado' : 'Sem número'}</small></label></li>))}</ul>
          </fieldset>
        ))}
        {audience === 'chosen' && <p>Quem ficar de fora continua com o sino e o e-mail. Quem entrar na equipe depois só recebe se você o incluir.</p>}
        <div className="permissions-form-actions">
          {unit.enabled && <Button action="delete" isDisabled={busy} onClick={() => onSave({ enabled: false, dailyLimit: unit.dailyLimit, audience: saved })}>Desligar</Button>}
          <Button action="confirm" type="submit" isDisabled={busy || empty || (unit.enabled && !changed)}>{unit.enabled ? 'Salvar' : 'Ligar o WhatsApp'}</Button>
        </div>
      </form>
    </section>
  );
}
