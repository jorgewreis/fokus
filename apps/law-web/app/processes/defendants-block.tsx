'use client';

import type { LawProcessDefendant } from '@fokus/contracts';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { defendantIdentityLabel, formatCpfInput } from './labels';

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; defendants: LawProcessDefendant[] };

const failures: Record<string, string> = {
  invalid_cpf: 'CPF inválido. Corrija o CPF ou cadastre o réu com identificação alternativa.',
  invalid_defendant_identity: 'Informe um CPF válido ou uma identificação alternativa.',
  defendant_already_registered: 'Este réu já está cadastrado neste processo.',
  permission_denied: 'Seu perfil não permite cadastrar réus.',
};

/** Réus do processo: nome + CPF, ou nome + identificação alternativa sem CPF (REI-666). */
export function DefendantsBlock({ cnj, canCreate }: { cnj: string; canCreate: boolean }) {
  const path = `/processes/${encodeURIComponent(cnj)}/defendants`;
  const [view, setView] = useState<View>({ status: 'loading' });
  const [fullName, setFullName] = useState('');
  const [cpf, setCpf] = useState('');
  const [withoutCpf, setWithoutCpf] = useState(false);
  const [alternativeId, setAlternativeId] = useState('');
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

  const ready = fullName.trim().length > 0 && (withoutCpf
    ? alternativeId.trim().length > 0
    : cpf.replace(/\D/g, '').length === 11);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setError(null);
    try {
      const body = withoutCpf
        ? { fullName: fullName.trim(), alternativeId: alternativeId.trim() }
        : { fullName: fullName.trim(), cpf };
      await lawSend('POST', path, body);
      setFullName('');
      setCpf('');
      setAlternativeId('');
      setWithoutCpf(false);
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
              <li key={defendant.id}>
                <span className="processes-cpf">{defendantIdentityLabel(defendant)}</span>
                <span>{defendant.fullName}</span>
              </li>
            ))}
          </ul>
        ))}
      {canCreate && (
        <form className="processes-form" onSubmit={(event) => void submit(event)} aria-label="Adicionar réu" style={{ border: 0, padding: 0 }}>
          <label>Nome do réu<input type="text" value={fullName} maxLength={255} onChange={(event) => setFullName(event.target.value)} /></label>
          <label className="processes-check">
            <input
              type="checkbox"
              checked={withoutCpf}
              aria-label="Documento provisório"
              onChange={(event) => {
                setWithoutCpf(event.target.checked);
                setError(null);
                if (event.target.checked) setCpf('');
                else setAlternativeId('');
              }}
            />
            Documento provisório
          </label>
          {!withoutCpf && (
            <label htmlFor="defendant-cpf-input">CPF
              <input
                id="defendant-cpf-input"
                type="text"
                inputMode="numeric"
                placeholder="000.000.000-00"
                value={cpf}
                aria-label="CPF"
                aria-invalid={error !== null}
                onChange={(event) => setCpf(formatCpfInput(event.target.value))}
              />
            </label>
          )}
          {withoutCpf && (
            <label htmlFor="defendant-alternative-id">Identificação alternativa
              <input
                id="defendant-alternative-id"
                type="text"
                maxLength={120}
                placeholder="RG, certidão, observação provisória…"
                value={alternativeId}
                aria-label="Identificação alternativa"
                aria-invalid={error !== null}
                onChange={(event) => setAlternativeId(event.target.value)}
              />
            </label>
          )}
          {!withoutCpf && !cpf && fullName.trim() && (
            <span className="processes-error">Informe o CPF ou marque “Documento provisório”.</span>
          )}
          {withoutCpf && !alternativeId.trim() && fullName.trim() && (
            <span className="processes-error">Com documento provisório, a identificação alternativa é obrigatória.</span>
          )}
          {error && <span className="processes-error" role="alert">{error}</span>}
          <div className="processes-actions"><button type="submit" className="fs-btn fs-btn-primary" disabled={!ready}>Adicionar réu</button></div>
          <p className="processes-help">Cada réu exige nome e CPF válido, ou nome e identificação alternativa quando o CPF não é conhecido.</p>
        </form>
      )}
    </section>
  );
}
