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

const nextConfig: NextConfig = {
  transpilePackages: ['@fokus/ui'],
  // Build autocontido para publicar só o artefato no servidor, sem npm install lá.
  output: process.env.LAW_WEB_STANDALONE === 'true' ? 'standalone' : undefined,
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  async redirects() {
    return [{ source: '/', destination: '/tasks', permanent: false }];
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
