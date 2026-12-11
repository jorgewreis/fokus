'use client';

import Button from '../action-button';
import {
  LAW_LEGAL_PRIORITY_CODES,
  type LawLegalPriorityCode,
  type LawProcess,
  type LawProcessListItem,
  type WorkItemConfidentialityLevel,
} from '@fokus/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { legalPriorityLabels } from '../tasks/format';
import { parseSecrecyLevel, secrecyLabel, secrecyLevels } from './labels';
import { codeLabel, toggleLegalPriority, type NamedCode } from './metadata-model';

type DetailView =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; process: LawProcess };

async function resolveCode(kind: 'class' | 'subject', code: number): Promise<NamedCode> {
  try {
    const found = await lawGet<{ name: string }>(`/cnj-tables/${kind}/${code}`);
    return { code, name: found.name };
  } catch {
    return { code, name: null };
  }
}

/**
 * Correção pós-cadastro de sigilo, classe, assuntos e prioridades.
 * Classe e assuntos entram pelo número da tabela do CNJ; o texto atual só informa o estado gravado.
 */
export function MetadataBlock({
  item, canCreate, onSaved,
}: {
  item: LawProcessListItem;
  canCreate: boolean;
  onSaved: (process: LawProcess) => void;
}) {
  const [view, setView] = useState<DetailView>({ status: 'loading' });
  const [level, setLevel] = useState<WorkItemConfidentialityLevel>(item.confidentialityLevel);
  const [priorities, setPriorities] = useState<LawLegalPriorityCode[]>([]);
  // Vítima menor de 18 anos: a prioridade vem marcada e não sai.
  const [locked, setLocked] = useState<LawLegalPriorityCode[]>([]);
  const [classValue, setClassValue] = useState<NamedCode | null>(null);
  const [clearClass, setClearClass] = useState(false);
  const [subjects, setSubjects] = useState<NamedCode[]>([]);
  const [replaceSubjects, setReplaceSubjects] = useState(false);
  const [classInput, setClassInput] = useState('');
  const [subjectInput, setSubjectInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    lawGet<LawProcess>(`/processes/${encodeURIComponent(item.cnj)}`)
      .then((process) => {
        if (!live) return;
        setView({ status: 'ready', process });
        setLevel(process.confidentialityLevel);
        setPriorities(process.legalPriorities.map((priority) => priority.code));
        setLocked(process.lockedLegalPriorities ?? []);
        setClassValue(null);
        setClearClass(false);
        setSubjects([]);
        setReplaceSubjects(false);
        setError(null);
      })
      .catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [item.cnj]);

  if (!canCreate) {
    const labels = priorities.length > 0
      ? priorities.map((code) => legalPriorityLabels[code]).join(', ')
      : view.status === 'ready' && view.process.legalPriorities.length > 0
        ? view.process.legalPriorities.map((priority) => legalPriorityLabels[priority.code]).join(', ')
        : 'Nenhuma';
    return (
      <section aria-label="Cadastro" className="processes-metadata">
        <h3>Cadastro</h3>
        <p><strong>Sigilo</strong> · {secrecyLabel(item.confidentialityLevel)}</p>
        <p><strong>Classe</strong> · {item.className ?? 'Não informada'}</p>
        <p><strong>Assuntos</strong> · {item.subjects.length > 0 ? item.subjects.join(' · ') : 'Nenhum'}</p>
        <p><strong>Prioridades legais</strong> · {labels}</p>
      </section>
    );
  }

  const setClass = async () => {
    const code = Number(classInput);
    if (!/^\d{1,10}$/.test(classInput.trim())) return;
    setClassValue(await resolveCode('class', code));
    setClearClass(false);
    setClassInput('');
  };
  const addSubject = async () => {
    const code = Number(subjectInput);
    if (!/^\d{1,10}$/.test(subjectInput.trim()) || subjects.some((entry) => entry.code === code)) return;
    const named = await resolveCode('subject', code);
    setReplaceSubjects(true);
    setSubjects((current) => (current.some((entry) => entry.code === code) ? current : [...current, named]));
    setSubjectInput('');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        confidentialityLevel: level,
        legalPriorities: [...new Set([...priorities, ...locked])],
      };
      if (clearClass) body.className = null;
      else if (classValue) body.classCode = classValue.code;
      if (replaceSubjects) body.subjectCodes = subjects.map((entry) => entry.code);
      const response = await lawSend('PATCH', `/processes/${encodeURIComponent(item.cnj)}`, body);
      const process = await response.json() as LawProcess;
      setView({ status: 'ready', process });
      setLocked(process.lockedLegalPriorities ?? []);
      setClassValue(null);
      setClearClass(false);
      setSubjects([]);
      setReplaceSubjects(false);
      onSaved(process);
    } catch (failure) {
      setError(failure instanceof LawApiError && failure.code === 'priority_locked'
        ? 'Esta prioridade é obrigatória enquanto houver vítima menor de 18 anos vinculada ao processo. Desfaça o vínculo antes de removê-la.'
        : failure instanceof LawApiError && failure.code === 'permission_denied'
          ? 'Seu perfil não permite corrigir o cadastro do processo.'
          : 'Não foi possível salvar a correção do cadastro.');
    } finally {
      setSaving(false);
    }
  };

  const currentClass = view.status === 'ready' ? view.process.className : item.className;
  const currentSubjects = view.status === 'ready' ? view.process.subjects : item.subjects;

  return (
    <section aria-label="Cadastro" className="processes-metadata">
      <h3>Cadastro</h3>
      {view.status === 'loading' && <p className="panel-note" role="status">Carregando o cadastro…</p>}
      {view.status === 'failed' && (
        <p className="panel-note" role="alert">Não foi possível carregar prioridades e detalhes do cadastro.</p>
      )}
      <form className="processes-form processes-metadata-form" onSubmit={(event) => void submit(event)}
        aria-label="Corrigir cadastro do processo" style={{ border: 0, padding: 0, maxWidth: 'none' }}>
        <label>Sigilo
          <select aria-label="Sigilo do processo" value={String(level)}
            onChange={(event) => {
              const next = parseSecrecyLevel(event.target.value);
              if (next !== null) setLevel(next as WorkItemConfidentialityLevel);
            }}>
            {secrecyLevels.map((option) => (
              <option key={option.level} value={String(option.level)}>{option.level} · {option.label}</option>
            ))}
          </select>
        </label>
        <div className="processes-field">Classe
          <span className="processes-value">{clearClass ? 'Será limpa ao salvar'
            : classValue ? codeLabel(classValue)
              : (currentClass ?? 'Não informada')}</span>
          <span className="processes-code">
            <input type="text" inputMode="numeric" aria-label="Número da classe na tabela do CNJ"
              placeholder="Número da classe" value={classInput}
              onChange={(event) => setClassInput(event.target.value)} />
            <Button appearance="default" onClick={() => void setClass()}
              isDisabled={!/^\d{1,10}$/.test(classInput.trim())}>Usar número</Button>
            <button type="button" className="panel-link" onClick={() => { setClearClass(true); setClassValue(null); }}>
              Limpar
            </button>
          </span>
        </div>
        <div className="processes-field">Assuntos
          {replaceSubjects ? (
            subjects.length === 0 ? <span className="processes-value">Nenhum (substituição)</span> : (
              <ul className="processes-subjects">
                {subjects.map((entry) => (
                  <li key={entry.code}>
                    <span className="processes-value">{codeLabel(entry)}</span>
                    <button type="button" className="panel-link" aria-label={`Remover assunto ${entry.code}`}
                      onClick={() => setSubjects((current) => current.filter((other) => other.code !== entry.code))}>
                      remover
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <span className="processes-value">
              {currentSubjects.length > 0 ? currentSubjects.join(' · ') : 'Nenhum informado'}
            </span>
          )}
          <span className="processes-code">
            <input type="text" inputMode="numeric" aria-label="Número do assunto na tabela do CNJ"
              placeholder="Número do assunto" value={subjectInput}
              onChange={(event) => setSubjectInput(event.target.value)} />
            <Button appearance="default" onClick={() => void addSubject()}
              isDisabled={!/^\d{1,10}$/.test(subjectInput.trim())}>Adicionar assunto</Button>
            <button type="button" className="panel-link" onClick={() => { setReplaceSubjects(true); setSubjects([]); }}>
              Limpar assuntos
            </button>
          </span>
          <p className="panel-note">Informar um assunto inicia a substituição da lista gravada.</p>
        </div>
        <fieldset className="processes-priority-list">
          <legend>Prioridades legais</legend>
          {LAW_LEGAL_PRIORITY_CODES.map((code) => (
            <label key={code}>
              <input type="checkbox" checked={priorities.includes(code) || locked.includes(code)} disabled={locked.includes(code)}
                onChange={(event) => setPriorities((current) => toggleLegalPriority(current, code, event.target.checked))} />
              {legalPriorityLabels[code]}
              {locked.includes(code) && <span className="panel-note"> (obrigatória: há vítima menor de 18 anos no processo)</span>}
            </label>
          ))}
        </fieldset>
        {error && <p className="panel-note" role="alert">{error}</p>}
        <Button appearance="default" type="submit" isDisabled={saving || view.status === 'loading'}>
          Salvar cadastro
        </Button>
      </form>
    </section>
  );
}
