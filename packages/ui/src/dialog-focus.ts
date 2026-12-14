/**
 * Para onde o foco vai quando a pessoa aperta Tab (ou Shift+Tab) dentro do card não modal (o `<dialog>` modal já prende
 * o foco sozinho).
 * Devolve o elemento que deve receber o foco, ou nulo para deixar o navegador seguir a ordem natural:
 * só é preciso intervir nas pontas (último → primeiro, primeiro → último), quando o foco está na própria
 * janela ou quando ele escapou dela.
 */
export function tabTarget<T>(focusables: readonly T[], active: T | null, container: T, shift: boolean): T | null {
  if (focusables.length === 0) return container;
  const first = focusables[0] as T;
  const last = focusables[focusables.length - 1] as T;
  const inside = active !== null && focusables.includes(active);
  if (!inside) return shift ? last : first;
  if (shift && active === first) return last;
  if (!shift && active === last) return first;
  return null;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Controles visíveis que recebem foco dentro de `container`. */
export function focusablesIn(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE))
    .filter((element) => element.getClientRects().length > 0 && element.getAttribute('aria-hidden') !== 'true');
}
