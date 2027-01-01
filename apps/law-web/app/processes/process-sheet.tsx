'use client';

import { tipProps } from '../hint-layer';
import {
  LAW_COMPETENCES,
  LAW_PROCESS_UNIT_SITUATIONS,
  lawRecessHasExceptions,
  lawRecessReason,
  type LawCompetenceCode,
  type LawLegalPriorityCode,
  type LawProcess,
  type LawProcessListItem,
  type LawRecessReason,
  type WorkItemConfidentialityLevel,
} from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useState, type FormEvent, type ReactNode } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { fetchLaw, getLawQueryClient, invalidateLaw, lawQuery, lawQueryKey } from '../../lib/law-query';
import { activeCompetences, useUnitCompetences } from '../../lib/unit-competences';
import { legalPriorityLabels, lockedPriorityReasons, offeredLegalPriorities } from './legal-priorities';
import { parseSecrecyLevel, plainDate, secrecyLabel, secrecyLevels, sourceNames } from './labels';
import { cnjOrigin } from './cnj-origin';
import { codeLabel, type NamedCode } from './metadata-model';

// Chega depois da ficha, com os próprios estilos: não pesa no CSS inicial da página do processo.
const PrescriptionRow = dynamic(() => import('./prescription-row').then((row) => row.PrescriptionRow), { ssr: false });
const CustodySignalRow = dynamic(() => import('./custody-signal-row').then((row) => row.CustodySignalRow), { ssr: false });
const IdleRow = dynamic(() => import('./idle-row').then((row) => row.IdleRow), { ssr: false });

type Field = 'level' | 'situation' | 'class' | 'subjects' | 'priorities' | 'competence' | 'recess';
type ManualSituation = NonNullable<LawProcessListItem['situation']>;
type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; process: LawProcess };

const fieldNames: Record<Field, string> = {
  level: 'Sigilo', situation: 'Situação', class: 'Classe', subjects: 'Assuntos', priorities: 'Prioridades', competence: 'Competência', recess: 'Prazos no recesso',
};
const recessTexts: Record<LawRecessReason, string> = {
  detained: 'Correm: há réu preso', domestic_violence: 'Correm: Lei Maria da Penha', court_order: 'Correm por decisão do juiz',
};
const CODE = /^\d{1,10}$/;
const units = LAW_PROCESS_UNIT_SITUATIONS as readonly string[];

async function resolveCode(kind: 'class' | 'subject', code: number): Promise<NamedCode> {
  try {
    // As tabelas do CNJ mudam raramente: o mesmo número digitado de novo vem do cache.
    const found = await fetchLaw<{ name: string }>(`/cnj-tables/${kind}/${code}`);
    return { code, name: found.name };
  } catch {
    return { code, name: null };
  }
}

function failureText(failure: unknown): string {
  if (failure instanceof LawApiError && failure.code === 'priority_locked') {
    return 'Há prioridade obrigatória neste processo, pela idade da vítima ou pela situação do réu. Atualize a página.';
  }
  if (failure instanceof LawApiError && failure.code === 'priority_automatic') return 'Preso em outro processo só entra pela situação do réu, na aba Pessoas.';
  if (failure instanceof LawApiError && failure.code === 'competence_not_active') return 'A unidade não usa mais esta competência. Atualize a página e escolha outra.';
  if (failure instanceof LawApiError && failure.code === 'priority_not_offered') return 'Esta prioridade não se aplica à competência do processo.';
  if (failure instanceof LawApiError && failure.code === 'permission_denied') return 'Seu perfil não permite alterar o cadastro do processo.';
  return 'Não foi possível salvar. Nada foi alterado.';
}

function PencilIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M11.3 1.7a1.6 1.6 0 0 1 2.3 0l.7.7a1.6 1.6 0 0 1 0 2.3L5.6 13.4 2 14l.6-3.6 8.7-8.7Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

/** Etiqueta (6px) que nunca quebra a linha; com `onRemove`, ganha o × para tirar da lista em edição. */
function Chip({ children, onRemove, removeLabel, note }: { children: ReactNode; onRemove?: () => void; removeLabel?: string; note?: string }) {
  return (
    <span className="pd-chip" {...tipProps(note)}>
      {children}
      {onRemove && <button type="button" className="pd-chip-x" aria-label={removeLabel} onClick={onRemove}>×</button>}
    </span>
  );
}

/**
 * Aba Dados do card do processo: ficha de leitura, uma linha por informação, com edição por campo.
 * O lápis aparece ao passar o mouse pela linha; os textos de ajuda só aparecem durante a edição.
 */
export function ProcessSheet({
  item, canCreate, onMetadataSaved, onSituationSaved, onOpenPeople,
}: {
  item: LawProcessListItem;
  canCreate: boolean;
  onMetadataSaved: (process: LawProcess) => void;
  onSituationSaved: (situation: ManualSituation | null) => void;
  onOpenPeople: () => void;
}) {
  const [editing, setEditing] = useState<Field | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Rascunhos da edição aberta; cada um vale só para o seu campo.
  const [level, setLevel] = useState<WorkItemConfidentialityLevel>(item.confidentialityLevel);
  const [situation, setSituation] = useState('');
  const [classInput, setClassInput] = useState('');
  const [classValue, setClassValue] = useState<NamedCode | null>(null);
  const [clearClass, setClearClass] = useState(false);
  const [subjects, setSubjects] = useState<NamedCode[]>([]);
  const [subjectInput, setSubjectInput] = useState('');
  const [priorities, setPriorities] = useState<LawLegalPriorityCode[]>([]);
  const [priorityChoice, setPriorityChoice] = useState('');
  const [competence, setCompetence] = useState('');
  const [runsInRecess, setRunsInRecess] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const processPath = `/processes/${encodeURIComponent(item.cnj)}`;
  const detail = useQuery(lawQuery<LawProcess>(processPath));
  const view: View = detail.data ? { status: 'ready', process: detail.data } : detail.isError ? { status: 'failed' } : { status: 'loading' };

  const process = view.status === 'ready' ? view.process : null;
  const locked = process?.lockedLegalPriorities ?? [];
  const storedPriorities = process?.legalPriorities.map((priority) => priority.code) ?? [];
  const storedSubjects: NamedCode[] = (process?.subjects ?? item.subjects).map((name, index) => ({
    code: process?.subjectCodes?.[index] ?? null, name,
  })) as NamedCode[];
  const storedSituation = item.situation?.origin === 'manual' ? item.situation.text : '';
  const legacySituation = storedSituation !== '' && !units.includes(storedSituation) ? storedSituation : null;
  const datajudSuggestion = item.situation?.origin === 'datajud' && units.includes(item.situation.text) ? item.situation : null;

  const unit = useUnitCompetences();
  const activeCodes = activeCompetences(unit);
  const storedCompetence = process ? process.competence : item.competence;
  const competenceLabel = (code: LawCompetenceCode) => LAW_COMPETENCES.find((entry) => entry.code === code)?.label ?? code;
  const offeredPriorities = offeredLegalPriorities(storedCompetence, activeCodes);
  // Com uma só competência em uso, e sendo ela a do processo, não há o que perguntar nem mostrar.
  const showsCompetence = activeCodes !== undefined && storedCompetence !== undefined
    && (activeCodes.length > 1 || (storedCompetence === null ? activeCodes.length > 0 : !activeCodes.includes(storedCompetence)));

  // O recesso só suspende com exceções no processo criminal (CPP, art. 798-A); no cível, não há o que marcar.
  const showsRecess = process?.deadlinesRunInRecess !== undefined && lawRecessHasExceptions(storedCompetence);
  const recess = process ? lawRecessReason({ ...process, legalPriorities: storedPriorities }) : null;

  function open(field: Field) {
    setError(null);
    setEditing(field);
    if (field === 'level') setLevel(process?.confidentialityLevel ?? item.confidentialityLevel);
    if (field === 'situation') {
      const suggested = item.situation?.origin === 'datajud' && units.includes(item.situation.text) ? item.situation.text : '';
      setSituation(storedSituation || suggested);
    }
    if (field === 'class') { setClassInput(''); setClassValue(null); setClearClass(false); }
    if (field === 'subjects') { setSubjects(storedSubjects); setSubjectInput(''); }
    if (field === 'competence') setCompetence(storedCompetence ?? '');
    if (field === 'recess') setRunsInRecess(process?.deadlinesRunInRecess ?? false);
    if (field === 'priorities') { setPriorities([...new Set([...storedPriorities, ...locked])]); setPriorityChoice(''); }
  }
  const cancel = () => { setEditing(null); setError(null); };

  async function patch(body: Record<string, unknown>) {
    const response = await lawSend('PATCH', `/processes/${encodeURIComponent(item.cnj)}`, body);
    const saved = await response.json() as LawProcess;
    // A resposta da gravação já é o processo atualizado: vai direto para o cache.
    getLawQueryClient().setQueryData(lawQueryKey(processPath), saved);
    onMetadataSaved(saved);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !editing) return;
    setSaving(true);
    setError(null);
    try {
      if (editing === 'level') await patch({ confidentialityLevel: level });
      if (editing === 'class') {
        if (clearClass) await patch({ classCode: null });
        else if (classValue) await patch({ classCode: classValue.code });
        // A classe dá nome aos papéis: a aba Pessoas é relida.
        void invalidateLaw(`${processPath}/people`);
      }
      if (editing === 'subjects') {
        await patch({ subjectCodes: subjects.flatMap((entry) => (entry.code === null ? [] : [entry.code])) });
      }
      if (editing === 'priorities') await patch({ legalPriorities: [...new Set([...priorities, ...locked])] });
      if (editing === 'competence') await patch({ competence });
      if (editing === 'recess') await patch({ deadlinesRunInRecess: runsInRecess });
      if (editing === 'situation') {
        const text = situation.trim();
        await lawSend('PUT', `/processes/${encodeURIComponent(item.cnj)}/situation`, { text, origin: 'manual' });
        onSituationSaved(text ? { text, movement: null, date: null, origin: 'manual' } : null);
      }
      setEditing(null);
    } catch (failure) {
      setError(failureText(failure));
    } finally {
      setSaving(false);
    }
  }

  /** Aceita a sugestão do DataJud como situação da unidade (REI-851). */
  async function acceptDatajudSuggestion() {
    if (!datajudSuggestion || confirming || saving) return;
    setConfirming(true);
    setConfirmError(null);
    try {
      await lawSend('PUT', `/processes/${encodeURIComponent(item.cnj)}/situation`, {
        text: datajudSuggestion.text, origin: 'datajud',
      });
      onSituationSaved({ text: datajudSuggestion.text, movement: null, date: null, origin: 'manual' });
    } catch (failure) {
      setConfirmError(failureText(failure));
    } finally {
      setConfirming(false);
    }
  }

  async function applyClassNumber() {
    if (!CODE.test(classInput.trim())) return;
    setClassValue(await resolveCode('class', Number(classInput)));
    setClearClass(false);
    setClassInput('');
  }
  async function addSubject() {
    const code = Number(subjectInput);
    if (!CODE.test(subjectInput.trim()) || subjects.some((entry) => entry.code === code)) return;
    const named = await resolveCode('subject', code);
    setSubjects((current) => (current.some((entry) => entry.code === code) ? current : [...current, named]));
    setSubjectInput('');
  }

  const classText = process?.className ?? item.className;
  const levelValue = process?.confidentialityLevel ?? item.confidentialityLevel;

  const readValue: Record<Field, ReactNode> = {
    level: `${levelValue} · ${secrecyLabel(levelValue)}`,
    situation: item.situation ? (
      <span className="pd-inline">
        {item.situation.text}
        {item.situation.origin === 'datajud' && <span className="pd-chip pd-chip--source">{sourceNames.datajud}</span>}
      </span>
    ) : <span className="pd-empty">Sem situação</span>,
    class: classText ?? <span className="pd-empty">Não informada</span>,
    competence: storedCompetence ? competenceLabel(storedCompetence) : <span className="pd-empty">A definir</span>,
    recess: recess === null ? 'Ficam suspensos' : recessTexts[recess],
    subjects: storedSubjects.length > 0 ? storedSubjects.map((entry) => entry.name).join(' · ') : <span className="pd-empty">Nenhum</span>,
    priorities: view.status === 'loading' ? <span className="pd-empty">Carregando…</span>
      : view.status === 'failed' ? <span className="pd-empty">Não foi possível carregar</span>
        : storedPriorities.length > 0 ? (
          <>
            <span className="pd-chips">{storedPriorities.map((code) => <Chip key={code}>{legalPriorityLabels[code]}</Chip>)}</span>
            {storedPriorities.includes('detained_defendant') && !locked.includes('detained_defendant') && <span className="pd-help">Réu preso foi marcado à mão. Identifique quem está preso na aba Pessoas.</span>}
          </>
        ) : <span className="pd-empty">Nenhuma</span>,
  };

  function editor(field: Field): ReactNode {
    const actions = (
      <div className="pd-actions">
        <button type="submit" className="fs-btn act-confirm" disabled={saving
          || (field === 'class' && !clearClass && !classValue) || (field === 'competence' && !competence)}>Salvar</button>
        <button type="button" className="fs-btn act-cancel" onClick={cancel}>Cancelar</button>
      </div>
    );
    const body: Record<Field, ReactNode> = {
      level: (
        <select aria-label="Sigilo do processo" value={String(level)}
          onChange={(event) => { const next = parseSecrecyLevel(event.target.value); if (next !== null) setLevel(next as WorkItemConfidentialityLevel); }}>
          {secrecyLevels.map((option) => <option key={option.level} value={String(option.level)}>{option.level} · {option.label}</option>)}
        </select>
      ),
      situation: (
        <>
          <select aria-label="Situação da unidade" value={situation} onChange={(event) => setSituation(event.target.value)}>
            <option value="">Sem situação</option>
            {legacySituation && <option value={legacySituation}>{legacySituation} (valor anterior)</option>}
            {LAW_PROCESS_UNIT_SITUATIONS.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
          {item.situation?.origin === 'datajud' && item.situation.movement && (
            <p className="pd-help">Último andamento no DataJud: {item.situation.date ? `${plainDate(item.situation.date)} · ` : ''}{item.situation.movement}</p>
          )}
          <p className="pd-help">A unidade define a situação do processo. O andamento do DataJud continua nas consultas externas.</p>
        </>
      ),
      class: (
        <>
          <p className="pd-current">{clearClass ? 'Será limpa ao salvar' : classValue ? codeLabel(classValue) : (classText ?? 'Não informada')}</p>
          <div className="pd-line">
            <input type="text" inputMode="numeric" aria-label="Número da classe na tabela do CNJ" placeholder="Número da classe"
              value={classInput} onChange={(event) => setClassInput(event.target.value)} />
            <button type="button" className="fs-btn act-mark" disabled={!CODE.test(classInput.trim())} onClick={() => void applyClassNumber()}>Usar número</button>
            {classText && <button type="button" className="fs-btn act-clear act-sm pd-link" onClick={() => { setClearClass(true); setClassValue(null); }}>Limpar</button>}
          </div>
        </>
      ),
      competence: (
        <>
          <select aria-label="Competência do processo" value={competence} onChange={(event) => setCompetence(event.target.value)}>
            <option value="" disabled>Escolha a competência</option>
            {storedCompetence && !activeCodes?.includes(storedCompetence) && <option value={storedCompetence}>{competenceLabel(storedCompetence)} (fora de uso na unidade)</option>}
            {activeCodes?.map((code) => <option key={code} value={code}>{competenceLabel(code)}</option>)}
          </select>
          <p className="pd-help">Trocar a competência não altera as expedições, as pessoas nem as imputações que o processo já tem.</p>
        </>
      ),
      recess: (
        <>
          <label className="pd-line"><input type="checkbox" checked={runsInRecess} onChange={(event) => setRunsInRecess(event.target.checked)} /> Correm por decisão do juiz</label>
          <p className="pd-help">Marque se o juiz declarou a medida urgente (CPP, art. 798-A, III). Com réu preso ou na Lei Maria da Penha, os prazos já correm no recesso, sem esta marca.</p>
        </>
      ),
      subjects: (
        <>
          {subjects.length > 0 ? (
            <span className="pd-chips">
              {subjects.map((entry, index) => (
                <Chip key={`${entry.code ?? 'n'}-${index}`} removeLabel={`Remover assunto ${entry.name ?? entry.code}`}
                  onRemove={() => setSubjects((current) => current.filter((_, other) => other !== index))}>
                  {codeLabel(entry)}
                </Chip>
              ))}
            </span>
          ) : <p className="pd-current">Nenhum assunto</p>}
          <div className="pd-line">
            <input type="text" inputMode="numeric" aria-label="Número do assunto na tabela do CNJ" placeholder="Número do assunto"
              value={subjectInput} onChange={(event) => setSubjectInput(event.target.value)} />
            <button type="button" className="fs-btn act-add" disabled={!CODE.test(subjectInput.trim())} onClick={() => void addSubject()}>Adicionar assunto</button>
          </div>
          <p className="pd-help">Informar um assunto inicia a substituição da lista gravada.</p>
          {subjects.some((entry) => entry.code === null) && (
            <p className="pd-help">Assuntos sem número da tabela do CNJ saem da lista ao salvar.</p>
          )}
        </>
      ),
      priorities: (
        <>
          {priorities.length > 0 && (
            <span className="pd-chips">
              {priorities.map((code) => (
                <Chip key={code} note={locked.includes(code) ? lockedPriorityReasons[code] : undefined}
                  removeLabel={`Remover prioridade ${legalPriorityLabels[code]}`}
                  onRemove={locked.includes(code) ? undefined : () => setPriorities((current) => current.filter((other) => other !== code))}>
                  {legalPriorityLabels[code]}
                </Chip>
              ))}
            </span>
          )}
          {offeredPriorities.some((code) => !priorities.includes(code)) && (
            <div className="pd-line">
              <select aria-label="Prioridade legal" value={priorityChoice} onChange={(event) => setPriorityChoice(event.target.value)}>
                <option value="">Escolha a prioridade</option>
                {offeredPriorities.filter((code) => !priorities.includes(code)).map((code) => (
                  <option key={code} value={code}>{legalPriorityLabels[code]}</option>
                ))}
              </select>
              <button type="button" className="fs-btn act-add" disabled={priorityChoice === ''}
                onClick={() => { setPriorities((current) => [...current, priorityChoice as LawLegalPriorityCode]); setPriorityChoice(''); }}>
                Adicionar
              </button>
            </div>
          )}
          {locked.includes('child_or_adolescent') && <p className="pd-help">Criança/adolescente é obrigatória enquanto houver vítima menor de 18 anos no processo.</p>}
          {locked.some((code) => code !== 'child_or_adolescent') && <p className="pd-help">As prioridades de réu preso seguem a situação de cada réu, na aba Pessoas.</p>}
        </>
      ),
    };
    return (
      <form className="pd-edit" aria-label={`Alterar ${fieldNames[field].toLowerCase()}`} onSubmit={(event) => void submit(event)}>
        {body[field]}
        {error && <p className="pd-error" role="alert">{error}</p>}
        {actions}
      </form>
    );
  }

  // Ordem pedida por Jorge (28/12/2026): o que vem do próprio número, o cadastro e, por fim, onde e como o processo está.
  const origin = cnjOrigin(item.cnj);
  const readOnly = (label: string, value: ReactNode) => (
    <div key={label} className="pd-row"><dt>{label}</dt><dd><span className="pd-value">{value}</span></dd></div>
  );
  const editable = canCreate && view.status === 'ready';
  const row = (field: Field) => (
    <div key={field} className={`pd-row${editing === field ? ' is-editing' : ''}${editable ? ' is-editable' : ''}`}>
      <dt>{fieldNames[field]}</dt>
      <dd>
        {editing === field ? editor(field) : (
          <>
            <span className="pd-value">{readValue[field]}</span>
            {editable && editing === null && (
              <button type="button" className="pd-pencil" aria-label={`Editar ${fieldNames[field].toLowerCase()}`} onClick={() => open(field)}>
                <PencilIcon />
              </button>
            )}
          </>
        )}
      </dd>
    </div>
  );
  return (
    <section aria-label="Cadastro" className="pd-sheet-section">
      {view.status === 'failed' && <p className="panel-note" role="alert">Não foi possível carregar prioridades e detalhes do cadastro.</p>}
      {editable && datajudSuggestion && editing !== 'situation' && (
        <div className="panel-consultations" role="status">
          <p className="pd-current">
            Situação sugerida pelo {sourceNames.datajud}: <strong>{datajudSuggestion.text}</strong>
            {datajudSuggestion.movement && (
              <> ({datajudSuggestion.date ? `${plainDate(datajudSuggestion.date)} · ` : ''}{datajudSuggestion.movement})</>
            )}
            . Aceite para gravar na unidade ou mantenha a escolha manual.
          </p>
          <div className="pd-actions">
            <button type="button" className="fs-btn act-confirm" disabled={confirming} onClick={() => void acceptDatajudSuggestion()}>
              Aceitar
            </button>
            <button type="button" className="fs-btn act-cancel" disabled={confirming} onClick={() => open('situation')}>
              Manter manual
            </button>
          </div>
          {confirmError && <p className="pd-error" role="alert">{confirmError}</p>}
        </div>
      )}
      <dl className="pd-sheet">
        {origin && [readOnly('Segmento', origin.segment), readOnly('Tribunal', origin.court), readOnly('Comarca de origem', origin.origin)]}
        {row('class')}
        {showsCompetence && row('competence')}
        {(['subjects', 'level', 'priorities'] as const).map(row)}
        {showsRecess && row('recess')}
        {readOnly('Setor ativo', item.sector?.name ?? <span className="pd-empty">Não informado</span>)}
        {row('situation')}
        {item.custodySignal && <CustodySignalRow item={item} canEdit={canCreate} onOpenPeople={onOpenPeople} />}
        <PrescriptionRow item={item} />
        <IdleRow item={item} canEdit={editable && editing === null} pencil={<PencilIcon />} />
      </dl>
    </section>
  );
}
