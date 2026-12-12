/**
 * Para onde o foco vai quando a pessoa aperta Tab (ou Shift+Tab) dentro de uma janela modal.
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

/** Pilha das janelas abertas: com uma janela sobre a outra, só a de cima responde a Escape e prende o Tab. */
export function createDialogStack() {
  const open: symbol[] = [];
  return {
    push(id: symbol): void { open.push(id); },
    remove(id: symbol): void {
      const index = open.indexOf(id);
      if (index >= 0) open.splice(index, 1);
    },
    isTop(id: symbol): boolean { return open.length > 0 && open[open.length - 1] === id; },
  };
}
