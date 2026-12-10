'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { landingPath } from './modules';
import { useLawSession } from './session-context';

/** A raiz abre o painel do primeiro módulo que o perfil pode usar (REI-699). */
export default function HomePage() {
  const { authorization } = useLawSession();
  const router = useRouter();
  const target = landingPath(authorization?.moduleEnabled ? authorization.permissions : []);
  useEffect(() => { router.replace(target); }, [router, target]);
  return <div className="route-state fs-card" role="status"><span className="route-state__spinner" aria-hidden="true" /> Abrindo o painel…</div>;
}
