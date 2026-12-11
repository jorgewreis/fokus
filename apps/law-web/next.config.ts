import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// Origens autorizadas a embutir o módulo num iframe (ex.: o shell do site da Vara). Lido no build.
// Vazio mantém o módulo inemoldurável: frame-ancestors 'none' e X-Frame-Options DENY.
const frameAncestors = (process.env.LAW_WEB_FRAME_ANCESTORS ?? '')
  .split(/\s+/)
  .filter(Boolean)
  .map((value) => {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.origin !== value) {
      throw new Error(`LAW_WEB_FRAME_ANCESTORS aceita apenas origens https, sem caminho: ${value}`);
    }
    return url.origin;
  });

const frameHeaders = frameAncestors.length > 0
  ? [{ key: 'Content-Security-Policy', value: `frame-ancestors 'self' ${frameAncestors.join(' ')}` }]
  : [
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
      { key: 'X-Frame-Options', value: 'DENY' },
    ];

const legacyRoutes: ReadonlyArray<readonly [string, string]> = [
  ['/central', '/expedicoes'],
  ['/tasks', '/expedicoes/tarefas'],
  ['/analytics', '/expedicoes/relatorios'],
  ['/spaces', '/expedicoes/configuracao/espacos'],
  ['/templates', '/expedicoes/configuracao/modelos'],
  ['/hierarchy', '/expedicoes/configuracao/hierarquia'],
  ['/settings/expedition-options', '/expedicoes/configuracao/origem'],
  ['/processes', '/processos/acervo'],
  ['/processos/lista', '/processos/acervo'],
  ['/processes/new', '/processos/novo'],
  ['/settings/sectors', '/sistema/setores'],
  ['/processos/configuracao/setores', '/sistema/setores'],
  ['/settings/permissions', '/sistema/usuarios'],
  ['/audit', '/sistema/auditoria'],
];

const nextConfig: NextConfig = {
  transpilePackages: ['@fokus/ui'],
  // Build autocontido para publicar só o artefato no servidor, sem npm install lá.
  output: process.env.LAW_WEB_STANDALONE === 'true' ? 'standalone' : undefined,
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  // REI-699: as rotas passam a seguir os módulos (Expedições, Processos, Pessoas, Sistema).
  // As antigas redirecionam de forma permanente para manter favoritos e o iframe do site da Vara.
  // A raiz `/` é resolvida em app/page.tsx, pelo primeiro módulo que o perfil pode abrir.
  async redirects() {
    return [
      ...legacyRoutes.map(([source, destination]) => ({ source, destination, permanent: true })),
      // Gestão do Sistema não tem Painel (REI-712): o endereço do módulo abre Usuários.
      { source: '/sistema', destination: '/sistema/usuarios', permanent: false },
    ];
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        // Sistema interno: não é indexado; só as origens listadas podem embuti-lo (clickjacking).
        { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        ...frameHeaders,
      ],
    }];
  },
};

export default nextConfig;
