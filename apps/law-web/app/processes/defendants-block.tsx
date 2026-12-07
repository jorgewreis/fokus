'use client';

import Button from '@atlaskit/button/default/button';
import type { LawProcessDefendant } from '@fokus/contracts';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { formatCpfInput, maskedCpf } from './labels';

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; defendants: LawProcessDefendant[] };

const failures: Record<string, string> = {
  invalid_cpf: 'CPF inválido. Sem um CPF válido o réu não é cadastrado.',
  defendant_already_registered: 'Este CPF já está cadastrado neste processo.',
  permission_denied: 'Seu perfil não permite cadastrar réus.',
};

/** Réus do processo: cada um exige nome e CPF, e podem ser adicionados quantos forem necessários. */
export function DefendantsBlock({ cnj, canCreate }: { cnj: string; canCreate: boolean }) {
  const path = `/processes/${encodeURIComponent(cnj)}/defendants`;
  const [view, setView] = useState<View>({ status: 'loading' });
  const [fullName, setFullName] = useState('');
  const [cpf, setCpf] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setView({ status: 'ready', defendants: (await lawGet<{ defendants: LawProcessDefendant[] }>(path)).defendants }); }
    catch { setView((current) => (current.status === 'ready' ? current : { status: 'failed' })); }
  }, [path]);

  useEffect(() => {
    let live = true;
    lawGet<{ defendants: LawProcessDefendant[] }>(path)
      .then((result) => { if (live) setView({ status: 'ready', defendants: result.defendants }); })
      .catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [path]);

  const ready = fullName.trim().length > 0 && cpf.replace(/\D/g, '').length === 11;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setError(null);
    try {
      await lawSend('POST', path, { fullName: fullName.trim(), cpf });
      setFullName('');
      setCpf('');
      await load();
    } catch (failure) {
      setError(failure instanceof LawApiError ? failures[failure.code] ?? 'Não foi possível cadastrar o réu.' : 'Não foi possível cadastrar o réu.');
    }
  };

  return (
    <section aria-label="Réus">
      <h3>Réus</h3>
      {view.status === 'loading' && <p className="panel-note" role="status">Carregando os réus…</p>}
      {view.status === 'failed' && <p className="panel-note" role="status">Não foi possível carregar os réus.</p>}
      {view.status === 'ready' && (view.defendants.length === 0
        ? <p className="panel-note">Nenhum réu cadastrado.</p>
        : (
          <ul className="processes-defendants">
            {view.defendants.map((defendant) => (
              <li key={defendant.id}><span className="processes-cpf">{maskedCpf(defendant)}</span><span>{defendant.fullName}</span></li>
            ))}
          </ul>
        ))}
      {canCreate && (
        <form className="processes-form" onSubmit={(event) => void submit(event)} aria-label="Adicionar réu" style={{ border: 0, padding: 0 }}>
          <label>Nome do réu<input type="text" value={fullName} maxLength={255} onChange={(event) => setFullName(event.target.value)} /></label>
          <label>CPF<input type="text" inputMode="numeric" placeholder="000.000.000-00" value={cpf}
            aria-invalid={error !== null} onChange={(event) => setCpf(formatCpfInput(event.target.value))} /></label>
          {!cpf && fullName.trim() && <span className="processes-error">Sem o CPF não é possível cadastrar o réu.</span>}
          {error && <span className="processes-error" role="alert">{error}</span>}
          <div className="processes-actions"><Button type="submit" appearance="primary" isDisabled={!ready}>Adicionar réu</Button></div>
          <p className="processes-help">Cada réu exige nome e CPF. Podem ser adicionados quantos réus forem necessários, a qualquer momento.</p>
        </form>
      )}
    </section>
  );
}
