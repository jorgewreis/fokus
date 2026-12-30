'use client';

import type { LawTaskList, LawTaskListRow } from '@fokus/contracts';
import { Command } from 'cmdk';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Icon } from '@fokus/ui';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { fetchLaw, fetchWorkspaces } from '../lib/law-query';
import { useDebouncedValue } from '../lib/use-debounced-value';
import { cnjQuery, freeSearches, matchesCommand, paletteLinks, processHref, taskCodeQuery, taskHref } from './command-palette-model';
import type { LawModule } from './modules';
import { announceRepeatedSearch, handSearch } from './sought-text';
import { opensSearch, useSlashEnabled } from './slash-shortcut';
import { setThemeChoice, useTheme } from './theme/use-theme';
import type { ThemeChoice } from './theme/theme';
import { shortTaskTitle } from './tasks/task-code-display';
import './command-palette.css';

const LOOKUP_DELAY_MS = 250;
const THEMES: ReadonlyArray<{ choice: ThemeChoice; label: string; hint: string; keyword: string }> = [
  { choice: 'system', label: 'Do sistema', hint: 'Segue o claro ou escuro do aparelho', keyword: 'automático' },
  { choice: 'light', label: 'Claro', hint: 'Sempre claro', keyword: 'light' },
  { choice: 'dark', label: 'Escuro', hint: 'Sempre escuro', keyword: 'dark' },
];
const LOOKUP_SIZE = 5;

type Lookup = { code: string; rows: readonly LawTaskListRow[] | null; failed: boolean };

/**
 * Tarefas com o código digitado. Espera a pessoa parar de digitar e lê o primeiro espaço de trabalho, o mesmo que a
 * lista de tarefas abre por padrão. Os espaços vêm do cache compartilhado.
 */
async function lookupTasks(code: string): Promise<readonly LawTaskListRow[]> {
  const space = (await fetchWorkspaces())[0]?.id;
  if (!space) return [];
  return (await fetchLaw<LawTaskList>(`/workspaces/${encodeURIComponent(space)}/tasks?q=${encodeURIComponent(code)}&pageSize=${LOOKUP_SIZE}`)).items;
}

function useTaskLookup(code: string | null): Lookup | null {
  const settled = useDebouncedValue(code, LOOKUP_DELAY_MS);
  const ready = Boolean(code) && settled === code;
  const lookup = useQuery({ queryKey: ['law-task-lookup', settled], queryFn: () => lookupTasks(settled ?? ''), enabled: ready });
  if (!code) return null;
  if (!ready || lookup.isPending) return { code, rows: null, failed: false };
  return { code, rows: lookup.isError ? null : lookup.data, failed: lookup.isError };
}

/**
 * Paleta de comandos (Etapa 4i): a tecla "/", Ctrl+K (⌘K no Mac) ou o campo do topo. Vai para qualquer tela do menu do perfil, cria
 * pelo atalho do módulo, abre uma tarefa pelo código curto, abre um processo pelo CNJ e procura um texto nos processos, contatos e tarefas.
 * O `<dialog>` nativo prende o foco, fecha com Esc e devolve o foco ao fechar; o cmdk filtra e navega pelo teclado.
 */
export function CommandPalette({ modules, permissions }: { modules: readonly LawModule[]; permissions: readonly string[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const router = useRouter();
  const slash = useSlashEnabled();
  const links = paletteLinks(modules);
  const readsTasks = permissions.includes('work.read');
  const readsProcesses = permissions.includes('process.read');
  const code = readsTasks ? taskCodeQuery(text) : null;
  const cnj = readsProcesses ? cnjQuery(text) : null;
  const lookup = useTaskLookup(open ? code : null);
  const searches = code || cnj ? [] : freeSearches(text, permissions, modules);
  // Item destacado, controlado: o cmdk destaca o primeiro ao digitar, mas não as tarefas que chegam depois da busca.
  // Quando o resultado chega, a primeira tarefa fica destacada, pronta para Enter.
  const [selected, setSelected] = useState('');
  const firstTask = lookup?.rows?.[0] ? `tarefa ${lookup.rows[0].id}` : null;
  const [selectedTask, setSelectedTask] = useState<string | null>(null);
  if (firstTask !== selectedTask) {
    setSelectedTask(firstTask);
    if (firstTask) setSelected(firstTask);
  }

  const show = useCallback(() => {
    setText('');
    setSelected('');
    setOpen(true);
    dialog.current?.showModal();
  }, []);
  const hide = useCallback(() => dialog.current?.close(), []);
  const go = (href: string) => { hide(); router.push(href); };
  const theme = useTheme();
  const chooseTheme = (choice: ThemeChoice) => { hide(); setThemeChoice(choice); };

  // Antes da pintura: quando o botão aparece, o atalho já responde.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (opensSearch(event)) { event.preventDefault(); show(); return; }
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      if (dialog.current?.open) hide(); else show();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hide, show]);

  return (
    <>
      <button type="button" className="command-trigger" aria-haspopup="dialog" aria-keyshortcuts={`${slash ? '/ ' : ''}Control+K Meta+K`} onClick={show}>
        <Icon name="search" size={16} />
        <span className="command-trigger__label">Buscar processo, parte ou ato…</span>
        <kbd className="command-trigger__keys" aria-hidden="true">{slash ? '/' : 'Ctrl K'}</kbd>
      </button>
      {/* O aviso de fechamento chega depois: se a busca já foi reaberta, ele é da vez anterior e não esvazia a nova. */}
      <dialog ref={dialog} className="fs-command-palette command-palette" aria-label="Paleta de comandos"
        onClose={(event) => { if (!event.currentTarget.open) setOpen(false); }} onClick={(event) => { if (event.target === event.currentTarget) hide(); }}>
        {open && (
          <Command className="fs-command-palette-dialog command-palette__box" label="Paleta de comandos" loop filter={matchesCommand} value={selected} onValueChange={setSelected}>
            {/* O conteúdo monta depois do showModal(); por isso o campo pede o foco ao montar. */}
            <Command.Input autoFocus className="fs-command-palette-input" value={text} onValueChange={setText}
              placeholder="Nome, assunto, CNJ, TAR-091234 ou tela" aria-describedby="command-palette-hint" />
            <p id="command-palette-hint" className="command-palette__hint">Setas para escolher, Enter para abrir, Esc para fechar.</p>
            <Command.List className="fs-command-palette-list command-palette__list">
              {!code && !cnj && !searches.length && <Command.Empty className="command-palette__empty">Nenhum comando encontrado.</Command.Empty>}
              {cnj && (
                <Command.Group heading="Processo" forceMount>
                  <Command.Item className="fs-dropdown-item command-palette__item" forceMount value={`processo ${cnj}`} onSelect={() => go(processHref(cnj))}>
                    <span className="command-palette__label">Abrir processo {cnj}</span><span className="command-palette__where">Acervo</span>
                  </Command.Item>
                </Command.Group>
              )}
              {lookup && (
                <Command.Group heading={`Tarefas com ${lookup.code}`} forceMount>
                  {lookup.failed ? (
                    <Command.Item className="fs-dropdown-item command-palette__item" forceMount disabled value="tarefa-falha">Não foi possível procurar a tarefa. Tente de novo.</Command.Item>
                  ) : lookup.rows === null ? (
                    <Command.Loading className="command-palette__empty" label={`Procurando ${lookup.code}`}>Procurando {lookup.code}…</Command.Loading>
                  ) : lookup.rows.length === 0 ? (
                    <Command.Item className="fs-dropdown-item command-palette__item" forceMount disabled value="tarefa-nenhuma">Nenhuma tarefa visível com {lookup.code}.</Command.Item>
                  ) : lookup.rows.map((row) => (
                    <Command.Item key={row.id} className="fs-dropdown-item command-palette__item" forceMount value={`tarefa ${row.id}`} onSelect={() => go(taskHref(lookup.code, row.id))}>
                      <span className="command-palette__label">{shortTaskTitle(row.title)}</span>
                      <span className="command-palette__where">{row.cnj} · {row.stage.name}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {links.create.length > 0 && (
                <Command.Group heading="Criar">
                  {links.create.map((link) => (
                    <Command.Item key={link.href} className="fs-dropdown-item command-palette__item" value={link.value} keywords={link.keywords} onSelect={() => go(link.href)}>
                      <span className="command-palette__label">{link.label}</span><span className="command-palette__where">{link.section}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              <Command.Group heading="Ir para">
                {links.go.map((link) => (
                  <Command.Item key={link.href} className="fs-dropdown-item command-palette__item" value={link.value} keywords={link.keywords} onSelect={() => go(link.href)}>
                    <span className="command-palette__label">{link.label}</span><span className="command-palette__where">{link.section}</span>
                  </Command.Item>
                ))}
              </Command.Group>
              <Command.Group heading="Aparência">
                {THEMES.map((option) => (
                  <Command.Item key={option.choice} className="fs-dropdown-item command-palette__item" value={`tema ${option.label}`} keywords={['tema', 'aparência', 'modo', option.keyword]} onSelect={() => chooseTheme(option.choice)}>
                    <span className="command-palette__label">Tema {option.label.toLowerCase()}</span>
                    <span className="command-palette__where">{theme.choice === option.choice ? 'Em uso' : option.hint}</span>
                  </Command.Item>
                ))}
              </Command.Group>
              {searches.length > 0 && (
                <Command.Group heading="Buscar" forceMount>
                  {searches.map((search) => (
                    <Command.Item key={search.place} className="fs-dropdown-item command-palette__item" forceMount value={`buscar ${search.place} ${text}`} onSelect={() => { if (search.handed) handSearch(text.trim()); else announceRepeatedSearch(search.href); go(search.href); }}>
                      <span className="command-palette__label">Buscar “{text.trim()}” {search.place}</span><span className="command-palette__where">{search.where}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        )}
      </dialog>
    </>
  );
}
