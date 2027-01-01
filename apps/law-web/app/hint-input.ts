/** Se a dica aparece, pelo último modo de uso: com mouse, caneta ou teclado, sim; com toque, não. Sem evento, fica como estava. */
export function showsHints(event: Pick<Event, 'type'> & { pointerType?: string } | null, current: boolean): boolean {
  if (!event) return current;
  return event.type === 'keydown' || event.pointerType !== 'touch';
}
