'use client';

import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ChangeEvent, type ReactNode } from 'react';

/**
 * O que o botão faz (REI-930, aprovado em 23/12/2026). A ação define o grupo, e o grupo define a cor; o ícone é o da ação.
 * As cores e os ícones ficam em `apps/law-web/app/buttons.css`; a regra de uso, em `docs/design/botoes.md`.
 */
export const BUTTON_GROUPS = {
  cadastrar: ['create', 'advance'],
  confirmar: ['confirm'],
  excluir: ['delete', 'delete-final'],
  interromper: ['interrupt'],
  consultar: ['open', 'edit', 'export', 'retry', 'mark', 'add'],
  voltar: ['back', 'cancel', 'step'],
  limpar: ['clear'],
} as const;
export type ButtonAction = (typeof BUTTON_GROUPS)[keyof typeof BUTTON_GROUPS][number];

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> {
  /** Obrigatória em botão com texto. Só o botão de ícone, com `aria-label`, fica sem ela e sai sem moldura. */
  action?: ButtonAction;
  /** Altura menor, para linhas de tabela e listas. */
  small?: boolean;
  isDisabled?: boolean;
  /** Mostra o giro do Fokus Styles e marca o botão como ocupado (`aria-busy`), sem tirá-lo da ordem do teclado. */
  isLoading?: boolean;
  testId?: string;
}

/** As classes do botão, separadas para os testes e para quem precisa estilizar um `<a>` como botão. */
export function buttonClassName(action?: ButtonAction, className?: string, small = false): string {
  return ['fs-btn', action ? `act-${action}` : 'fs-btn-subtle', small && 'act-sm', className].filter(Boolean).join(' ');
}

/**
 * Botão nativo com as classes `fs-btn` do Fokus Styles, por padrão `type="button"`: dentro de um formulário, só envia
 * quem pede `type="submit"`.
 */
export function Button({ action, small, isDisabled, isLoading, testId, className, type = 'button', children, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={buttonClassName(action, className, small)}
      disabled={isDisabled}
      aria-busy={isLoading || undefined}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

export interface CheckboxProps {
  label: ReactNode;
  isChecked?: boolean;
  /** Estado misto (parte das linhas marcada). Só existe como propriedade do elemento, por isso vai por efeito. */
  isIndeterminate?: boolean;
  isDisabled?: boolean;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  name?: string;
  value?: string;
  className?: string;
}

/** Caixa de seleção nativa; o desenho vem de `controls.css`, igual ao de toda caixa do Law. O rótulo é um `<label>` ligado ao campo. */
export function Checkbox({ label, isChecked, isIndeterminate = false, isDisabled, onChange, name, value, className }: CheckboxProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current) input.current.indeterminate = isIndeterminate;
  }, [isIndeterminate]);
  return (
    <span className={['fs-check', className].filter(Boolean).join(' ')}>
      <input
        ref={input}
        id={id}
        className="fs-check-input"
        type="checkbox"
        checked={isChecked ?? false}
        disabled={isDisabled}
        onChange={onChange ?? (() => undefined)}
        name={name}
        value={value}
      />
      <label className="fs-check-label" htmlFor={id}>{label}</label>
    </span>
  );
}
