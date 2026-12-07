'use client';

import Button from '@atlaskit/button/default/button';
import { isValidCnjNumber } from '@fokus/contracts';
import { PageShell } from '@fokus/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { LawApiError, lawSend } from '../../../lib/law-api';
import { useLawSession } from '../../session-context';
import { secrecyLevels } from '../labels';

const failures: Record<string, string> = {
  invalid_cnj: 'Número CNJ inválido: o dígito verificador não confere.',
  permission_denied: 'Seu perfil não permite cadastrar processos.',
};

export function NewProcess() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('process.create'));
  return (
    <PageShell className="tasks">
      <header className="tasks-heading">
        <h1>Cadastrar processo</h1>
        <p>Informe o número CNJ. Depois de salvar, o sistema consulta o DataJud e o DJEN em segundo plano. Os réus são adicionados depois, no detalhe do processo.</p>
      </header>
      {allowed ? <Form /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para cadastrar processos</h2>
          <p>Seu perfil não permite cadastrar processos. Fale com a chefia.</p>
        </section>
      )}
    </PageShell>
  );
}

function Form() {
  const router = useRouter();
  const [cnj, setCnj] = useState('');
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const typed = cnj.trim();
  const valid = isValidCnjNumber(typed);
  const complete = typed.replace(/\D/g, '').length >= 20;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await lawSend('POST', '/processes', { cnj: typed, confidentialityLevel: level });
      // A consulta externa começa logo após o cadastro; se não estiver disponível, o processo continua cadastrado.
      await lawSend('POST', `/processes/${encodeURIComponent(typed)}/consultations`).catch(() => undefined);
      router.push('/processes');
    } catch (failure) {
      setError(failure instanceof LawApiError ? failures[failure.code] ?? 'Não foi possível salvar o processo.' : 'Não foi possível salvar o processo.');
      setSaving(false);
    }
  };

  return (
    <form className="processes-form" onSubmit={(event) => void submit(event)} aria-label="Cadastrar processo">
      <label>Número CNJ
        <input type="text" inputMode="numeric" value={cnj} onChange={(event) => setCnj(event.target.value)}
          aria-invalid={complete && !valid} />
      </label>
      {complete && !valid && <span className="processes-error" role="alert">{failures.invalid_cnj}</span>}
      <label>Sigilo
        <select value={level} onChange={(event) => setLevel(Number(event.target.value))}>
          {secrecyLevels.map((option) => <option key={option.level} value={option.level}>{option.level} · {option.label}</option>)}
        </select>
      </label>
      <div className="processes-field">Classe
        <span className="processes-help">Preenchida pelo DataJud depois de salvar.</span>
      </div>
      <div className="processes-field">Assuntos
        <span className="processes-help">Preenchidos pelo DataJud depois de salvar.</span>
      </div>
      {error && <span className="processes-error" role="alert">{error}</span>}
      <div className="processes-actions">
        <Button type="submit" appearance="primary" isDisabled={!valid || saving}>Salvar</Button>
        <Link href="/processes" className="fs-btn">Cancelar</Link>
      </div>
    </form>
  );
}
