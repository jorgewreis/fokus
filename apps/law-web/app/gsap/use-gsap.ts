'use client';

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { gsapForNow } from './load';

type Kit = NonNullable<ReturnType<typeof gsapForNow>>;
type FlipState = ReturnType<Kit['Flip']['getState']>;

/**
 * Revela um título palavra por palavra com SplitText e, no fim, desfaz a divisão: o título volta a ser só texto.
 * Durante a animação o SplitText põe o texto inteiro em aria-label e esconde as palavras do leitor de tela.
 * Em layout effect, antes da pintura: o título nunca aparece inteiro para depois sumir.
 * data-reveal diz o que aconteceu: running, done ou skip (movimento reduzido ou GSAP ainda não carregado).
 */
export function useTitleReveal(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const kit = gsapForNow();
    if (!kit || !element.textContent?.trim()) { element.dataset.reveal = 'skip'; return; }
    const tokens = kit.motion();
    const context = kit.gsap.context(() => {
      const split = kit.SplitText.create(element, { type: 'words', aria: 'auto' });
      element.dataset.reveal = 'running';
      kit.gsap.from(split.words, {
        opacity: 0, yPercent: 40, duration: tokens.base, ease: tokens.ease, stagger: tokens.stagger,
        onComplete: () => { split.revert(); element.dataset.reveal = 'done'; },
      });
    });
    return () => context.revert();
  }, [ref]);
}

/** Tira o que o DrawSVG pôs no estilo: o tracejado volta a ser o dos atributos que o React escreve. */
function release(element: SVGElement) {
  element.style.removeProperty('stroke-dasharray');
  element.style.removeProperty('stroke-dashoffset');
  element.style.removeProperty('transition');
}

/** Desenha uma linha da esquerda para a direita com DrawSVG, ao montar e sempre que `key` muda (outro período). */
export function useDrawLine(ref: RefObject<SVGGeometryElement | null>, key: string) {
  useLayoutEffect(() => {
    const line = ref.current;
    const kit = line ? gsapForNow() : null;
    if (!line || !kit) return;
    const tokens = kit.motion();
    const tween = kit.gsap.fromTo(line, { drawSVG: '0%' }, { drawSVG: '100%', duration: tokens.slow, ease: tokens.ease, onComplete: () => release(line) });
    return () => { tween.kill(); release(line); };
  }, [ref, key]);
}

/**
 * Desenha os arcos de um anel ou de uma rosca em sequência, no sentido horário, ao montar. Cada arco diz onde
 * começa e termina em data-arc-start e data-arc-end (percentuais). O tempo de cada arco é proporcional ao seu
 * tamanho, e uma única curva conduz o conjunto: parece um traço só. Mudanças de dado depois disso ficam com a
 * transição CSS de stroke-dasharray, desligada só durante o desenho.
 */
export function useDrawArcs(ref: RefObject<SVGSVGElement | null>) {
  useLayoutEffect(() => {
    const svg = ref.current;
    const kit = svg ? gsapForNow() : null;
    if (!svg || !kit) return;
    const arcs = Array.from(svg.querySelectorAll<SVGGeometryElement>('[data-arc-start]'))
      .map((arc) => ({ arc, start: Number(arc.dataset.arcStart), end: Number(arc.dataset.arcEnd) }))
      .filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end) && end > start);
    if (arcs.length === 0) return;
    const tokens = kit.motion();
    const total = arcs.reduce((sum, { start, end }) => sum + (end - start), 0);
    const timeline = kit.gsap.timeline({ paused: true });
    for (const { arc, start, end } of arcs) {
      arc.style.transition = 'none';
      timeline.fromTo(arc, { drawSVG: `${start}% ${start}%` }, { drawSVG: `${start}% ${end}%`, duration: (end - start) / total, ease: 'none' });
    }
    const drive = kit.gsap.to(timeline, {
      progress: 1, duration: tokens.slow, ease: tokens.ease,
      onComplete: () => arcs.forEach(({ arc }) => release(arc)),
    });
    return () => { drive.kill(); timeline.kill(); arcs.forEach(({ arc }) => release(arc)); };
  }, [ref]);
}

/**
 * Flip para listas que o usuário filtra: chame a função devolvida logo antes de mudar o filtro. Ela guarda onde
 * estão os itens com data-flip-id; depois da renderização, cada item que ficou desliza da posição antiga para a
 * nova, e os que entraram aparecem com fade. Um filtro trocado no meio do movimento parte de onde os itens estão.
 */
export function useFlipReflow(scope: RefObject<HTMLElement | null>) {
  const pending = useRef<FlipState | null>(null);
  const running = useRef<ReturnType<Kit['Flip']['from']> | null>(null);

  function capture() {
    const root = scope.current;
    const kit = root ? gsapForNow() : null;
    if (!root || !kit) return;
    pending.current = kit.Flip.getState(root.querySelectorAll('[data-flip-id]'));
    // Depois de guardar as posições visíveis: termina o movimento anterior para medir o layout novo sem sobras.
    running.current?.progress(1).kill();
    running.current = null;
  }

  useLayoutEffect(() => {
    const state = pending.current;
    const root = scope.current;
    const kit = state && root ? gsapForNow() : null;
    if (!state || !root || !kit) return;
    pending.current = null;
    const tokens = kit.motion();
    running.current = kit.Flip.from(state, {
      targets: root.querySelectorAll('[data-flip-id]'),
      duration: tokens.base, ease: tokens.ease, prune: true,
      onEnter: (entering) => kit.gsap.fromTo(entering, { opacity: 0 }, { opacity: 1, duration: tokens.fast, delay: tokens.fast / 2 }),
    });
  });

  useEffect(() => () => { running.current?.kill(); }, []);
  return capture;
}
