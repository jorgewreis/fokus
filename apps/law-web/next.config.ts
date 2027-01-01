import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';
import { policyTemplate } from './lib/content-policy';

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

// Vale para o que não é página (arquivos estáticos). Nas páginas, a política completa do proxy.ts traz a mesma lista.
const frameHeaders = frameAncestors.length > 0
  ? [{ key: 'Content-Security-Policy', value: `frame-ancestors 'self' ${frameAncestors.join(' ')}` }]
  : [
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
      { key: 'X-Frame-Options', value: 'DENY' },
    ];

// Origem de uma URL de build (API ou site da Vara). Vazia ou inválida não vira origem: a diretiva fica só em 'self'/'none'.
const originOf = (value: string | undefined) => {
  try { return value ? new URL(value).origin : undefined; } catch { return undefined; }
};
const apiOrigin = originOf(process.env.NEXT_PUBLIC_LAW_API_BASE_URL);
// REI-836: origens https de onde vêm os logotipos das unidades (o Cloud ou o CDN dele), separadas por espaço.
const brandImageOrigins = (process.env.LAW_WEB_BRAND_IMAGE_ORIGINS ?? '').split(/\s+/).map(originOf)
  .filter((origin): origin is string => Boolean(origin?.startsWith('https://')));
const legacyOrigin = originOf(process.env.NEXT_PUBLIC_LAW_LEGACY_SITE_ORIGIN);

// A política aplicada a cada página sai do proxy.ts, com um número sorteado por resposta; aqui ficam só as origens, conhecidas no build.
const contentPolicyTemplate = policyTemplate({ connect: apiOrigin, images: brandImageOrigins, frame: legacyOrigin, ancestors: frameAncestors }, process.env.NODE_ENV === 'development');

const legacyRoutes: ReadonlyArray<readonly [string, string]> = [
  ['/central', '/expedicoes'],
  ['/tasks', '/expedicoes/tarefas'],
  ['/analytics', '/expedicoes/relatorios'],
  ['/spaces', '/expedicoes/configuracao/espacos'],
  ['/templates', '/expedicoes/configuracao/modelos'],
  ['/hierarchy', '/expedicoes/configuracao/hierarquia'],
  ['/settings/expedition-options', '/expedicoes/configuracao/atos'],
  ['/expedicoes/configuracao/origem', '/expedicoes/configuracao/atos'],
  ['/processes', '/processos/acervo'],
  ['/processos/lista', '/processos/acervo'],
  ['/processes/new', '/processos/novo'],
  ['/settings/sectors', '/sistema/setores'],
  ['/processos/configuracao/setores', '/sistema/setores'],
  ['/settings/permissions', '/sistema/usuarios'],
  ['/audit', '/sistema/auditoria'],
];

// app/fokus-styles.scss monta só as partes do Fokus Styles que o Law usa, a partir do código-fonte do pacote.
const fokusStylesRoot = dirname(createRequire(import.meta.url).resolve('fokus-styles/package.json'));

const nextConfig: NextConfig = {
  // A versão em uso acompanha o problema informado em Sugestões. Fora da publicação, fica vazia.
  env: { NEXT_PUBLIC_LAW_RELEASE: (process.env.LAW_RELEASE_SHA ?? '').slice(0, 12), LAW_WEB_CONTENT_POLICY: contentPolicyTemplate },
  transpilePackages: ['@fokus/ui'],
  sassOptions: { loadPaths: [fokusStylesRoot] },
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
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        // Endereços do sistema podem trazer números de processo: para outro site vai só a origem.
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
        // HSTS (REI-688): um ano e subdomínios, igual ao vhost. Só no build de produção; em http o navegador o ignora.
        ...(process.env.NODE_ENV === 'production' ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
        ...frameHeaders,
      ],
    }];
  },
};

export default nextConfig;
