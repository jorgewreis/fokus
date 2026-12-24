import { KpiNumber } from '@fokus/ui';
import { useState } from 'react';
import type { DueBadge } from './due-badge';

/** Selo de um módulo. O texto que o explica é a descrição do botão; quando o número aumenta, um anel pulsa uma vez. */
export function NavBadge({ badge }: { badge: DueBadge }) {
  const [seen, setSeen] = useState({ kind: badge.kind, value: badge.value, pulse: 0 });
  if (seen.kind !== badge.kind || seen.value !== badge.value) {
    setSeen({ kind: badge.kind, value: badge.value, pulse: seen.pulse + (seen.kind === badge.kind && badge.value > seen.value ? 1 : 0) });
  }
  return (
    <span className={`law-navigation__badge law-navigation__badge--${badge.kind}`} aria-hidden="true">
      <KpiNumber value={Math.min(badge.value, 99)} />{badge.value > 99 && '+'}
      {seen.pulse > 0 && <span key={seen.pulse} className="law-navigation__ring" />}
    </span>
  );
}
