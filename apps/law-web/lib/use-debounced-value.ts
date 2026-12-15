'use client';

import { useEffect, useState } from 'react';

/**
 * O valor depois que ele para de mudar por `delayMs`: buscas digitadas leem o servidor uma vez, não a cada tecla.
 * Com atraso zero (campo vazio, por exemplo) o valor passa na hora, e uma busca antiga nunca reaparece depois.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  if (delayMs <= 0 && !Object.is(settled, value)) setSettled(value);
  useEffect(() => {
    if (delayMs <= 0) return undefined;
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return delayMs <= 0 ? value : settled;
}
