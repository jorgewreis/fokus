import { describe, expect, it } from 'vitest';
import {
  NOTICE_DISCLAIMER,
  NOTICE_NATURE,
  inboxEmptyCopy,
  inboxViewState,
  isInboxFocusKey,
  isMarkReadKey,
  loadFailure,
  markReadFailure,
  markReadSuccess,
  moveInboxFocus,
  noticeReadLabel,
  noticeReadState,
  noticeRowLabel,
} from './notification-inbox-model';

describe('inboxViewState', () => {
  it('reports loading, error, empty and ready', () => {
    expect(inboxViewState(null, false)).toBe('loading');
    expect(inboxViewState(null, true)).toBe('error');
    expect(inboxViewState({ items: [] }, false)).toBe('empty');
    expect(inboxViewState({ items: [{ key: 'n1' }] }, false)).toBe('ready');
    expect(inboxViewState({ items: [{ key: 'n1' }] }, true)).toBe('ready');
  });
});

describe('notice read labels', () => {
  it('exposes unread and read states', () => {
    expect(noticeReadState(false)).toBe('unread');
    expect(noticeReadState(true)).toBe('read');
    expect(noticeReadLabel(false)).toBe('Não lido');
    expect(noticeReadLabel(true)).toBe('Lido');
    expect(noticeRowLabel('Prazo vencido', 'Enviar intimação', false))
      .toBe('Prazo vencido: Enviar intimação, não lido');
  });
});

describe('inboxEmptyCopy', () => {
  it('separates all, unread and filtered empty states and denies formal ciência', () => {
    expect(inboxEmptyCopy('all').title).toBe('Nenhum aviso');
    expect(inboxEmptyCopy('all').body).toMatch(/ciência formal/);
    expect(inboxEmptyCopy('unread').title).toBe('Nenhum aviso não lido');
    expect(inboxEmptyCopy('unread').body).toMatch(/não registra ciência formal/);
    expect(inboxEmptyCopy('filtered').title).toBe('Nenhum aviso com estes filtros');
  });
});

describe('feedback and disclaimer', () => {
  it('keeps the managerial disclaimer and clear mark-read feedback', () => {
    expect(NOTICE_NATURE).toMatch(/sintéticos/);
    expect(NOTICE_DISCLAIMER).toMatch(/não representa ciência formal/);
    expect(NOTICE_DISCLAIMER).toMatch(/emite ou armazena documento judicial/);
    expect(markReadSuccess(1).message).toMatch(/^1 aviso marcado como lido/);
    expect(markReadSuccess(1).message).toMatch(/não registra ciência formal/);
    expect(markReadSuccess(2).message).toMatch(/^2 avisos marcados como lido/);
    expect(markReadSuccess(0).tone).toBe('status');
    expect(markReadFailure().tone).toBe('alert');
    expect(loadFailure().message).toMatch(/carregar os avisos/);
  });
});

describe('keyboard focus', () => {
  it('moves with arrows, Home and End', () => {
    expect(moveInboxFocus(3, 1, 'ArrowUp')).toBe(0);
    expect(moveInboxFocus(3, 1, 'ArrowDown')).toBe(2);
    expect(moveInboxFocus(3, 0, 'ArrowUp')).toBe(0);
    expect(moveInboxFocus(3, 2, 'ArrowDown')).toBe(2);
    expect(moveInboxFocus(3, 2, 'Home')).toBe(0);
    expect(moveInboxFocus(3, 0, 'End')).toBe(2);
    expect(moveInboxFocus(0, 0, 'ArrowDown')).toBeNull();
    expect(isInboxFocusKey('ArrowUp')).toBe(true);
    expect(isInboxFocusKey('Enter')).toBe(false);
    expect(isMarkReadKey('r')).toBe(true);
    expect(isMarkReadKey('R')).toBe(true);
    expect(isMarkReadKey('m')).toBe(false);
  });
});
