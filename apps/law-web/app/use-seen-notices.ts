import { useEffect, useRef, type RefObject } from 'react';

/** Tempo na tela para o aviso contar como lido (Jorge, 29/12/2026). */
export const NOTICE_SEEN_MS = 2_000;
/** Espera antes de tentar de novo quando o servidor não respondeu. */
const NOTICE_RETRY_MS = 15_000;

/**
 * Chama `onSeen` com os avisos não lidos que ficaram visíveis por 2 segundos seguidos. O que está abaixo da rolagem não conta,
 * e a aba escondida zera a contagem. Cada linha da lista traz `data-notice-id`.
 */
export function useSeenNotices(list: RefObject<HTMLElement | null>, notices: readonly { id: string; read: boolean }[], onSeen: (ids: string[]) => Promise<boolean>): void {
  const current = useRef({ notices, onSeen });
  useEffect(() => { current.current = { notices, onSeen }; });
  const sent = useRef(new Set<string>());
  // A lista pode mudar durante o envio; a nova tentativa usa sempre a observação em vigor.
  const retry = useRef<(id: string) => void>(() => undefined);
  const key = notices.map((notice) => notice.id).join(' ');

  useEffect(() => {
    if (!list.current || !key) return undefined;
    const onScreen = new Set<string>();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    let ready: string[] = [];
    let batch: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const pending = (id: string) => !sent.current.has(id) && current.current.notices.some((notice) => notice.id === id && !notice.read);
    const disarm = (id: string) => { clearTimeout(timers.get(id)); timers.delete(id); };
    const arm = (id: string, wait = NOTICE_SEEN_MS) => {
      if (closed || timers.has(id) || document.hidden || !onScreen.has(id) || !pending(id)) return;
      timers.set(id, setTimeout(() => {
        timers.delete(id);
        ready.push(id);
        batch ??= setTimeout(() => void flush(), 50);
      }, wait));
    };
    const flush = async () => {
      const ids = ready;
      ready = [];
      batch = undefined;
      ids.forEach((id) => sent.current.add(id));
      if (await current.current.onSeen(ids)) return;
      ids.forEach((id) => { sent.current.delete(id); retry.current(id); });
    };
    retry.current = (id) => arm(id, NOTICE_RETRY_MS);
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting, intersectionRatio } of entries) {
        const id = (target as HTMLElement).dataset.noticeId!;
        if (isIntersecting && intersectionRatio >= 0.8) { onScreen.add(id); arm(id); } else { onScreen.delete(id); disarm(id); }
      }
    }, { threshold: [0, 0.8] });
    // Aba escondida interrompe a contagem; ao voltar, ela recomeça do zero.
    const visibility = () => onScreen.forEach((id) => { if (document.hidden) disarm(id); else arm(id); });
    list.current.querySelectorAll('[data-notice-id]').forEach((row) => observer.observe(row));
    document.addEventListener('visibilitychange', visibility);
    return () => {
      closed = true;
      observer.disconnect();
      document.removeEventListener('visibilitychange', visibility);
      timers.forEach((timer) => clearTimeout(timer));
      if (batch) { clearTimeout(batch); void flush(); }
    };
  }, [list, key]);
}
