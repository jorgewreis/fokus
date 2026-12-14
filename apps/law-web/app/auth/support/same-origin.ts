/**
 * Defesa contra envio do formulário de suporte a partir de outro site (REI-791, I6).
 *
 * Atrás do proxy, request.url traz a origem interna, então a origem pública vem do endereço de retorno
 * registrado no Cloud (CLOUD_OIDC_REDIRECT_URI), o mesmo critério do callback. Os navegadores atuais
 * mandam Origin em todo POST; sem ele, vale Sec-Fetch-Site. Sem nenhum dos dois, a chamada é recusada.
 */
export function isSameOriginPost(headers: Headers, redirectUri: string | undefined): boolean {
  if (!redirectUri) return false;
  let expected: string;
  try {
    expected = new URL(redirectUri).origin;
  } catch {
    return false;
  }
  const origin = headers.get('origin');
  if (origin !== null) return origin === expected;
  return headers.get('sec-fetch-site') === 'same-origin';
}
