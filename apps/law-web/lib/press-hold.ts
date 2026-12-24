/** Tempo segurando o cartão até ele se soltar para mover (Jorge, 24/12/2026). O mesmo de --law-motion-duration-hold. */
export const HOLD_TO_MOVE_MS = 2000;
/** Folga do ponteiro durante a espera: passou disso, a pessoa quis rolar a tela ou selecionar, e não mover. */
const SLOP = 8;
const CONTROLS = 'button, a, input, select, textarea';

export type HeldPress = { x: number; y: number; target: Element };

/**
 * Avisa `onHeld` quando o ponteiro fica parado sobre `find(target)` pelo tempo de HOLD_TO_MOVE_MS. Vale para mouse, toque e
 * caneta; botões e campos ficam de fora. Durante a espera o elemento leva `data-holding`, que desenha a contagem. Depois
 * de solto para mover, o toque deixa de rolar a tela até o dedo levantar.
 */
export function onPressHeld(root: HTMLElement, find: (target: Element) => HTMLElement | null, onHeld: (press: HeldPress) => void): () => void {
  let holding: { element: HTMLElement; press: HeldPress; pointer: number; touch: boolean; timer: number } | null = null;
  let armed = false;

  const stop = () => {
    if (!holding) return;
    window.clearTimeout(holding.timer);
    delete holding.element.dataset.holding;
    holding = null;
  };
  const down = (event: PointerEvent) => {
    stop();
    armed = false;
    const target = event.target as Element;
    if (event.button !== 0 || !event.isPrimary || target.closest(CONTROLS)) return;
    const element = find(target);
    if (!element) return;
    const press = { x: event.clientX, y: event.clientY, target };
    element.dataset.holding = '';
    holding = { element, press, pointer: event.pointerId, touch: event.pointerType !== 'mouse', timer: window.setTimeout(() => { stop(); armed = true; onHeld(press); }, HOLD_TO_MOVE_MS) };
  };
  const move = (event: PointerEvent) => {
    if (holding && event.pointerId === holding.pointer && Math.hypot(event.clientX - holding.press.x, event.clientY - holding.press.y) > SLOP) stop();
  };
  const end = () => { stop(); armed = false; };
  const scroll = (event: TouchEvent) => { if (armed && event.cancelable) event.preventDefault(); };
  // O toque longo abriria o menu do navegador antes dos dois segundos.
  const menu = (event: Event) => { if (holding?.touch || armed) event.preventDefault(); };

  root.addEventListener('pointerdown', down);
  root.addEventListener('touchmove', scroll, { passive: false });
  root.addEventListener('contextmenu', menu);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  window.addEventListener('blur', end);
  return () => {
    end();
    root.removeEventListener('pointerdown', down);
    root.removeEventListener('touchmove', scroll);
    root.removeEventListener('contextmenu', menu);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    window.removeEventListener('blur', end);
  };
}

/**
 * Faz a grade de cartões (react-grid-layout) esperar o mesmo tempo. Ela começa a mover já no `mousedown` ou `touchstart` da
 * alça: aqui o evento é retido e só reenviado quando a espera termina.
 */
export function holdGridHandles(root: HTMLElement, handle: string): () => void {
  let start: MouseEvent | TouchEvent | null = null;
  let passing = false;
  const find = (target: Element) => target.closest<HTMLElement>(handle);
  const retain = (event: MouseEvent | TouchEvent) => {
    const target = event.target as Element;
    if (passing || target.closest(CONTROLS) || !find(target)) return;
    event.stopPropagation();
    start = event;
  };
  root.addEventListener('mousedown', retain, true);
  root.addEventListener('touchstart', retain, { capture: true, passive: true });
  const release = onPressHeld(root, find, ({ x, y, target }) => {
    if (!start) return;
    passing = true;
    try {
      target.dispatchEvent(start.type === 'touchstart'
        ? new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [...(start as TouchEvent).touches], targetTouches: [...(start as TouchEvent).targetTouches], changedTouches: [...(start as TouchEvent).changedTouches] })
        : new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window, button: 0, buttons: 1, clientX: x, clientY: y }));
    } finally { passing = false; start = null; }
    const element = find(target);
    if (!element) return;
    element.dataset.held = '';
    const drop = () => {
      delete element.dataset.held;
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', drop);
    };
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
  });
  return () => {
    release();
    root.removeEventListener('mousedown', retain, true);
    root.removeEventListener('touchstart', retain, true);
  };
}
