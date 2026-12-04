import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// Origens autorizadas a embutir o módulo num iframe (ex.: o site legado da Vara).
// Lido no build; vazio mantém o comportamento anterior, sem cabeçalho de enquadramento.
const frameAncestors = (process.env.LAW_WEB_FRAME_ANCESTORS ?? '')
  .split(/\s+/)
  .filter(Boolean)
  .map((value) => {
    const origin = new URL(value).origin;
    if (origin !== value) throw new Error(`LAW_WEB_FRAME_ANCESTORS aceita apenas origens, sem caminho: ${value}`);
    return origin;
  });

const nextConfig: NextConfig = {
  transpilePackages: ['@fokus/ui'],
  // Build autocontido para publicar só o artefato no servidor, sem npm install lá.
  output: process.env.LAW_WEB_STANDALONE === 'true' ? 'standalone' : undefined,
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  async redirects() {
    return [{ source: '/', destination: '/tasks', permanent: false }];
  },
  async headers() {
    // Sistema interno: nada deve ser indexado por buscadores.
    const headers = [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }];
    if (frameAncestors.length > 0) {
      headers.push({ key: 'Content-Security-Policy', value: `frame-ancestors 'self' ${frameAncestors.join(' ')}` });
    }
    return [{ source: '/:path*', headers }];
  },
};

export default nextConfig;
