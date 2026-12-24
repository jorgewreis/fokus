'use client';

import { useEffect, useRef } from 'react';
import { navScene } from './nav-light';
import './nav-scene.css';

/** A cena é lenta: 20 desenhos por segundo bastam, e sobra quadro para a inclinação do painel. */
const FRAME_MS = 50;
const PARTICLES = 24;
/** Deslocamento da fumaça de ponta a ponta, em px, no sentido oposto ao da luz. */
const PARALLAX_PX = 24;

type Particle = { x: number; y: number; size: number; speed: number; phase: number };
const spark = (): Particle => ({ x: 0.1 + Math.random() * 0.8, y: Math.random(), size: 0.5 + Math.random() * 1.1, speed: 6 + Math.random() * 12, phase: Math.random() * 2 * Math.PI });

/**
 * Fumaça, partículas e brilho sob o menu, no tema escuro (REI-881). A fumaça deriva por CSS; este laço só a desloca com a luz,
 * acende o brilho com a inclinação e desenha as partículas. Para com a aba oculta (o navegador não dá quadros) e com a cena
 * fora da tela. Com menos movimento pedido, nada se mexe. Sem partículas em toque e em economia de dados.
 */
export function NavScene() {
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = scene.current;
    if (!root) return undefined;
    const [smoke, floor] = [root.querySelector<HTMLElement>('.nav-scene__smoke')!, root.querySelector<HTMLElement>('.nav-scene__floor')!];
    const calm = window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
    const coarse = window.matchMedia('(pointer: coarse)');
    const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    const columns = [...root.querySelectorAll('canvas')].map((canvas) => ({ canvas, context: canvas.getContext('2d'), dust: Array.from({ length: PARTICLES / 2 }, spark) }));
    let [width, height, scale] = [0, 0, 1];
    let [frame, last, seen] = [0, 0, false];
    let at = { drift: NaN, glide: NaN, glow: NaN };

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - last < FRAME_MS) return;
      const seconds = Math.min(now - last, 200) / 1000;
      last = now;
      // Em pixels inteiros e só quando muda: são camadas grandes, e recompô-las pesa em computador sem placa de vídeo.
      const [drift, glide, glow] = [Math.round((0.5 - navScene.x) * PARALLAX_PX), Math.round((navScene.x - 0.5) * 30), Math.round((0.45 + 0.55 * navScene.lean) * 20) / 20];
      if (drift !== at.drift) smoke.style.transform = `translateX(${drift}px)`;
      if (glide !== at.glide) floor.style.transform = `translateX(${glide}px)`;
      if (glow !== at.glow) floor.style.opacity = String(glow);
      at = { drift, glide, glow };
      if (coarse.matches || saving) return;
      columns.forEach(({ context, dust }, side) => {
        if (!context) return;
        context.setTransform(scale, 0, 0, scale, 0, 0);
        context.clearRect(0, 0, width, height);
        context.fillStyle = 'white';
        // Perto da luz do painel, a poeira brilha mais.
        const near = Math.max(0, 1 - Math.abs(side - navScene.x) * 1.4);
        for (const particle of dust) {
          particle.y -= (particle.speed * seconds) / height;
          if (particle.y < -0.01) Object.assign(particle, spark(), { y: 1.01 });
          context.globalAlpha = (0.35 + 0.5 * near) * (0.6 + 0.4 * Math.sin(now / 900 + particle.phase));
          context.beginPath();
          context.arc(particle.x * width, particle.y * height, particle.size, 0, 2 * Math.PI);
          context.fill();
        }
      });
    };
    const run = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (seen && !calm.matches) frame = requestAnimationFrame(draw);
      else for (const { context } of columns) { context?.setTransform(1, 0, 0, 1, 0, 0); context?.clearRect(0, 0, width * scale, height * scale); }
    };
    const size = new ResizeObserver(() => {
      [width, height, scale] = [columns[0]!.canvas.clientWidth, columns[0]!.canvas.clientHeight, Math.min(window.devicePixelRatio || 1, 2)];
      for (const { canvas } of columns) Object.assign(canvas, { width: width * scale, height: height * scale });
      seen = height > 0;
      run();
    });
    size.observe(root);
    calm.addEventListener('change', run);
    return () => { cancelAnimationFrame(frame); size.disconnect(); calm.removeEventListener('change', run); };
  }, []);
  return (
    <div ref={scene} className="nav-scene" aria-hidden="true">
      <div className="nav-scene__smoke"><span /><span /><span /><span /></div>
      <canvas className="nav-scene__dust" />
      <canvas className="nav-scene__dust" />
      <span className="nav-scene__floor" />
    </div>
  );
}
