'use client';

import Button from '../../action-button';
import { isValidCnjNumber, type LawLegalPriorityCode, type LawProcess, type LawProcessPreview } from '@fokus/contracts';
import { PageShell } from '@fokus/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../../lib/law-api';
import { fetchLaw } from '../../../lib/law-query';
import { useLawSession } from '../../session-context';
import { LAW_LEGAL_PRIORITY_CODES, legalPriorityLabels, toggleLegalPriority } from '../legal-priorities';
import { COURT_CONSULTATION_RESTRICTED_NOTE, parseSecrecyLevel, secrecyLabel, secrecyLevels } from '../labels';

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
        <p>Informe o número CNJ. Em processos públicos (grau 0), o sistema consulta o DataJud e o DJEN em segundo plano depois de salvar. Os réus são adicionados depois, no detalhe do processo.</p>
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

type Answer = { key: string; data: LawProcessPreview | null };
type Preview = { status: 'idle' | 'loading' | 'failed' } | { status: 'ready'; data: LawProcessPreview };
type Named = { code: number; name: string | null };
type CreatedBody = { process: Pick<LawProcess, 'cnj' | 'confidentialityLevel'>; reused: boolean };

/** Nome de um número da tabela do CNJ, sempre mostrado como texto. Sem a tabela carregada o nome fica indisponível. */
async function resolveCode(kind: 'class' | 'subject', code: number): Promise<Named> {
  try {
    // As tabelas do CNJ mudam raramente: o mesmo número digitado de novo vem do cache.
    const found = await fetchLaw<{ name: string }>(`/cnj-tables/${kind}/${code}`);
    return { code, name: found.name };
  } catch { return { code, name: null }; }
}
const label = (item: Named): string => (item.name ? `${item.name} (${item.code})` : `Código ${item.code} (nome ainda não disponível na tabela do CNJ)`);

function Form() {
  const router = useRouter();
  const [cnj, setCnj] = useState('');
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [manualClass, setManualClass] = useState<Named | null>(null);
  const [manualSubjects, setManualSubjects] = useState<Named[]>([]);
  const [classInput, setClassInput] = useState('');
  const [subjectInput, setSubjectInput] = useState('');
  const [priorities, setPriorities] = useState<LawLegalPriorityCode[]>([]);
  const typed = cnj.trim();
  const valid = isValidCnjNumber(typed);
  const complete = typed.replace(/\D/g, '').length >= 20;
  const blocksPreview = level >= 2;
  // Prévia DataJud: graus 0–1. Disparo pós-cadastro: só grau 0 (API: 409 court_consultation_restricted).
  const allowsPreview = level < 2;
  const allowsConsultationRequest = level === 0;
  const blocksConsultation = level >= 1;

  // Assim que o número é válido, a consulta ao DataJud preenche classe e assuntos. Processo restrito não é enviado à fonte.
  const key = `${typed}|${level}`;
  useEffect(() => {
    if (!valid || !allowsPreview) return;
    let live = true;
    lawGet<LawProcessPreview>(`/processes/preview?cnj=${encodeURIComponent(typed)}&confidentialityLevel=${level}`)
      .then((data) => { if (live) setAnswer({ key, data }); })
      .catch(() => { if (live) setAnswer({ key, data: null }); });
    return () => { live = false; };
  }, [typed, valid, allowsPreview, level, key]);
  const preview: Preview = !valid || !allowsPreview ? { status: 'idle' }
    : answer?.key !== key ? { status: 'loading' }
      : answer.data ? { status: 'ready', data: answer.data } : { status: 'failed' };

  const fromSource = preview.status === 'ready' && preview.data.found ? preview.data : null;
  const classValue: Named | null = fromSource ? fromSource.class : manualClass;
  const subjectValues: Named[] = fromSource ? fromSource.subjects : manualSubjects;
  const manualOpen = valid && preview.status !== 'loading' && !fromSource;

  const setClass = async () => {
    const code = Number(classInput);
    if (!/^\d{1,10}$/.test(classInput.trim())) return;
    setManualClass(await resolveCode('class', code));
    setClassInput('');
  };
  const addSubject = async () => {
    const code = Number(subjectInput);
    if (!/^\d{1,10}$/.test(subjectInput.trim()) || manualSubjects.some((item) => item.code === code)) return;
    const named = await resolveCode('subject', code);
    setManualSubjects((current) => (current.some((item) => item.code === code) ? current : [...current, named]));
    setSubjectInput('');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      const codes = {
        ...(classValue ? { classCode: classValue.code } : {}),
        ...(subjectValues.length > 0 ? { subjectCodes: subjectValues.map((item) => item.code) } : {}),
        ...(priorities.length > 0 ? { legalPriorities: priorities } : {}),
      };
      const response = await lawSend('POST', '/processes', { cnj: typed, confidentialityLevel: level, ...codes });
      const body = await response.json() as CreatedBody;
      const savedLevel = Number(body.process?.confidentialityLevel);
      // Reuso não altera o sigilo já gravado: avisar em vez de fingir que o grau escolhido foi aplicado.
      if (body.reused && savedLevel !== level) {
        setError(`Este número já está cadastrado com sigilo ${savedLevel} · ${secrecyLabel(savedLevel)}. O grau escolhido não altera o cadastro existente.`);
        setSaving(false);
        return;
      }
      if (!Number.isInteger(savedLevel) || savedLevel < 0 || savedLevel > 5) {
        setError('Não foi possível confirmar o grau de sigilo gravado.');
        setSaving(false);
        return;
      }
      // Só o grau público pode ir às fontes externas; graus 1–5 a API recusa com 409.
      if (allowsConsultationRequest) {
        await lawSend('POST', `/processes/${encodeURIComponent(typed)}/consultations`).catch(() => undefined);
      }
      router.push(`/processos/acervo?cadastrado=${encodeURIComponent(body.process.cnj)}&sigilo=${savedLevel}`);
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
        <select
          aria-label="Sigilo"
          value={String(level)}
          onChange={(event) => {
            const next = parseSecrecyLevel(event.target.value);
            if (next !== null) setLevel(next);
          }}
        >
          {secrecyLevels.map((option) => (
            <option key={option.level} value={String(option.level)}>{option.level} · {option.label}</option>
          ))}
        </select>
      </label>
      {preview.status === 'loading' && <span className="processes-help" role="status">Consultando o DataJud…</span>}
      {blocksConsultation && valid && <span className="processes-help" role="status">{COURT_CONSULTATION_RESTRICTED_NOTE}</span>}
      {blocksPreview && valid && (
        <span className="processes-help">A prévia do DataJud também não é pedida neste grau. Informe classe e assuntos pelo número da tabela do CNJ.</span>
      )}
      {valid && allowsPreview && (preview.status === 'failed' || (preview.status === 'ready' && !preview.data.found)) && (
        <span className="processes-help">O DataJud não respondeu para este número agora. Isso não significa que o processo não exista. Informe classe e assuntos pelo número da tabela do CNJ.</span>
      )}
      <div className="processes-field">Classe
        <span className="processes-value" data-locked={fromSource ? 'true' : undefined}>{classValue ? label(classValue) : 'Não informada'}</span>
        {fromSource && <span className="processes-help">Preenchida pelo DataJud e bloqueada para edição.</span>}
        {manualOpen && (
          <span className="processes-code">
            <input type="text" inputMode="numeric" aria-label="Número da classe na tabela do CNJ" placeholder="Número da classe" value={classInput}
              onChange={(event) => setClassInput(event.target.value)} />
            <Button appearance="default" onClick={() => void setClass()} isDisabled={!/^\d{1,10}$/.test(classInput.trim())}>Usar número</Button>
          </span>
        )}
      </div>
      <div className="processes-field">Assuntos
        {subjectValues.length === 0 ? <span className="processes-value">Nenhum informado</span> : (
          <ul className="processes-subjects">
            {subjectValues.map((item) => (
              <li key={item.code}><span className="processes-value">{label(item)}</span>
                {!fromSource && <button type="button" className="panel-link" aria-label={`Remover assunto ${item.code}`}
                  onClick={() => setManualSubjects((current) => current.filter((other) => other.code !== item.code))}>remover</button>}
              </li>
            ))}
          </ul>
        )}
        {fromSource && <span className="processes-help">Preenchidos pelo DataJud e bloqueados para edição.</span>}
        {manualOpen && (
          <span className="processes-code">
            <input type="text" inputMode="numeric" aria-label="Número do assunto na tabela do CNJ" placeholder="Número do assunto" value={subjectInput}
              onChange={(event) => setSubjectInput(event.target.value)} />
            <Button appearance="default" onClick={() => void addSubject()} isDisabled={!/^\d{1,10}$/.test(subjectInput.trim())}>Adicionar assunto</Button>
          </span>
        )}
      </div>
      <fieldset className="processes-field processes-priorities">
        <legend>Prioridades legais</legend>
        <p className="processes-help">Marque as que se aplicam ao processo. Elas entram na ordenação da fila.</p>
        <ul className="processes-priority-list">
          {LAW_LEGAL_PRIORITY_CODES.map((code) => (
            <li key={code}>
              <label>
                <input
                  type="checkbox"
                  checked={priorities.includes(code)}
                  onChange={(event) => setPriorities((current) => toggleLegalPriority(current, code, event.target.checked))}
                />
                {legalPriorityLabels[code]}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      {error && <span className="processes-error" role="alert">{error}</span>}
      <div className="processes-actions">
        <button type="submit" className="fs-btn fs-btn-primary" disabled={!valid || saving}>Salvar</button>
        <Link href="/processos/acervo" className="fs-btn">Cancelar</Link>
      </div>
    </form>
  );
}
