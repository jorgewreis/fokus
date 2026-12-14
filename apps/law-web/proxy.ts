import { NextResponse, type NextRequest } from 'next/server';
import { legacyPage } from './app/legacy';

/**
 * Lista fechada das telas do site antigo: uma chave desconhecida responde 404 antes de a página começar a ser enviada.
 *
 * Com a sessão lida no servidor, as páginas ficam dinâmicas e o loading.tsx da raiz começa a ser enviado antes da
 * página rodar. Um notFound() dentro dela chegaria tarde e manteria o status 200 (documentação do Next, "Status
 * codes"). Aqui a decisão vem antes: a chave fora da lista é reescrita para um caminho sem rota, que o roteador
 * responde com 404 e com a página not-found da aplicação.
 */
export function proxy(request: NextRequest) {
  const key = decodeURIComponent(request.nextUrl.pathname.slice('/legado/'.length));
  if (legacyPage(key)) return NextResponse.next();
  return NextResponse.rewrite(new URL('/legado/-/fora-da-lista', request.url));
}

export const config = {
  matcher: '/legado/:chave',
};
