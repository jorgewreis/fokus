'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { PageHeading, PageShell } from '@fokus/ui';
import { lawApiBaseUrl } from '../../../lib/law-api';

type BridgeStatus =
  | { enrollmentRequired: false; attemptsLeft: number }
  | { enrollmentRequired: true; attemptsLeft: number; secret: string; otpauthUri: string; qrSvg: string };

type State =
  | { kind: 'loading' }
  | { kind: 'expired' }
  | { kind: 'error' }
  | { kind: 'ready'; status: BridgeStatus };

const messages: Record<string, string> = {
  invalid_totp_code: 'Código incorreto ou já utilizado. Aguarde o próximo código do aplicativo e tente de novo.',
  too_many_attempts: 'Tentativas esgotadas. Abra o módulo novamente pelo site da Vara.',
  bridge_pending_missing: 'A etapa de acesso expirou. Abra o módulo novamente pelo site da Vara.',
};

const svgDataUrl = (svg: string) => `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;

/**
 * Segundo fator da entrada pelo site da Vara: o site confirmou CPF e senha; aqui o
 * usuário cadastra (primeiro acesso) ou informa o código TOTP do aplicativo autenticador.
 */
export default function LegacyTotpPage() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [code, setCode] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`${lawApiBaseUrl}/auth/legacy-bridge/totp`, { credentials: 'include', cache: 'no-store' })
      .then(async (response) => {
        if (!active) return;
        if (response.status === 401) return setState({ kind: 'expired' });
        if (!response.ok) return setState({ kind: 'error' });
        setState({ kind: 'ready', status: await response.json() as BridgeStatus });
      })
      .catch(() => active && setState({ kind: 'error' }));
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setFeedback(null);
    try {
      const response = await fetch(`${lawApiBaseUrl}/auth/legacy-bridge/totp`, {
        method: 'POST', credentials: 'include', cache: 'no-store',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
      });
      if (response.status === 204) {
        window.location.replace('/tasks');
        return;
      }
      const body = await response.json().catch(() => null) as { error?: string } | null;
      if (body?.error === 'too_many_attempts' || body?.error === 'bridge_pending_missing') setState({ kind: 'expired' });
      setFeedback(messages[body?.error ?? ''] ?? 'Não foi possível confirmar o código agora.');
      setCode('');
    } catch {
      setFeedback('Não foi possível confirmar o código agora.');
    } finally {
      setSending(false);
    }
  }

  if (state.kind === 'loading') {
    return <PageShell><div className="route-state fs-card" role="status">Preparando o acesso…</div></PageShell>;
  }
  if (state.kind === 'expired' || state.kind === 'error') {
    return (
      <PageShell>
        <PageHeading title="Acesso não concluído" description={state.kind === 'expired'
          ? (feedback ?? messages.bridge_pending_missing!)
          : 'O serviço não respondeu. Abra o módulo novamente pelo site da Vara.'} />
      </PageShell>
    );
  }

  const { status } = state;
  return (
    <PageShell>
      <PageHeading
        title={status.enrollmentRequired ? 'Ative a verificação em duas etapas' : 'Verificação em duas etapas'}
        description={status.enrollmentRequired
          ? 'No primeiro acesso, leia o QR Code com um aplicativo autenticador (Google Authenticator, Microsoft Authenticator, FreeOTP ou similar) e informe o código de 6 dígitos.'
          : 'Informe o código de 6 dígitos exibido no seu aplicativo autenticador.'} />
      <section className="fs-card" style={{ padding: '1.5rem', display: 'grid', gap: '1rem', maxWidth: 420 }}>
        {status.enrollmentRequired && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG gerado pela API, exibido como imagem inerte */}
            <img src={svgDataUrl(status.qrSvg)} alt="QR Code para cadastrar o Fokus no aplicativo autenticador" width={220} height={220} />
            <p>Se não puder ler o QR Code, digite esta chave no aplicativo:<br />
              <code style={{ userSelect: 'all', wordBreak: 'break-all' }}>{status.secret.replace(/(.{4})/g, '$1 ').trim()}</code></p>
          </>
        )}
        <form onSubmit={submit} style={{ display: 'grid', gap: '0.75rem' }}>
          <label htmlFor="totp-code">Código de verificação</label>
          <input id="totp-code" className="fs-input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
            maxLength={6} required autoFocus value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
          {feedback && <p role="alert">{feedback}</p>}
          <button type="submit" className="fs-btn fs-btn-primary" disabled={sending || code.length !== 6}>
            {sending ? 'Confirmando…' : 'Confirmar'}
          </button>
        </form>
      </section>
    </PageShell>
  );
}
