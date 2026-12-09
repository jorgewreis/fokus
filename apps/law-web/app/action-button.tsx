'use client';

import Button from '@atlaskit/button/default/button';
import type { ComponentProps } from 'react';

type Props = ComponentProps<typeof Button>;

/** Aparências sem moldura (ícone, link, discreto) ficam fora da altura padrão de 36px. */
const FRAMELESS = new Set(['subtle', 'link', 'subtle-link']);

/**
 * Botão de ação com texto: altura de 36px e raio de 6px (atributo `data-testid="law-action"`, ver controls.css).
 * O Atlaskit não aceita className; o atributo é o gancho explícito do CSS. Usar este componente em vez de
 * importar o botão do Atlaskit diretamente.
 */
export default function ActionButton({ appearance, testId, ...rest }: Props) {
  const framed = !FRAMELESS.has(String(appearance));
  return <Button appearance={appearance} testId={testId ?? (framed ? 'law-action' : undefined)} {...rest} />;
}
