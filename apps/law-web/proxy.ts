import { NextResponse, type NextRequest } from 'next/server';
import { legacyPage } from './app/legacy';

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
export function proxy(request: NextRequest) {
  const key = decodeURIComponent(request.nextUrl.pathname.slice('/legado/'.length));
  if (legacyPage(key)) return NextResponse.next();
  return new NextResponse(NOT_FOUND_PAGE, {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export const config = {
  matcher: '/legado/:chave',
};
