'use client';

import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ChangeEvent, type ReactNode } from 'react';

export type ButtonAppearance = 'primary' | 'default' | 'subtle' | 'danger' | 'warning';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> {
  /** Peso visual: `primary` para a ação principal, `subtle` sem moldura, `danger` para o que apaga ou desfaz. */
  appearance?: ButtonAppearance;
  isDisabled?: boolean;
  /** Mostra o giro do Fokus Styles e marca o botão como ocupado (`aria-busy`), sem tirá-lo da ordem do teclado. */
  isLoading?: boolean;
  testId?: string;
}

const APPEARANCE_CLASS: Record<ButtonAppearance, string | null> = {
  primary: 'fs-btn-primary',
  default: null,
  subtle: 'fs-btn-subtle',
  danger: 'fs-btn-danger',
  warning: 'fs-btn-warning',
};

/** As classes do botão, separadas para os testes e para quem precisa estilizar um `<a>` como botão. */
export function buttonClassName(appearance: ButtonAppearance = 'default', className?: string): string {
  return ['fs-btn', APPEARANCE_CLASS[appearance], className].filter(Boolean).join(' ');
}

/**
 * Botão nativo com as classes `fs-btn` do Fokus Styles. Substitui o botão do Atlaskit com as mesmas props
 * (`appearance`, `isDisabled`, `testId`), e por padrão é `type="button"`: dentro de um formulário, só envia quem
 * pede `type="submit"`.
 */
export function Button({ appearance = 'default', isDisabled, isLoading, testId, className, type = 'button', children, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={buttonClassName(appearance, className)}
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

/** Caixa de seleção nativa com o desenho `fs-check` do Fokus Styles; o rótulo é um `<label>` ligado ao campo. */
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
