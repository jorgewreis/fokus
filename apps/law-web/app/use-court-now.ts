'use client';

import { useEffect, useState } from 'react';

/** O momento atual, relido a cada 30 s: o dia e a saudação viram sozinhos no fuso da unidade. */
export function useCourtNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
