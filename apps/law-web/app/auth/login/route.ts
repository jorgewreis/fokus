import { startOidcLogin } from '../oidc-start';

export const runtime = 'nodejs';
// Lê a configuração do OIDC a cada pedido, nunca de um resultado gerado no build.
export const dynamic = 'force-dynamic';

export async function GET() {
  return startOidcLogin();
}
