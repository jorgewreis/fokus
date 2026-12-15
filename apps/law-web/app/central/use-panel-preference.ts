'use client';

import { useEffect, useRef, useState } from 'react';
import { lawSend } from '../../lib/law-api';

export function usePanelPreference<Layout, Settings>(
  path: string,
  defaults: () => Layout,
  read: () => Promise<{ layout: Layout; settings: Settings }>,
) {
  const [layout, setLayout] = useState(defaults);
  const [settings, setSettings] = useState<Settings>();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [usingDefault, setUsingDefault] = useState(false);
  const [reading, setReading] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const saveQueue = useRef(Promise.resolve());
  const latestSave = useRef(0);

  useEffect(() => {
    let active = true;
    void read().then((result) => {
      if (!active) return;
      setLayout(result.layout);
      setSettings(result.settings);
      setLoaded(true);
      setUsingDefault(false);
      setReading(false);
    }, () => {
      if (!active) return;
      setUsingDefault(true);
      setReading(false);
    });
    return () => { active = false; };
  }, [attempt, read]);

  function retryRead() {
    setReading(true);
    setAttempt((current) => current + 1);
  }

  function commit(next: Layout) {
    if (!loaded) return;
    setLayout(next);
    setSaveFailed(false);
    const revision = ++latestSave.current;
    saveQueue.current = saveQueue.current.then(async () => {
      try {
        await lawSend('PUT', path, next);
      } catch {
        // Uma falha antiga não invalida um rascunho mais recente que já entrou na fila.
        if (revision === latestSave.current) setSaveFailed(true);
      }
    });
  }

  return { layout, settings, setSettings, loaded, usingDefault, reading, saveFailed, commit, retryRead, retrySave: () => commit(layout) };
}
