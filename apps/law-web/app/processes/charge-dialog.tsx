'use client';

import { LAW_CHARGE_CLOSE_REASONS, LAW_CHARGE_CLOSE_REASON_LABELS, LAW_CHARGE_DECREASES, LAW_CHARGE_INCREASES, LAW_CHARGE_INCREASE_LABELS, LAW_CHARGE_STAGES, LAW_CHARGE_STAGE_LABELS, LAW_CHARGE_TERM_REASONS,
  LAW_CHARGE_TERM_REASON_LABELS, LAW_HEINOUSNESS, LAW_HEINOUSNESS_LABELS, LAW_PENALTY_MAX_DAYS, LAW_SENTENCE_KINDS, LAW_SENTENCE_KIND_LABELS, LAW_SENTENCE_REGIMES, LAW_SENTENCE_REGIME_LABELS, lawPenaltyDays,
  lawPenaltyParts, type LawCharge, type LawChargeInput, type LawPenalProvision, type LawPenalProvisionList } from '@fokus/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { todayInCourt } from '../../lib/dates';
import { lawQuery } from '../../lib/law-query';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { coherent, emptyCharge, inputOf, isConvicted, penaltyLine } from './prescription-model';
import { Modal } from './process-people-block';

type Change = (patch: Partial<LawChargeInput>) => void;
type Coded<T extends string> = { label: string; value: T | null; codes: readonly T[]; names: Readonly<Record<T, string>>; empty: string; onChange: (value: T | null) => void; required?: boolean };
function Choice<T extends string>({ label, value, codes, names, empty, onChange, required }: Coded<T>) {
  return <label>{label}<select required={required} value={value ?? ''} onChange={(event) => onChange((event.target.value || null) as T | null)}>
    <option value="">{empty}</option>{codes.map((code) => <option key={code} value={code}>{names[code]}</option>)}</select></label>;
}

/** Imputação do réu: o crime vem do catálogo e o que não se aplica pode ficar em branco. A API confere a ordem das datas. */
export function ChargeDialog({ fullName, charge, saving, error, onSubmit, onClose }: {
  fullName: string; charge: LawCharge | null; saving: boolean; error: string | null; onSubmit: (input: LawChargeInput) => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState<LawChargeInput>(() => (charge ? inputOf(charge) : emptyCharge()));
  const change: Change = (patch) => setDraft((current) => ({ ...current, ...patch }));
  const today = todayInCourt();
  const day = (label: string, field: { [K in keyof LawChargeInput]: LawChargeInput[K] extends string | null ? K : never }[keyof LawChargeInput], future = false, required = false) => (
    <label>{label}<input type="date" required={required} max={future ? undefined : today} value={(draft[field] as string | null) ?? ''} onChange={(event) => change({ [field]: event.target.value || null })} /></label>
  );
  const chosen = draft.provisionCode !== null || Boolean(draft.crime?.trim() && draft.device?.trim());
  const convicted = isConvicted(draft);
  const adjusted = draft.pronouncedOn !== null || draft.pronouncementConfirmedOn !== null || draft.termOn !== null || draft.increase !== null || draft.decrease !== null || draft.attempted || draft.heinous !== null || draft.sexualViolenceAgainstWoman || draft.imprescriptible
    || (draft.provisionCode !== null && draft.manualMaxDays !== null);
  // A seção só abre sozinha ao entrar; depois, quem usa decide. Campo recusado dentro de uma fechada a abre, para o aviso do navegador aparecer.
  const [adjusting, setAdjusting] = useState(adjusted);
  const [sentencing, setSentencing] = useState(draft.sentenceKind !== null);
  const submit = (event: FormEvent) => { event.preventDefault(); if (chosen && !saving) onSubmit(coherent(draft)); };

  return (
    <Modal title={charge ? 'Alterar imputação' : 'Nova imputação'} wide onClose={onClose}>
      <form className="pd-modal-form pd-charge-form" aria-label="Imputação" onSubmit={submit}>
        <p className="pd-current">{fullName}</p>
        <CrimeField draft={draft} change={change} />
        <Group title="Fato e denúncia">
          {day('Data do fato', 'factOn')}
          {day('Recebimento da denúncia', 'receivedOn')}
          <Choice label="Fase do processo" value={draft.stage} codes={LAW_CHARGE_STAGES} names={LAW_CHARGE_STAGE_LABELS} empty="Não informada" onChange={(stage) => change({ stage })} />
          {day('Previsão da sentença', 'expectedSentenceOn', true)}
        </Group>
        <details open={adjusting} onToggle={(event) => setAdjusting(event.currentTarget.open)} onInvalidCapture={() => setAdjusting(true)}>
          <summary>Ajustes da pena e do prazo</summary>
          <div className="pd-charge-grid">
            <Choice label="Hediondez" value={draft.heinous} codes={LAW_HEINOUSNESS} names={LAW_HEINOUSNESS_LABELS} empty="Conforme o catálogo" onChange={(heinous) => change({ heinous })} />
            <Choice label="Causa de aumento (a maior)" value={draft.increase} codes={LAW_CHARGE_INCREASES} names={LAW_CHARGE_INCREASE_LABELS} empty="Nenhuma" onChange={(increase) => change({ increase })} />
            <Choice label="Causa de diminuição (a menor)" value={draft.decrease} codes={LAW_CHARGE_DECREASES} names={LAW_CHARGE_INCREASE_LABELS} empty="Nenhuma" onChange={(decrease) => change({ decrease })} />
            <Check label="Tentativa" checked={draft.attempted} onChange={(attempted) => change({ attempted })} />
            <Check label="Violência sexual contra a mulher" checked={draft.sexualViolenceAgainstWoman} onChange={(sexualViolenceAgainstWoman) => change({ sexualViolenceAgainstWoman })} />
            <Check label="Crime imprescritível" checked={draft.imprescriptible} onChange={(imprescriptible) => change({ imprescriptible })} />
            <Choice label="Contar de outra data, porque" value={draft.termReason} codes={LAW_CHARGE_TERM_REASONS} names={LAW_CHARGE_TERM_REASON_LABELS} empty="Conta da data do fato" onChange={(termReason) => change({ termReason })} />
            {draft.termReason && day('Termo inicial', 'termOn', false, true)}
            {day('Pronúncia (júri)', 'pronouncedOn')}
            {day('Confirmação da pronúncia', 'pronouncementConfirmedOn')}
          </div>
          {draft.provisionCode !== null && <PenaltyField legend="Pena máxima, se for diferente da do catálogo" value={draft.manualMaxDays} onChange={(manualMaxDays) => change({ manualMaxDays })} />}
          <p className="pd-help">O sistema já soma aumento e tentativa pela maior pena possível, como pede o cálculo da prescrição. Não some a continuidade delitiva nem o concurso de crimes.</p>
        </details>
        <details open={sentencing} onToggle={(event) => setSentencing(event.currentTarget.open)} onInvalidCapture={() => setSentencing(true)}>
          <summary>Sentença</summary>
          <div className="pd-charge-grid">
            <Choice label="Tipo" value={draft.sentenceKind} codes={LAW_SENTENCE_KINDS} names={LAW_SENTENCE_KIND_LABELS} empty="Ainda não há sentença" onChange={(sentenceKind) => change({ sentenceKind })} />
            {draft.sentenceKind && <>{day('Data da sentença', 'sentenceOn', false, true)}{day('Publicação da sentença', 'sentencePublishedOn')}{day('Acórdão que condenou ou confirmou', 'appealDecisionOn')}</>}
            {convicted && <>
              <Check label="Só pena de multa" checked={draft.fineOnly} onChange={(fineOnly) => change({ fineOnly })} />
              {!draft.fineOnly && <Choice label="Regime inicial" value={draft.regime} codes={LAW_SENTENCE_REGIMES} names={LAW_SENTENCE_REGIME_LABELS} empty="Não informado" onChange={(regime) => change({ regime })} />}
              <NumberField label="Dias-multa" value={draft.fineDays} max={40000} onChange={(fineDays) => change({ fineDays })} />
              {draft.fineDays !== null && <FractionField draft={draft} change={change} />}
              {day('Trânsito para a acusação', 'finalForProsecutionOn')}
            </>}
            {draft.sentenceKind && day('Trânsito em julgado', 'finalOn')}
          </div>
          {convicted && !draft.fineOnly && <PenaltyField legend="Pena aplicada, sem o acréscimo da continuidade" value={draft.appliedDays} onChange={(appliedDays) => change({ appliedDays })} />}
        </details>
        {charge && <Choice label="Situação" value={draft.closeReason} codes={LAW_CHARGE_CLOSE_REASONS} names={LAW_CHARGE_CLOSE_REASON_LABELS} empty="Acompanhar a prescrição" onChange={(closeReason) => change({ closeReason })} />}
        {error && <p className="pd-error" role="alert">{error}</p>}
        <div className="pd-modal-actions">
          <button type="button" className="fs-btn act-cancel" disabled={saving} onClick={onClose}>Cancelar</button>
          <button type="submit" className="fs-btn act-confirm" disabled={!chosen || saving}>Salvar</button>
        </div>
      </form>
    </Modal>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <fieldset><legend>{title}</legend><div className="pd-charge-grid">{children}</div></fieldset>;
}
function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="pd-check"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />{label}</label>;
}
const wholeOf = (value: string) => (/^\d{1,5}$/.test(value) ? Number(value) : null);
function NumberField({ label, value, max, onChange }: { label: string; value: number | null; max: number; onChange: (value: number | null) => void }) {
  return <label>{label}<input type="number" inputMode="numeric" min={1} max={max} step={1} value={value ?? ''} onChange={(event) => onChange(wholeOf(event.target.value))} /></label>;
}

/** Fração do salário mínimo por dia-multa, do mínimo legal ao máximo, sem valor escolhido de antemão. */
function FractionField({ draft, change }: { draft: LawChargeInput; change: Change }) {
  const value = draft.fineNumerator && draft.fineDenominator ? `${draft.fineNumerator}/${draft.fineDenominator}` : '';
  const common = ['1/30', '1/20', '1/15', '1/10', '1/5', '1/3', '1/2', '1/1', '2/1', '3/1', '4/1', '5/1'];
  const name = (item: string) => { const [top, bottom] = item.split('/'); return bottom === '1' ? `${top} ${top === '1' ? 'salário mínimo' : 'salários mínimos'}` : `${item} do salário mínimo`; };
  return <label>Valor do dia-multa<select required value={value} onChange={(event) => { const [top, bottom] = event.target.value.split('/').map(Number); change({ fineNumerator: top || null, fineDenominator: bottom || null }); }}>
    <option value="">Escolha a fração</option>{(value && !common.includes(value) ? [value, ...common] : common).map((item) => <option key={item} value={item}>{name(item)}</option>)}</select></label>;
}

function PenaltyField({ legend, value, onChange }: { legend: string; value: number | null; onChange: (value: number | null) => void }) {
  const [parts, setParts] = useState(() => { const { years, months, days } = lawPenaltyParts(value ?? 0); return value === null ? { years: '', months: '', days: '' } : { years: String(years), months: String(months), days: String(days) }; });
  const type = (field: keyof typeof parts, text: string) => {
    const next = { ...parts, [field]: text };
    setParts(next);
    const total = lawPenaltyDays({ years: Number(next.years) || 0, months: Number(next.months) || 0, days: Number(next.days) || 0 });
    onChange(total > 0 ? Math.min(total, LAW_PENALTY_MAX_DAYS) : null);
  };
  return (
    <fieldset><legend>{legend}</legend>
      <div className="pd-charge-penalty">
        {([['years', 'Anos', 40], ['months', 'Meses', 11], ['days', 'Dias', 29]] as const).map(([field, label, max]) => (
          <label key={field}>{label}<input type="number" inputMode="numeric" min={0} max={max} step={1} value={parts[field]} onChange={(event) => type(field, event.target.value)} /></label>
        ))}
      </div>
    </fieldset>
  );
}

/** Busca única por nome, artigo ou lei, ou a lei inteira, dispositivo a dispositivo. Fora do catálogo, a unidade digita o crime e a pena. */
function CrimeField({ draft, change }: { draft: LawChargeInput; change: Change }) {
  const [search, setSearch] = useState('');
  const [law, setLaw] = useState('');
  const [manual, setManual] = useState(draft.provisionCode === null && draft.crime !== null);
  const [picked, setPicked] = useState<LawPenalProvision | null>(null);
  const term = useDebouncedValue(search.trim(), 250);
  const query = useQuery({ ...lawQuery<LawPenalProvisionList>(`/penal-provisions?${law ? `law=${law}` : `q=${encodeURIComponent(term)}`}`), enabled: !manual, placeholderData: keepPreviousData });
  const saved = useQuery({ ...lawQuery<LawPenalProvisionList>(`/penal-provisions?law=${draft.provisionCode?.split('-')[0] ?? ''}`), enabled: draft.provisionCode !== null && picked === null });
  const provision = draft.provisionCode === null ? null : picked ?? saved.data?.provisions.find((item) => item.code === draft.provisionCode) ?? null;
  const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const listed = (query.data?.provisions ?? []).filter((item) => !law || !term || plain(`${item.device} ${item.name}`).includes(plain(term)));
  const custom = law ? [] : query.data?.custom ?? [];
  const searching = !law && term.length === 0 ? false : !query.isPending;

  if (draft.provisionCode !== null) {
    return (
      <div className="pd-charge-picked">
        <div><strong>{provision?.name ?? 'Carregando o crime…'}</strong>{provision && <span>{provision.law}, {provision.device}</span>}</div>
        <button type="button" className="fs-btn act-edit act-sm" onClick={() => { setPicked(null); setSearch(''); change({ provisionCode: null, manualMaxDays: null }); }}>Trocar crime</button>
        {provision && <p className="pd-help">{penaltyLine(provision, draft.factOn)} {provision.note}</p>}
      </div>
    );
  }
  if (manual) {
    return (
      <>
        <div className="pd-charge-grid">
          <label>Crime<input type="text" required autoFocus maxLength={160} value={draft.crime ?? ''} onChange={(event) => change({ crime: event.target.value })} /></label>
          <label>Lei e artigo<input type="text" required maxLength={160} value={draft.device ?? ''} onChange={(event) => change({ device: event.target.value })} /></label>
        </div>
        <PenaltyField legend="Pena máxima na data do fato" value={draft.manualMaxDays} onChange={(manualMaxDays) => change({ manualMaxDays })} />
        <button type="button" className="pd-link" onClick={() => { setManual(false); change({ crime: null, device: null, manualMaxDays: null }); }}>Procurar no catálogo</button>
      </>
    );
  }
  return (
    <>
      <div className="pd-charge-grid">
        <label>Buscar crime<input type="search" autoFocus value={search} placeholder="Roubo, 157, tráfico, 11.343…" onChange={(event) => setSearch(event.target.value)} /></label>
        <label>Lei<select value={law} onChange={(event) => setLaw(event.target.value)}><option value="">Todas as leis</option>{query.data?.laws.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label>
      </div>
      {searching && (listed.length > 0 || custom.length > 0) && (
        <ul className="pd-results pd-charge-results" aria-label="Crimes encontrados">
          {listed.map((item) => <li key={item.code}><button type="button" onClick={() => { setPicked(item); change({ provisionCode: item.code, crime: null, device: null, manualMaxDays: null }); }}><strong>{item.name}</strong><span>{law ? item.device : `${item.law}, ${item.device}`}</span></button></li>)}
          {custom.map((item) => <li key={`${item.crime}-${item.device}-${item.maxDays}`}><button type="button" onClick={() => { setManual(true); change({ crime: item.crime, device: item.device, manualMaxDays: item.maxDays }); }}><strong>{item.crime}</strong><span>{item.device} · digitado pela unidade</span></button></li>)}
        </ul>
      )}
      {searching && listed.length === 0 && custom.length === 0 && <p className="pd-help" role="status">{query.isError ? 'Não foi possível consultar o catálogo.' : 'Nada no catálogo com esses termos.'}</p>}
      <button type="button" className="pd-link" onClick={() => setManual(true)}>Informar outro crime</button>
    </>
  );
}
