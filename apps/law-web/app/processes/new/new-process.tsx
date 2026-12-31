'use client';

import { Button, LoadingState, PageShell, StateCard } from '@fokus/ui';
import { isValidCnjNumber, type LawCompetenceCode, type LawLegalPriorityCode, type LawProcess, type LawProcessPreview } from '@fokus/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useState, type FormEvent } from 'react';
import { LawApiError, lawSend } from '../../../lib/law-api';
import { fetchLaw, lawQuery } from '../../../lib/law-query';
import { activeCompetences, useUnitCompetences } from '../../../lib/unit-competences';
import { useLawSession } from '../../session-context';
import { legalPriorityLabels, offeredLegalPriorities, toggleLegalPriority } from '../legal-priorities';
import { COURT_CONSULTATION_RESTRICTED_NOTE, parseSecrecyLevel, secrecyLabel, secrecyLevels } from '../labels';
import {
  PREVIEW_BLOCKED_NOTE,
  PREVIEW_CONSULTING_LABEL,
  PREVIEW_EMPTY_NOTE,
  previewFilledFieldHelp,
  previewFilledSeal,
  previewOutcome,
} from './new-process-preview-model';
import './new-process.css';

// Busca do processo de origem: chega só para quem a abre.
const ProcessPicker = dynamic(() => import('../process-picker').then((module) => module.ProcessPicker), { ssr: false });

const failures: Record<string, string> = {
  invalid_cnj: 'Número CNJ inválido: o dígito verificador não confere.',
  permission_denied: 'Seu perfil não permite cadastrar processos.',
  priority_not_offered: 'Uma das prioridades marcadas não se aplica à competência deste processo, sugerida pela classe. Desmarque-a para salvar.',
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
        <StateCard title="Sem permissão para cadastrar processos">
          <p>Seu perfil não permite cadastrar processos. Fale com a chefia.</p>
        </StateCard>
      )}
    </PageShell>
  );
}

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
  const unit = useUnitCompetences();
  const { authorization } = useLawSession();
  const linksProcesses = Boolean(authorization?.permissions.includes('person.read'));
  const router = useRouter();
  const [cnj, setCnj] = useState('');
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [manualClass, setManualClass] = useState<Named | null>(null);
  const [manualSubjects, setManualSubjects] = useState<Named[]>([]);
  const [classInput, setClassInput] = useState('');
  const [subjectInput, setSubjectInput] = useState('');
  const [priorities, setPriorities] = useState<LawLegalPriorityCode[]>([]);
  const [origin, setOrigin] = useState<string | null>(null);
  const [searchingOrigin, setSearchingOrigin] = useState(false);
  const typed = cnj.trim();
  const valid = isValidCnjNumber(typed);
  const complete = typed.replace(/\D/g, '').length >= 20;
  // Prévia das fontes: graus 0–1. Disparo pós-cadastro: só grau 0 (API: 409 court_consultation_restricted).
  const allowsPreview = level < 2;
  const allowsConsultationRequest = level === 0;
  const blocksConsultation = level >= 1;

  // Assim que o número é válido, a prévia preenche classe e assuntos e diz qual fonte respondeu (REI-863).
  const answer = useQuery({
    ...lawQuery<LawProcessPreview>(`/processes/preview?cnj=${encodeURIComponent(typed)}&confidentialityLevel=${level}`),
    enabled: valid && allowsPreview,
    // A fonte externa responde na hora ou não responde: uma falha aparece já, e a pessoa pode tentar de novo.
    retry: false,
  });
  const preview: Preview = !valid || !allowsPreview ? { status: 'idle' }
    : answer.isSuccess ? { status: 'ready', data: answer.data }
      : answer.isError ? { status: 'failed' } : { status: 'loading' };

  const outcome = valid ? previewOutcome(preview, allowsPreview) : { kind: 'idle' as const };
  const fromSource = outcome.kind === 'filled' && preview.status === 'ready' ? preview.data : null;
  const classValue: Named | null = fromSource ? fromSource.class : manualClass;
  const subjectValues: Named[] = fromSource ? fromSource.subjects : manualSubjects;
  // Com mais de uma competência na unidade, a classe diz qual será a do processo, e só as prioridades dela são oferecidas.
  const active = activeCompetences(unit);
  const ofClass = useQuery({ ...lawQuery<{ competence?: LawCompetenceCode | null }>(`/cnj-tables/class/${classValue?.code ?? 0}`), enabled: Boolean(classValue) && (active?.length ?? 0) > 1, retry: false });
  const offered = offeredLegalPriorities(classValue ? ofClass.data?.competence : null, active);
  const chosen = priorities.filter((code) => offered.includes(code));
  const manualOpen = valid && outcome.kind !== 'consulting' && !fromSource;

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
        ...(chosen.length > 0 ? { legalPriorities: chosen } : {}),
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
      // Com processo de origem, a ficha abre já na conferência do que dá para trazer dele.
      if (origin && origin !== body.process.cnj) { router.push(`/processos/${encodeURIComponent(body.process.cnj)}?origem=${encodeURIComponent(origin)}`); return; }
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
      {blocksConsultation && valid && <span className="processes-help" role="status">{COURT_CONSULTATION_RESTRICTED_NOTE}</span>}
      {outcome.kind === 'consulting' && (
        <div className="processes-preview" role="status" aria-live="polite" aria-label={PREVIEW_CONSULTING_LABEL}>
          <LoadingState variant="lines" count={2} label={PREVIEW_CONSULTING_LABEL} />
        </div>
      )}
      {outcome.kind === 'filled' && (
        <p className="processes-preview-seal" role="status">{previewFilledSeal(outcome.source)}</p>
      )}
      {outcome.kind === 'blocked' && valid && (
        <span className="processes-help">{PREVIEW_BLOCKED_NOTE}</span>
      )}
      {outcome.kind === 'empty' && (
        <span className="processes-help" role="status">{PREVIEW_EMPTY_NOTE}</span>
      )}
      <div className="processes-field">Classe
        {outcome.kind === 'consulting' ? (
          <LoadingState variant="lines" count={1} label="Carregando a classe…" />
        ) : (
          <span className="processes-value" data-locked={fromSource ? 'true' : undefined}>{classValue ? label(classValue) : 'Não informada'}</span>
        )}
        {outcome.kind === 'filled' && (
          <span className="processes-help">{previewFilledFieldHelp(outcome.source, 'class')}</span>
        )}
        {manualOpen && (
          <span className="processes-code">
            <input type="text" inputMode="numeric" aria-label="Número da classe na tabela do CNJ" placeholder="Número da classe" value={classInput}
              onChange={(event) => setClassInput(event.target.value)} />
            <Button action="mark" onClick={() => void setClass()} isDisabled={!/^\d{1,10}$/.test(classInput.trim())}>Usar número</Button>
          </span>
        )}
      </div>
      <div className="processes-field">Assuntos
        {outcome.kind === 'consulting' ? (
          <LoadingState variant="lines" count={2} label="Carregando os assuntos…" />
        ) : subjectValues.length === 0 ? <span className="processes-value">Nenhum informado</span> : (
          <ul className="processes-subjects">
            {subjectValues.map((item) => (
              <li key={item.code}><span className="processes-value">{label(item)}</span>
                {!fromSource && <button type="button" className="fs-btn act-delete act-sm panel-link" aria-label={`Remover assunto ${item.code}`}
                  onClick={() => setManualSubjects((current) => current.filter((other) => other.code !== item.code))}>remover</button>}
              </li>
            ))}
          </ul>
        )}
        {outcome.kind === 'filled' && (
          <span className="processes-help">{previewFilledFieldHelp(outcome.source, 'subjects')}</span>
        )}
        {manualOpen && (
          <span className="processes-code">
            <input type="text" inputMode="numeric" aria-label="Número do assunto na tabela do CNJ" placeholder="Número do assunto" value={subjectInput}
              onChange={(event) => setSubjectInput(event.target.value)} />
            <Button action="add" onClick={() => void addSubject()} isDisabled={!/^\d{1,10}$/.test(subjectInput.trim())}>Adicionar assunto</Button>
          </span>
        )}
      </div>
      <fieldset className="processes-field processes-priorities">
        <legend>Prioridades legais</legend>
        <p className="processes-help">Marque as que se aplicam ao processo. Elas entram na ordenação da fila.</p>
        <ul className="processes-priority-list">
          {offered.map((code) => (
            <li key={code}>
              <label>
                <input
                  type="checkbox"
                  checked={chosen.includes(code)}
                  onChange={(event) => setPriorities((current) => toggleLegalPriority(current, code, event.target.checked))}
                />
                {legalPriorityLabels[code]}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      {linksProcesses && (
        <div className="processes-field">Processo de origem
          <span className="processes-value">{origin ?? 'Não informado'}</span>
          <span className="processes-help">Flagrante, inquérito ou medida protetiva que já está na unidade. Depois de salvar, você confere as pessoas, a prisão e os crimes que vêm de lá.</span>
          {searchingOrigin ? <ProcessPicker label="Procurar o processo de origem" except={typed} onPick={(found) => { setOrigin(found); setSearchingOrigin(false); }} />
            : <span className="processes-code"><Button action="open" onClick={() => setSearchingOrigin(true)}>{origin ? 'Trocar' : 'Procurar'}</Button>
              {origin && <button type="button" className="fs-btn act-delete act-sm panel-link" onClick={() => setOrigin(null)}>remover</button>}</span>}
        </div>
      )}
      {error && <span className="processes-error" role="alert">{error}</span>}
      <div className="processes-actions">
        <button type="submit" className="fs-btn act-confirm" disabled={!valid || saving}>Salvar</button>
        <Link href="/processos/acervo" className="fs-btn act-cancel">Cancelar</Link>
      </div>
    </form>
  );
}
