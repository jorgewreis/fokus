'use client';

import { LAW_WHATSAPP_DAILY_LIMIT_MAX, LAW_WHATSAPP_LINK_MINUTES, type LawWhatsApp } from '@fokus/contracts';
import { Button, Field } from '@fokus/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { LawApiError, lawSend } from '../../../lib/law-api';
import { lawQuery, lawQueryKey } from '../../../lib/law-query';
import { CHANNELS_PATH } from './paths';

const PATH = '/me/whatsapp';
const FAILURES: Readonly<Record<string, string>> = {
  whatsapp_disabled: 'A chefia desligou o WhatsApp na unidade.',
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
  const waiting = pending !== null && link !== null;

  return (
    <>
      {(unit.enabled || connected) && (
        <section className="perm-card notice-contact" aria-labelledby="whatsapp-title">
          <h2 id="whatsapp-title">Seu WhatsApp para os avisos</h2>
          {connected && !waiting ? <>
            <p>Os avisos vão para o número <strong>{connected}</strong>{unit.enabled ? '.' : ', mas a chefia desligou o WhatsApp na unidade.'} Para parar, toque em Retirar ou responda SAIR por lá.</p>
            <div className="permissions-form-actions">
              <Button action="delete" isDisabled={busy} onClick={() => void send('DELETE', PATH, 'WhatsApp retirado. Os avisos continuam no sino.')}>Retirar</Button>
              {unit.enabled && <Button action="edit" isDisabled={busy} onClick={() => void send('POST', PATH, '').then((next) => setLink(next?.link ?? null))}>Trocar de número</Button>}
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
      {unit.canManage && <UnitCard key={`${unit.enabled}-${unit.dailyLimit}`} unit={unit} busy={busy}
        onSave={(enabled, dailyLimit) => void send('PUT', '/unit/whatsapp', enabled ? 'WhatsApp ligado na unidade.' : 'WhatsApp desligado na unidade.', { enabled, dailyLimit })} />}
      {error && <p className="panel-error" role="alert">{error}</p>}
      <p className="notice-contact__status" role="status">{notice || (link && connected && !waiting ? 'WhatsApp conectado. Escolha na coluna WhatsApp da tabela quais avisos quer receber.' : '')}</p>
    </>
  );
}

/** Quem gerencia liga o canal na unidade e define quantas mensagens cada pessoa pode receber por dia. */
function UnitCard({ unit, busy, onSave }: { unit: LawWhatsApp['unit']; busy: boolean; onSave: (enabled: boolean, dailyLimit: number) => void }) {
  const [limit, setLimit] = useState(String(unit.dailyLimit));
  const submit = (event: FormEvent) => { event.preventDefault(); onSave(true, Number(limit)); };
  return (
    <section className="perm-card notice-contact" aria-labelledby="whatsapp-unit-title">
      <h2 id="whatsapp-unit-title">WhatsApp na unidade</h2>
      <p>Saldo: <strong>{count(unit.balance, 'crédito', 'créditos')}</strong>. Cada mensagem gasta um.{' '}
        {unit.balance === 0 ? 'Sem saldo, nada sai pelo WhatsApp; o sino e o e-mail continuam.' : !unit.ready ? 'O envio está suspenso até a Meta confirmar o modelo da mensagem.' : unit.enabled ? 'O envio está ligado.' : 'O envio está desligado.'}</p>
      <form onSubmit={submit}>
        <Field className="permissions-field" label="Máximo de mensagens por pessoa em 24 horas">{(control) => (
          <input {...control} type="number" inputMode="numeric" min={1} max={LAW_WHATSAPP_DAILY_LIMIT_MAX} required value={limit} onChange={(event) => setLimit(event.target.value)} />)}</Field>
        <div className="permissions-form-actions">
          {unit.enabled && <Button action="delete" isDisabled={busy} onClick={() => onSave(false, unit.dailyLimit)}>Desligar</Button>}
          <Button action="confirm" type="submit" isDisabled={busy || (unit.enabled && limit === String(unit.dailyLimit))}>{unit.enabled ? 'Salvar limite' : 'Ligar o WhatsApp'}</Button>
        </div>
      </form>
    </section>
  );
}
