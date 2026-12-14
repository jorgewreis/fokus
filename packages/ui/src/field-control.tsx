import { useId, type ReactNode } from 'react';

/** O que o controle recebe do `Field`: o id que o rótulo aponta e as ligações com a ajuda e o erro. */
export type FieldControlProps = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string };

export type FieldProps = {
  label: ReactNode;
  /** Ajuda curta abaixo do controle, lida pelo leitor de tela depois do nome (não faz parte dele). */
  hint?: ReactNode;
  /** Mensagem de erro; presente, marca o controle como inválido. */
  error?: ReactNode;
  /** Anuncia o erro assim que aparece (`role="alert"`), para a validação que roda ao sair do campo. */
  announceError?: boolean;
  className?: string;
  hintClassName?: string;
  errorClassName?: string;
  children: (control: FieldControlProps) => ReactNode;
};

/**
 * Campo de formulário (Etapa 3b): rótulo, controle, ajuda e erro. O rótulo aponta o controle por `htmlFor`, então o
 * nome do campo é só o rótulo; ajuda e erro entram por `aria-describedby`. Antes cada tela punha tudo dentro do
 * `<label>`, e o leitor de tela lia o erro e a ajuda como parte do nome ("CPF Informe o CPF.").
 */
export function Field({ label, hint, error, announceError, className, hintClassName = 'field-hint', errorClassName = 'panel-error', children }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={className}>
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(error ? { 'aria-invalid': true } as const : {}), ...(describedBy ? { 'aria-describedby': describedBy } : {}) })}
      {hint ? <span className={hintClassName} id={hintId}>{hint}</span> : null}
      {error ? <span className={errorClassName} id={errorId} role={announceError ? 'alert' : undefined}>{error}</span> : null}
    </div>
  );
}
