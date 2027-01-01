/**
 * Política de conteúdo do Law (Content-Security-Policy), aplicada, e não só observada.
 *
 * Só roda o script que leva o número sorteado para aquela página (`nonce`) ou o que um deles carregar (`strict-dynamic`): um trecho colado
 * num nome, num assunto ou num andamento não tem o número e não roda. O estilo em linha continua permitido, porque a tela grava medidas e
 * cores em `style`, e estilo não executa nada.
 */
export type ContentOrigins = { connect?: string | undefined; images: readonly string[]; frame?: string | undefined; ancestors: readonly string[] };

const NONCE = '{nonce}';
const FORM = "form-action 'self'";

/** A parte que não muda de uma página para outra. Montada no build, com as origens daquele ambiente. */
export function policyTemplate({ connect, images, frame, ancestors }: ContentOrigins, development = false): string {
  return [
    "default-src 'self'",
    // O `eval` é das ferramentas do React em desenvolvimento; o build de produção nunca o leva.
    `script-src 'self' 'nonce-${NONCE}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ''}`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    ["img-src 'self' data: blob:", ...images].join(' '),
    "font-src 'self' data:",
    ["connect-src 'self'", ...(connect ? [connect] : [])].join(' '),
    `frame-src ${frame ?? "'none'"}`,
    "object-src 'none'",
    "base-uri 'self'",
    FORM,
    ancestors.length > 0 ? `frame-ancestors 'self' ${ancestors.join(' ')}` : "frame-ancestors 'none'",
  ].join('; ');
}

const originOf = (value: string | undefined): string | null => {
  try { return value ? new URL(value).origin : null; } catch { return null; }
};

/**
 * A política de uma página. A entrada de suporte envia um formulário que termina no login do Cloud, e o navegador aplica `form-action` também ao
 * redirecionamento: só nela a origem do Cloud entra.
 */
export function pagePolicy(template: string, nonce: string, pathname: string, identityIssuer: string | undefined): string {
  const policy = template.replace(NONCE, nonce);
  const issuer = pathname === '/auth/support' ? originOf(identityIssuer) : null;
  return issuer ? policy.replace(FORM, `${FORM} ${issuer}`) : policy;
}
