import { onPressHeld } from '../../lib/press-hold';

type Drag = {
  /** O cartão se soltou da coluna; a partir daqui ele acompanha o ponteiro. */
  onStart: () => void;
  /** A etapa sob o ponteiro, ou nula fora das colunas. */
  onOver: (stage: string | null) => void;
  /** Soltou sobre uma etapa, ou nulo quando desistiu ou soltou fora. */
  onEnd: (stage: string | null) => void;
};

/** Distância das bordas da tela em que ela começa a rolar, e o passo máximo por quadro. */
const EDGE = 80;
const STEP = 14;

/** Cópia do cartão sob o ponteiro, erguida, mantendo o ponto em que foi segurado. */
function liftedCopy(card: HTMLElement): HTMLElement {
  const frame = document.createElement('div');
  frame.className = 'task-card-preview';
  frame.setAttribute('aria-hidden', 'true');
  const copy = card.cloneNode(true) as HTMLElement;
  copy.removeAttribute('style');
  copy.style.width = `${card.getBoundingClientRect().width}px`;
  copy.classList.remove('is-dragging');
  frame.append(copy);
  document.body.append(frame);
  return frame;
}

/**
 * Move o cartão entre as colunas depois de segurado, com mouse, toque ou caneta. O arrastar do próprio navegador não serve:
 * no tablet ele decide sozinho quanto tempo o dedo precisa ficar. As colunas se identificam por `data-board-stage`.
 */
export function dragBoardCard(card: HTMLElement, { onStart, onOver, onEnd }: Drag): () => void {
  let finish: ((stage: string | null) => void) | null = null;
  const release = onPressHeld(card, () => card, (press) => {
    const box = card.getBoundingClientRect();
    const offset = { x: press.x - box.left, y: press.y - box.top };
    const point = { x: press.x, y: press.y };
    const copy = liftedCopy(card);
    let over: string | null = null;
    let frame = 0;

    const place = () => {
      copy.style.transform = `translate(${point.x - offset.x}px, ${point.y - offset.y}px)`;
      const next = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>('[data-board-stage]')?.dataset.boardStage ?? null;
      if (next !== over) { over = next; onOver(over); }
    };
    // Perto do alto ou do pé da tela, a página rola: no celular as colunas ficam uma embaixo da outra.
    const roll = () => {
      const near = point.y < EDGE ? point.y - EDGE : point.y > window.innerHeight - EDGE ? point.y - window.innerHeight + EDGE : 0;
      if (near) { window.scrollBy(0, Math.max(-STEP, Math.min(STEP, near / 4))); place(); }
      frame = requestAnimationFrame(roll);
    };
    const move = (event: PointerEvent) => { point.x = event.clientX; point.y = event.clientY; place(); };
    const up = () => finish?.(over);
    const cancel = () => finish?.(null);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); cancel(); } };
    finish = (stage) => {
      finish = null;
      cancelAnimationFrame(frame);
      copy.remove();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', escape);
      onEnd(stage);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', escape);
    navigator.vibrate?.(15);
    onStart();
    place();
    frame = requestAnimationFrame(roll);
  });
  return () => { release(); finish?.(null); };
}
