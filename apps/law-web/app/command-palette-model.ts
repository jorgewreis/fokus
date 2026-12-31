/**
 * Paleta de comandos (Etapa 4i): o que ela oferece, sem React, para testar direto. Os comandos vêm dos mesmos módulos
 * que o trilho mostra (`visibleModules`), então a paleta nunca leva a uma tela que o menu esconde do perfil.
 */
import { isValidCnjNumber, lawTaxIdQuery } from '@fokus/contracts';
import type { LawModule } from './modules';

export type PaletteLink = {
  /** Valor único para o cmdk: a seção entra junto porque "Painel" existe em vários módulos. */
  value: string;
  label: string;
  section: string;
  href: string;
  keywords: string[];
};

export type PaletteLinks = { go: PaletteLink[]; create: PaletteLink[] };

const sectionOf = (lawModule: LawModule, group?: string) => (lawModule.legacyOnly ? `Site antigo${group ? ` · ${group}` : ''}` : lawModule.name);

/**
 * Atalhos de navegação e de criação do perfil. Módulo fora do plano da unidade (`locked`) não entra: no trilho ele
 * aparece esmaecido com o aviso, e a paleta não deve levar a uma tela que não abre.
 */
export function paletteLinks(modules: readonly LawModule[]): PaletteLinks {
  const seen = new Set<string>();
  const go: PaletteLink[] = [];
  const create: PaletteLink[] = [];
  for (const lawModule of modules) {
    if (lawModule.locked) continue;
    for (const link of [...lawModule.items, ...lawModule.settings]) {
      if (seen.has(link.href)) continue;
      seen.add(link.href);
      const section = sectionOf(lawModule, link.group);
      go.push({ value: `${section} ${link.label} ${link.href}`, label: link.label, section, href: link.href, keywords: [lawModule.name, ...(link.group ? [link.group] : [])] });
    }
    if (lawModule.action && !seen.has(lawModule.action.href)) {
      seen.add(lawModule.action.href);
      create.push({ value: `criar ${lawModule.action.label} ${lawModule.action.href}`, label: lawModule.action.label, section: lawModule.name, href: lawModule.action.href, keywords: ['criar', 'novo', 'nova', lawModule.name] });
    }
  }
  return { go, create };
}

/** Código curto de tarefa digitado na paleta ("tar 091234", "TAR-091234"), no formato que a busca da API aceita. */
export function taskCodeQuery(text: string): string | null {
  const match = /^TAR[\s-]?(\d{3,16})$/i.exec(text.trim());
  return match ? `TAR-${match[1]}` : null;
}

/** CNJ completo e válido (com dígito verificador), formatado; nulo para qualquer outra coisa. */
export function cnjQuery(text: string): string | null {
  const digits = text.trim().replace(/[\s.-]/g, '');
  if (!/^\d{20}$/.test(digits) || !isValidCnjNumber(digits)) return null;
  return `${digits.slice(0, 7)}-${digits.slice(7, 9)}.${digits.slice(9, 13)}.${digits.slice(13, 14)}.${digits.slice(14, 16)}.${digits.slice(16)}`;
}

export const processHref = (cnj: string) => `/processos/acervo?cnj=${encodeURIComponent(cnj)}`;
export const taskHref = (code: string, id: string) => `/expedicoes/tarefas?q=${encodeURIComponent(code)}&abrir=${encodeURIComponent(id)}`;
export const taskSearchHref = (text: string) => `/expedicoes/tarefas?q=${encodeURIComponent(text.trim())}`;

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Um comando aparece quando contém todas as palavras digitadas, com ou sem acento. A busca aproximada do cmdk casava
 * letras soltas: o nome de uma pessoa trazia telas sem relação e escondia a busca pelo texto.
 */
export function matchesCommand(value: string, search: string, keywords: readonly string[] = []): 0 | 1 {
  const text = plain([value, ...keywords].join(' '));
  return plain(search).split(/\s+/).every((word) => text.includes(word)) ? 1 : 0;
}

/** `handed`: o texto não vai no endereço; quem abre a tela o entrega pela memória da página. */
export type FreeSearch = { href: string; place: string; where: string; handed?: true };

/**
 * Onde procurar o texto digitado: só nas telas que o menu do perfil abre. A paleta leva à tela, e é a API dela que
 * filtra por permissão e sigilo; nenhum resultado aparece aqui antes disso.
 */
export function freeSearches(text: string, permissions: readonly string[], modules: readonly LawModule[]): FreeSearch[] {
  const term = text.trim();
  if (term.length < 2 || term.length > 100) return [];
  const open = new Set(modules.filter((module) => !module.locked).flatMap((module) => module.items.map((item) => item.href)));
  // CPF ou CNPJ: só nos contatos, e fora do endereço, que fica nos registros do servidor.
  if (lawTaxIdQuery(term)) return open.has('/pessoas/lista') ? [{ href: '/pessoas/lista', place: 'nos contatos', where: 'CPF ou CNPJ', handed: true }] : [];
  const q = `?q=${encodeURIComponent(term)}`;
  return [
    ...(open.has('/processos/acervo') ? [{ href: `/processos/acervo${q}`, place: 'nos processos', where: 'Acervo' }] : []),
    ...(open.has('/pessoas/lista') ? [{ href: `/pessoas/lista${q}`, place: 'nos contatos', where: 'Partes e demais pessoas' }] : []),
    ...(canSearchTasks(term, permissions) ? [{ href: taskSearchHref(term), place: 'nas tarefas', where: 'Título, CNJ ou responsável' }] : []),
  ];
}

/** Busca livre nas tarefas: só com texto que a API aceita (2 a 100 caracteres) e para quem lê tarefas. */
export function canSearchTasks(text: string, permissions: readonly string[]): boolean {
  const length = text.trim().length;
  return permissions.includes('work.read') && length >= 2 && length <= 100;
}
