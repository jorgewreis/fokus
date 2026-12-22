'use client';

import { useEffect, type RefObject } from 'react';
import { ambientAt, lerpAngle, lightAt, REST, springStep, tiltAt, type Point, type Rect, type Spring } from './nav-light';

const PERSPECTIVE_PX = 1400;
/** Curso do corte diagonal do vidro de um lado a outro, em px. */
const SHEEN_PX = 40;

/**
 * Luz e inclinação do menu (REI-878). Um laço por quadro lê o ponteiro e grava direto no painel: nada passa pelo React.
 * O retângulo do painel é medido só quando ele muda de tamanho. No tema claro, e para quem pede menos movimento, não há
 * inclinação nem luz ambiente, e o laço dorme assim que a luz para. `tilt` é falso na gaveta do celular.
 */
export function useNavLight(ref: RefObject<HTMLElement | null>, tilt: boolean): void {
  useEffect(() => {
    const panel = ref.current;
    const rim = panel?.querySelector<HTMLElement>('.law-navigation__rim');
    const shine = panel?.querySelector<HTMLElement>('.law-navigation__shine');
    const spot = shine?.querySelector<HTMLElement>('span');
    const orb = panel?.querySelector<HTMLElement>('.law-navigation__orb');
    if (!panel || !rim || !shine || !spot) return undefined;

    const root = document.documentElement;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarse = window.matchMedia('(pointer: coarse)');
    const contrast = window.matchMedia('(forced-colors: active)');
    let rect: Rect = { left: 0, top: 0, width: 0, height: 0 };
    let pointer: Point | null = null;
    let busy = false;
    let frame = 0;
    let last = 0;
    let angle: number = REST.angle;
    let [x, y, tiltX, tiltY]: Spring[] = [REST.x, REST.y, 0, 0].map((value) => ({ value, speed: 0 })) as [Spring, Spring, Spring, Spring];

    const draw = (now: number) => {
      frame = 0;
      if (rect.width === 0) return;
      const seconds = last ? (now - last) / 1000 : 0;
      last = now;
      const dark = root.dataset.lawTheme === 'dark';
      const calm = reduced.matches || contrast.matches;
      const ambient = dark && !calm;
      const light = lightAt(ambient ? ambientAt(now) : REST, pointer, rect);
      const lean = ambient && tilt && !busy && !coarse.matches ? tiltAt(pointer, rect) : { x: 0, y: 0 };
      const move = (spring: Spring, target: number, rate: number, ratio: number) => (calm ? { value: target, speed: 0 } : springStep(spring, target, seconds, rate, ratio));
      [x, y] = [move(x!, light.x, 18, 1), move(y!, light.y, 18, 1)];
      [tiltX, tiltY] = [move(tiltX!, lean.x, 10.5, 0.85), move(tiltY!, lean.y, 10.5, 0.85)];
      angle = calm ? light.angle : lerpAngle(angle, light.angle, Math.min(1, seconds * 8));

      const resting = Math.abs(x.value - light.x) + Math.abs(y.value - light.y) < 0.002
        && Math.abs(tiltX.value - lean.x) + Math.abs(tiltY.value - lean.y) < 0.02 && Math.abs(tiltY.speed) < 0.1;
      if (resting && lean.y === 0) [tiltX, tiltY] = [{ value: 0, speed: 0 }, { value: 0, speed: 0 }];
      // Plano de verdade, sem transformação: o texto volta à nitidez normal.
      const flat = tiltX.value === 0 && tiltY.value === 0;
      panel.style.transform = flat ? '' : `perspective(${PERSPECTIVE_PX}px) rotateX(${tiltX.value.toFixed(2)}deg) rotateY(${tiltY.value.toFixed(2)}deg)`;
      panel.style.willChange = flat ? '' : 'transform';
      spot.style.transform = `translate(${(x.value * rect.width).toFixed(1)}px, ${(y.value * rect.height).toFixed(1)}px)`;
      shine.style.setProperty('--nav-sheen', `${((x.value - REST.x) * SHEEN_PX).toFixed(1)}px`);
      orb?.style.setProperty('--nav-orb', `${Math.round(20 + x.value * 40)}%`);
      // Em graus inteiros, a borda só é repintada quando a diferença se vê.
      rim.style.setProperty('--nav-angle', `${Math.round(angle)}deg`);
      const turned = Math.abs(lerpAngle(angle, light.angle, 0.5) - angle) < 0.3;
      if (ambient || !resting || !turned) wake();
      else last = 0;
    };
    function wake() { if (!frame) frame = requestAnimationFrame(draw); }

    const measure = () => {
      // Sem a inclinação, que deformaria a medida.
      const { transform } = panel.style;
      panel.style.transform = 'none';
      const { left, top, width, height } = panel.getBoundingClientRect();
      panel.style.transform = transform;
      rect = { left, top, width, height };
      wake();
    };
    // Lido com atenção (teclado dentro do menu ou lista da conta aberta), o painel fica plano.
    const watchUse = () => { busy = panel.matches(':has(:focus-visible)') || panel.querySelector('[aria-haspopup][aria-expanded="true"]') !== null; wake(); };
    const follow = (event: PointerEvent) => { pointer = { x: event.clientX, y: event.clientY }; wake(); };
    const release = (event: PointerEvent) => { if (event.pointerType === 'touch') { pointer = null; wake(); } };
    const leave = () => { pointer = null; wake(); };

    const events = new AbortController();
    const passive = { passive: true, signal: events.signal };
    window.addEventListener('pointermove', follow, passive);
    window.addEventListener('pointerup', release, passive);
    window.addEventListener('pointercancel', release, passive);
    window.addEventListener('resize', measure, passive);
    root.addEventListener('pointerleave', leave, passive);
    panel.addEventListener('focusin', watchUse, passive);
    // No focusout o foco ainda não chegou ao destino.
    panel.addEventListener('focusout', () => queueMicrotask(watchUse), passive);
    for (const query of [reduced, coarse, contrast]) query.addEventListener('change', wake, passive);
    const size = new ResizeObserver(measure);
    size.observe(panel);
    const menus = new MutationObserver(watchUse);
    menus.observe(panel, { subtree: true, attributeFilter: ['aria-expanded'] });
    const theme = new MutationObserver(wake);
    theme.observe(root, { attributeFilter: ['data-law-theme'] });
    watchUse();
    return () => { events.abort(); size.disconnect(); menus.disconnect(); theme.disconnect(); cancelAnimationFrame(frame); };
  }, [ref, tilt]);
}
