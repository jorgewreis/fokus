'use client';

import { useEffect, useState } from 'react';

const REFRESH_MS = 15_000;

/** The current instant, renewed while the component stays open. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
