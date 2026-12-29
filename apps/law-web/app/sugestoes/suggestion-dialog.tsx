'use client';

import {
  LAW_SUGGESTION_KIND_LABELS, LAW_SUGGESTION_KINDS, LAW_SUGGESTION_MODULE_LABELS, LAW_SUGGESTION_MODULES, lawSensitiveText, lawSuggestionStatusLabel,
  type LawSuggestion, type LawSuggestionKind, type LawSuggestionPage,
} from '@fokus/contracts';
import { Button, Dialog, Field, useConfirm } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { lawSend } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { failureText, lastScreen, listPath } from './suggestions-model';

const HINTS: Readonly<Record<LawSuggestionKind, string>> = {
  problema: 'O que você fez, o que esperava e o que aconteceu.', melhoria: 'O que já existe e como ficaria melhor no seu dia a dia.', funcionalidade: 'O que falta e que trabalho isso resolveria.',
};
const RELEASE = process.env.NEXT_PUBLIC_LAW_RELEASE ?? '';

export function SuggestionDialog({ onClose, onSent }: { onClose: () => void; onSent: (code: string) => void }) {
  const confirm = useConfirm();
  // Um identificador por formulário: se a resposta se perder, enviar de novo não cria outra sugestão.
  const [requestId] = useState(() => crypto.randomUUID());
  const [screen] = useState(lastScreen);
  const [fields, setFields] = useState({ kind: 'melhoria' as LawSuggestionKind, module: '', title: '', text: '' });
  const [checked, setChecked] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const set = (changes: Partial<typeof fields>) => setFields((current) => ({ ...current, ...changes }));

  const typed = useDebouncedValue(fields.title.trim(), 500);
  const searching = typed.length >= 5 && !lawSensitiveText(typed);
  const found = useQuery({ ...lawQuery<LawSuggestionPage>(listPath({ view: 'todas', kind: '', status: '', search: typed, page: 1 })), enabled: searching });
  // Sem título, o endereço é o da própria lista, já em cache: as "parecidas" seriam todas.
  const similar = searching ? found.data?.items.slice(0, 3) ?? [] : [];

  const problemOf = (value: string, minimum: number, short: string) => {
    const secret = lawSensitiveText(value);
    if (secret) return `Retire o ${secret}: ele não pode sair da unidade.`;
    return checked && value.trim().length < minimum ? short : undefined;
  };
  const errors = {
    module: checked && !fields.module ? 'Escolha onde isso acontece.' : undefined,
    title: problemOf(fields.title, 5, 'Escreva um título com ao menos 5 letras.'),
    text: problemOf(fields.text, 10, 'Conte um pouco mais, com ao menos 10 letras.'),
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (!fields.module || fields.title.trim().length < 5 || fields.text.trim().length < 10 || lawSensitiveText(fields.title) || lawSensitiveText(fields.text)) return;
    setSending(true);
    setProblem('');
    try {
      const technical = fields.kind === 'problema' ? { ...(screen ? { pagePath: screen } : {}), ...(RELEASE ? { appVersion: RELEASE } : {}) } : {};
      const response = await lawSend('POST', '/suggestions', { requestId, ...fields, title: fields.title.trim(), text: fields.text.trim(), ...technical });
      onSent(((await response.json()) as LawSuggestion).code);
    } catch (error) {
      setProblem(failureText(error));
      setSending(false);
    }
  }
  const mayLeave = () => !sending && (!(fields.title.trim() || fields.text.trim())
    || confirm({ title: 'Descartar a sugestão?', message: 'O que você escreveu não foi enviado.', confirmLabel: 'Descartar', tone: 'danger' }));
  const cancel = async () => { if (await mayLeave()) onClose(); };

  return (
    <Dialog placement="center" className="sg-dialog law-panel" aria-labelledby="sg-dialog-title" onDismiss={onClose} canDismiss={mayLeave}>
      <form noValidate onSubmit={(event) => void submit(event)}>
        <h2 id="sg-dialog-title">Nova sugestão</h2>
        <fieldset className="sg-kinds">
          <legend>O que você quer contar?</legend>
          {LAW_SUGGESTION_KINDS.map((kind) => (
            <label key={kind}><input type="radio" name="kind" value={kind} checked={fields.kind === kind} onChange={() => set({ kind })} />{LAW_SUGGESTION_KIND_LABELS[kind]}</label>
          ))}
        </fieldset>
        <Field className="sg-field" label="Onde" error={errors.module}>
          {(control) => (
            <select {...control} value={fields.module} onChange={(event) => set({ module: event.target.value })}>
              <option value="">Escolha…</option>
              {LAW_SUGGESTION_MODULES.map((module) => <option key={module} value={module}>{LAW_SUGGESTION_MODULE_LABELS[module]}</option>)}
            </select>
          )}
        </Field>
        <Field className="sg-field" label="Título" error={errors.title}>
          {(control) => <input {...control} type="text" maxLength={120} value={fields.title} onChange={(event) => set({ title: event.target.value })} />}
        </Field>
        {similar.length > 0 && (
          <div className="sg-similar">
            <p>Parecidas já publicadas. Se for a mesma coisa, use “Também preciso” na lista em vez de enviar outra.</p>
            <ul>{similar.map((item) => <li key={item.id}>{item.title} <span>({item.code}, {lawSuggestionStatusLabel(item.status, item.kind).toLowerCase()})</span></li>)}</ul>
          </div>
        )}
        <Field className="sg-field" label="Conte melhor" hint={HINTS[fields.kind]} error={errors.text}>
          {(control) => <textarea {...control} rows={5} maxLength={2000} value={fields.text} onChange={(event) => set({ text: event.target.value })} />}
        </Field>
        <p className="sg-note">
          Não escreva nome de parte, número de processo ou CPF. Só a equipe do Fokus lê este texto; se a sugestão for publicada, os outros veem um resumo sem o seu nome.
          {fields.kind === 'problema' && screen && ` A tela em que você estava (${screen}) e a versão em uso vão junto.`}
        </p>
        {problem && <p className="panel-error" role="alert">{problem}</p>}
        <div className="sg-dialog__actions">
          <Button action="cancel" isDisabled={sending} onClick={() => void cancel()}>Cancelar</Button>
          <Button action="create" type="submit" isDisabled={sending} isLoading={sending}>Enviar</Button>
        </div>
      </form>
    </Dialog>
  );
}
