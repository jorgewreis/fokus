import { NextResponse, type NextRequest } from 'next/server';
import { legacyPage } from './app/legacy';
import { pagePolicy } from './lib/content-policy';

const NOT_FOUND_PAGE = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Tela não encontrada | Fokus Law</title></head>'
  + '<body><main><h1>Tela não encontrada</h1><p>Este endereço não corresponde a nenhuma tela do site antigo.</p><p><a href="/">Voltar ao início</a></p></main></body></html>';

/**
 * Lista fechada das telas do site antigo: uma chave desconhecida responde 404 antes de a página começar a ser enviada.
 *
 * Com a sessão lida no servidor, as páginas ficam dinâmicas e o loading.tsx da raiz começa a ser enviado antes de a
 * página rodar. Um notFound() dentro dela chegaria tarde e manteria o status 200 (documentação do Next, "Status codes").
 *
 * A resposta sai daqui mesmo, sem reescrever para outra rota. Atrás do nginx, o request.url do proxy usa o host
 * "localhost" e o roteador compara com o HOSTNAME do servidor (127.0.0.1). Com os dois diferentes, o Next trata a
 * reescrita como endereço externo e responde 500.
 */
function unknownLegacyPage(pathname: string): boolean {
  const key = /^\/legado\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (key === undefined) return false;
  try { return !legacyPage(decodeURIComponent(key)); } catch { return true; }
}

/**
 * Toda página sai com a política de conteúdo e um número novo. O Next lê o número no cabeçalho do pedido e o põe nos próprios scripts;
 * o layout o usa no script do tema. O valor que viesse do navegador é sempre trocado.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString('base64');
  const policy = pagePolicy(process.env.LAW_WEB_CONTENT_POLICY ?? '', nonce, pathname, process.env.CLOUD_OIDC_ISSUER);
  if (unknownLegacyPage(pathname)) {
    return new NextResponse(NOT_FOUND_PAGE, {
      status: 404,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': policy },
    });
  }
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}

export const config = {
  // Tudo, menos os arquivos do build. Não excluir por extensão: `/processos/qualquer.js` é página, e sairia sem a política.
  matcher: '/((?!_next/static/|_next/image).*)',
};
