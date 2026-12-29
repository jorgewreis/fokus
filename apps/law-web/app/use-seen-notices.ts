import { useEffect, useRef, type RefObject } from 'react';

/** Tempo na tela para o aviso contar como lido (Jorge, 29/12/2026). */
export const NOTICE_SEEN_MS = 2_000;

/**
 * Chama `onSeen` com os avisos não lidos que ficaram visíveis por 2 segundos seguidos. O que está abaixo da rolagem não conta,
 * nem o tempo com a aba escondida. Cada linha da lista traz `data-notice-id`.
 */
export function useSeenNotices(list: RefObject<HTMLElement | null>, notices: readonly { id: string; read: boolean }[], onSeen: (ids: string[]) => Promise<boolean>): void {
  const current = useRef({ notices, onSeen });
  useEffect(() => { current.current = { notices, onSeen }; });
  const sent = useRef(new Set<string>());
  const key = notices.map((notice) => notice.id).join(' ');

  useEffect(() => {
    if (!list.current || !key) return undefined;
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    let ready: string[] = [];
    let batch: ReturnType<typeof setTimeout> | undefined;
    const flush = async () => {
      const ids = ready;
      ready = [];
      batch = undefined;
      ids.forEach((id) => sent.current.add(id));
      if (!await current.current.onSeen(ids)) ids.forEach((id) => sent.current.delete(id));
    };
    const arm = (id: string) => timers.set(id, setTimeout(() => {
      if (document.visibilityState === 'hidden') { arm(id); return; }
      timers.delete(id);
      ready.push(id);
      batch ??= setTimeout(() => void flush(), 50);
    }, NOTICE_SEEN_MS));
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting, intersectionRatio } of entries) {
        const id = (target as HTMLElement).dataset.noticeId!;
        const unread = current.current.notices.some((notice) => notice.id === id && !notice.read) && !sent.current.has(id);
        if (isIntersecting && intersectionRatio >= 0.8 && unread) { if (!timers.has(id)) arm(id); } else { clearTimeout(timers.get(id)); timers.delete(id); }
      }
    }, { threshold: [0, 0.8] });
    list.current.querySelectorAll('[data-notice-id]').forEach((row) => observer.observe(row));
    return () => { observer.disconnect(); timers.forEach((timer) => clearTimeout(timer)); if (batch) { clearTimeout(batch); void flush(); } };
  }, [list, key]);
}
