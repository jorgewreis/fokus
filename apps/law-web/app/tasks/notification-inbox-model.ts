import { plural } from './format';

/** Controle gerencial: marcar como lido não é ciência formal nem ato processual. */
export const NOTICE_DISCLAIMER =
  'Este aviso é controle gerencial e não representa ciência formal. Nada aqui emite ou armazena documento judicial.';

export const NOTICE_NATURE =
  'Avisos sintéticos do piloto: atribuições, confirmações, prazos e assinaturas.';

export type NoticeReadState = 'unread' | 'read';

export type InboxViewState = 'loading' | 'error' | 'empty' | 'ready';

export type InboxTab = 'unread' | 'all';

export type InboxEmptyCopy = {
  title: string;
  body: string;
};

export type InboxFeedback = {
  message: string;
  tone: 'status' | 'alert';
};

type FocusKey = 'ArrowUp' | 'ArrowDown' | 'Home' | 'End';

/** Derives the surface state from the fetch outcome and the item list. */
export function inboxViewState(
  list: { items: readonly unknown[] } | null,
  failed: boolean,
): InboxViewState {
  if (failed && !list) return 'error';
  if (!list) return 'loading';
  if (list.items.length === 0) return 'empty';
  return 'ready';
}

export function noticeReadState(read: boolean): NoticeReadState {
  return read ? 'read' : 'unread';
}

export function noticeReadLabel(read: boolean): string {
  return read ? 'Lido' : 'Não lido';
}

/** Empty copy for the whole inbox or for the unread tab when everything was read. */
export function inboxEmptyCopy(kind: 'all' | 'unread' | 'filtered'): InboxEmptyCopy {
  if (kind === 'unread') {
    return {
      title: 'Nenhum aviso não lido',
      body: 'Todos os avisos visíveis já foram marcados como lidos. Isso não registra ciência formal.',
    };
  }
  if (kind === 'filtered') {
    return {
      title: 'Nenhum aviso com estes filtros',
      body: 'Ajuste o tipo ou a aba para voltar a ver avisos sintéticos.',
    };
  }
  return {
    title: 'Nenhum aviso',
    body: 'Não há atribuições, prazos ou assinaturas pedindo a sua atenção. Avisos são controle gerencial e não representam ciência formal.',
  };
}

/** Polite success copy after marking one or many notices as read. */
export function markReadSuccess(count: number): InboxFeedback {
  const safe = Math.max(0, count);
  return {
    message: safe === 0
      ? 'Nenhum aviso para marcar como lido.'
      : `${plural(safe, 'aviso marcado', 'avisos marcados')} como lido. Isso não registra ciência formal.`,
    tone: 'status',
  };
}

export function markReadFailure(): InboxFeedback {
  return {
    message: 'Não foi possível marcar como lido. Tente novamente.',
    tone: 'alert',
  };
}

export function loadFailure(): InboxFeedback {
  return {
    message: 'Não foi possível carregar os avisos.',
    tone: 'alert',
  };
}

/** Roving index inside a flat list of visible notices. */
export function moveInboxFocus(length: number, index: number, key: FocusKey): number | null {
  if (length <= 0 || index < 0 || index >= length) return null;
  switch (key) {
    case 'ArrowUp':
      return index > 0 ? index - 1 : index;
    case 'ArrowDown':
      return index < length - 1 ? index + 1 : index;
    case 'Home':
      return 0;
    case 'End':
      return length - 1;
  }
}

export function isInboxFocusKey(key: string): key is FocusKey {
  return key === 'ArrowUp' || key === 'ArrowDown' || key === 'Home' || key === 'End';
}

/** Shortcut to mark the focused unread notice (r / R). Enter already activates the row button. */
export function isMarkReadKey(key: string): boolean {
  return key === 'r' || key === 'R';
}

/** Accessible row label including the read state. */
export function noticeRowLabel(typeTitle: string, title: string, read: boolean): string {
  return `${typeTitle}: ${title}, ${noticeReadLabel(read).toLowerCase()}`;
}
