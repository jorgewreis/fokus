import type { ReactNode } from 'react';

export type EmptyIllustrationKind = 'workspace' | 'search' | 'tasks' | 'processes' | 'people' | 'inbox' | 'cards';

/*
 * Ilustrações leves dos estados vazios, em traço, desenhadas para 120×96. Usam só classes, e as cores vêm dos
 * tokens do app (`--law-illus-*`). Não dependem do cliente e entram animadas por CSS uma vez, sem laço: o
 * fundo cresce, o desenho sobe e o detalhe de destaque aparece por último. Ficam fora da árvore de
 * acessibilidade; quem descreve o estado é o título do EmptyState.
 */
const art: Record<EmptyIllustrationKind, ReactNode> = {
  workspace: (
    <>
      <path className="law-illus__paper" d="M30 34h22l6 7h32a4 4 0 0 1 4 4v29a4 4 0 0 1-4 4H30a4 4 0 0 1-4-4V38a4 4 0 0 1 4-4Z" />
      <path className="law-illus__line" d="M26 50h68" />
      <g className="law-illus__accent-group"><circle className="law-illus__accent" cx="86" cy="30" r="9" /><path className="law-illus__on-accent" d="M86 26v8M82 30h8" /></g>
    </>
  ),
  search: (
    <>
      <circle className="law-illus__paper" cx="54" cy="46" r="20" />
      <path className="law-illus__line" d="M68 61l14 14" />
      <path className="law-illus__line law-illus__line--soft" d="M44 42a11 11 0 0 1 10-7" />
      <g className="law-illus__accent-group"><path className="law-illus__accent-stroke" d="M88 26v8M84 30h8M30 70v6M27 73h6" /></g>
    </>
  ),
  tasks: (
    <>
      <rect className="law-illus__paper" x="36" y="24" width="48" height="58" rx="5" />
      <rect className="law-illus__line" x="50" y="19" width="20" height="9" rx="3" />
      <path className="law-illus__line law-illus__line--soft" d="M56 44h18M56 56h18M56 68h12" />
      <g className="law-illus__accent-group"><path className="law-illus__accent-stroke" d="M44 44l3 3 5-6M44 56l3 3 5-6" /></g>
    </>
  ),
  processes: (
    <>
      <rect className="law-illus__paper law-illus__paper--back" x="44" y="18" width="42" height="54" rx="4" />
      <rect className="law-illus__paper" x="34" y="26" width="42" height="54" rx="4" />
      <path className="law-illus__line law-illus__line--soft" d="M42 40h26M42 50h26M42 60h16" />
      <g className="law-illus__accent-group"><circle className="law-illus__accent" cx="72" cy="74" r="8" /><path className="law-illus__on-accent" d="M69 74l2 2 4-4" /></g>
    </>
  ),
  people: (
    <>
      <circle className="law-illus__paper" cx="48" cy="40" r="10" />
      <path className="law-illus__paper" d="M30 76c0-11 8-19 18-19s18 8 18 19Z" />
      <circle className="law-illus__paper law-illus__paper--back" cx="74" cy="44" r="8" />
      <path className="law-illus__paper law-illus__paper--back" d="M62 76c0-9 5-15 12-15s14 6 14 15Z" />
      <g className="law-illus__accent-group"><circle className="law-illus__accent" cx="86" cy="28" r="6" /></g>
    </>
  ),
  inbox: (
    <>
      <path className="law-illus__paper" d="M26 56l10-22h48l10 22v18a4 4 0 0 1-4 4H30a4 4 0 0 1-4-4Z" />
      <path className="law-illus__line" d="M26 56h20l4 7h20l4-7h20" />
      <g className="law-illus__accent-group"><rect className="law-illus__accent" x="48" y="16" width="24" height="17" rx="2" /><path className="law-illus__on-accent" d="M49 18l11 8 11-8" /></g>
    </>
  ),
  cards: (
    <>
      <rect className="law-illus__paper" x="28" y="24" width="30" height="24" rx="4" />
      <rect className="law-illus__paper" x="62" y="24" width="30" height="24" rx="4" />
      <rect className="law-illus__paper" x="28" y="52" width="30" height="24" rx="4" />
      <g className="law-illus__accent-group"><rect className="law-illus__accent law-illus__accent--dashed" x="62" y="52" width="30" height="24" rx="4" /><path className="law-illus__accent-stroke" d="M77 59v10M72 64h10" /></g>
    </>
  ),
};

export function EmptyIllustration({ kind }: { kind: EmptyIllustrationKind }) {
  return (
    <svg className={`law-illus law-illus--${kind}`} viewBox="0 0 120 96" width="120" height="96" aria-hidden="true" focusable="false">
      <ellipse className="law-illus__halo" cx="60" cy="50" rx="48" ry="40" />
      <g className="law-illus__art">{art[kind]}</g>
    </svg>
  );
}
