'use client';

import { LazyMotion, MotionConfig } from 'motion/react';
import type { ReactNode } from 'react';

/** Marca posta no <html> quando o motor de animação termina de carregar. Antes disso, `m.*` aparece pronto, sem animar. */
export const MOTION_READY_ATTRIBUTE = 'data-motion';

const loadFeatures = () => import('./motion-features').then((features) => {
  document.documentElement.setAttribute(MOTION_READY_ATTRIBUTE, 'ready');
  return features.default;
});

/**
 * Motion for the whole app. `strict` makes a stray `motion.*` (which would pull the whole engine into the first
 * bundle) fail in development: components use `m.*` from `motion/react-m`. With reduced motion asked by the
 * system, Motion skips transform and layout animations and keeps opacity, as `motion.css` does for the rest.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

/** The spring of things that settle into place (a card reaching its column, the drop indicator). */
export const settleSpring = { type: 'spring', visualDuration: 0.22, bounce: 0.12 } as const;
