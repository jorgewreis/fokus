'use client';

import { lawTaxIdQuery, type LawPeopleExport, type LawPeopleExportInput, type LawPeopleImportPreview, type LawPeopleImportResult, type LawPersonNature } from '@fokus/contracts';
import { Button, Checkbox, Dialog } from '@fokus/ui';
import { useRef, useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { todayInCourt } from '../../lib/dates';
import { documentLabels } from './person-format';
import { contactsText, decodeSheet, importRowText, sheetTemplate, transferFailures } from './people-transfer-model';

const failureOf = (failure: unknown, fallback: string) => (failure instanceof LawApiError ? transferFailures[failure.code] : undefined) ?? fallback;

function download(content: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Importação de contatos: escolher o arquivo, conferir linha a linha e só então cadastrar. */
export function ImportDialog({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const [file, setFile] = useState<{ name: string; content: string } | null>(null);
  const [preview, setPreview] = useState<LawPeopleImportPreview | null>(null);
  const [confirmed, setConfirmed] = useState<ReadonlySet<number>>(new Set());
  const [result, setResult] = useState<LawPeopleImportResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  async function run(action: () => Promise<void>, fallback: string) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setProblem(null);
    try { await action(); } catch (failure) { setProblem(failureOf(failure, fallback)); } finally { working.current = false; setBusy(false); }
  }

  const choose = (chosen: File | undefined) => {
    setPreview(null); setResult(null); setConfirmed(new Set()); setProblem(null); setFile(null);
    if (!chosen) return;
    void run(async () => {
      const read = decodeSheet(new Uint8Array(await chosen.arrayBuffer()));
      if ('problem' in read) { setProblem(read.problem); return; }
      const response = await lawSend('POST', '/people/import/preview', { content: read.text });
      setPreview(await response.json() as LawPeopleImportPreview);
      setFile({ name: chosen.name, content: read.text });
    }, 'Não foi possível conferir o arquivo. Nada foi cadastrado. Tente de novo.');
  };

  const importing = (preview?.counts.ready ?? 0) + confirmed.size;
  const submit = () => run(async () => {
    const response = await lawSend('POST', '/people/import', { content: file!.content, confirmedLines: [...confirmed] });
    setResult(await response.json() as LawPeopleImportResult);
    onImported();
  }, 'A importação foi interrompida, e parte dos contatos pode ter sido cadastrada. Envie o arquivo de novo: a conferência mostra quem já entrou.');

  const attention = (result ? result.left : preview?.rows.filter((row) => row.status !== 'ready')) ?? [];
  return (
    <Dialog className="task-panel people-dialog law-panel" aria-label="Importar contatos" onDismiss={onClose} canDismiss={() => !working.current}>
      <div className="people-dialog__state">
        <h2>Importar contatos</h2>
        {!result && (
          <>
            <p className="panel-note">Envie uma planilha em CSV com um contato por linha, até 500 por vez. Quem já está no cadastro não é alterado.</p>
            <label>Planilha em CSV
              <input type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => choose(event.target.files?.[0])} />
            </label>
            <Button action="export" onClick={() => download(sheetTemplate(), 'modelo-contatos.csv')}>Baixar modelo</Button>
          </>
        )}
        {busy && <p className="panel-note" role="status">{file ? 'Cadastrando os contatos…' : 'Conferindo o arquivo…'}</p>}
        {problem && <p className="panel-error" role="alert">{problem}</p>}
        {result && <p role="status"><strong>{contactsText(result.created)} {result.created === 1 ? 'cadastrado' : 'cadastrados'}.</strong>{result.left.length > 0 && ' As linhas abaixo ficaram de fora.'}</p>}
        {preview && !result && (
          <p role="status">
            <strong>{contactsText(preview.counts.ready)} {preview.counts.ready === 1 ? 'pronto' : 'prontos'} para cadastrar.</strong>
            {attention.length > 0 && ` ${attention.length === 1 ? 'Uma linha pede' : `${attention.length} linhas pedem`} atenção.`}
            {preview.ignoredColumns.length > 0 && ` Colunas não usadas: ${preview.ignoredColumns.join(', ')}.`}
          </p>
        )}
        {attention.length > 0 && (
          <ul className="people-form__list people-form__full" aria-label="Linhas que pedem atenção">
            {attention.map((row) => (
              <li key={row.line} className="people-form__list-item">
                <span className="people-form__list-text">
                  <strong>{row.fullName || 'Sem nome'}</strong>{row.document && ` · ${documentLabels[row.document.type]} ${row.document.masked}`}
                  <span> · linha {row.line}: {importRowText(row)}</span>
                </span>
                {!result && row.status === 'same_name' && (
                  <Checkbox label="Cadastrar mesmo assim" isDisabled={busy} isChecked={confirmed.has(row.line)} onChange={(event) => {
                    const next = new Set(confirmed);
                    if (event.target.checked) next.add(row.line); else next.delete(row.line);
                    setConfirmed(next);
                  }} />
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="panel-actions">
          <Button action="cancel" onClick={onClose} isDisabled={busy}>{result ? 'Fechar' : 'Cancelar'}</Button>
          {preview && !result && <Button action="confirm" onClick={() => void submit()} isDisabled={busy || importing === 0} isLoading={busy}>Importar {contactsText(importing)}</Button>}
        </div>
      </div>
    </Dialog>
  );
}

/** Exportação do que a lista mostra. CPF e CNPJ inteiros só vão se a pessoa pedir. */
export function ExportDialog({ query, nature, profession, tag, onClose }: { query: string; nature: LawPersonNature | ''; profession: string; tag: string; onClose: () => void }) {
  const [documents, setDocuments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<LawPeopleExport | null>(null);
  const taxId = lawTaxIdQuery(query);
  const scope = [nature === 'natural' ? 'pessoas físicas' : nature === 'legal' ? 'pessoas jurídicas' : 'contatos', taxId ? 'com o CPF ou CNPJ buscado' : query ? `com “${query}” no nome` : '', profession && `com a profissão “${profession}”`, tag && `com a etiqueta “${tag}”`].filter(Boolean).join(' ');

  async function run() {
    setBusy(true);
    setProblem(null);
    try {
      const input: LawPeopleExportInput = { documents, ...(nature ? { nature } : {}), ...(taxId ? { taxId } : query ? { query } : {}), ...(profession ? { profession } : {}), ...(tag ? { tag } : {}) };
      const result = await (await lawSend('POST', '/people/export', input)).json() as LawPeopleExport;
      download(result.content, `contatos-${todayInCourt()}.csv`);
      setDone(result);
    } catch (failure) {
      setProblem(failureOf(failure, 'Não foi possível exportar. Tente de novo.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog className="task-panel people-dialog law-panel" aria-label="Exportar contatos" onDismiss={onClose} canDismiss={() => !busy}>
      <div className="people-dialog__state">
        <h2>Exportar contatos</h2>
        <p>O arquivo terá {query || nature || profession || tag ? `só ${scope}` : 'todos os contatos da unidade'}, em CSV, com as mesmas colunas da importação.</p>
        <Checkbox label="Incluir CPF e CNPJ completos" isChecked={documents} isDisabled={busy} onChange={(event) => setDocuments(event.target.checked)} />
        <p className="panel-note">O arquivo reúne dados pessoais: guarde-o em local seguro e apague-o depois do uso. A exportação fica registrada na auditoria.</p>
        {problem && <p className="panel-error" role="alert">{problem}</p>}
        {done && <p role="status">{contactsText(done.exported)} no arquivo.{done.withheld > 0 && ` ${contactsText(done.withheld)} com sigilo ${done.withheld === 1 ? 'ficou' : 'ficaram'} de fora.`}</p>}
        <div className="panel-actions">
          <Button action="cancel" onClick={onClose} isDisabled={busy}>{done ? 'Fechar' : 'Cancelar'}</Button>
          <Button action="export" onClick={() => void run()} isDisabled={busy} isLoading={busy}>Exportar CSV</Button>
        </div>
      </div>
    </Dialog>
  );
}
