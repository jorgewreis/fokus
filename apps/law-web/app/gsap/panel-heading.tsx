'use client';

import { useRef } from 'react';
import { useTitleReveal } from './use-gsap';

type Props = { text: string; id?: string; className?: string };

/**
 * Título de painel revelado com SplitText. A chave é o texto: um título novo é um elemento novo, e o React
 * nunca atualiza um nó de texto que o SplitText trocou.
 */
export function PanelHeading(props: Props) {
  return <Heading key={props.text} {...props} />;
}

function Heading({ text, id, className }: Props) {
  const ref = useRef<HTMLHeadingElement>(null);
  useTitleReveal(ref);
  return <h2 ref={ref} id={id} className={className}>{text}</h2>;
}
