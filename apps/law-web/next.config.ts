import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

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
        // Sistema interno: não é indexado e não pode ser embutido em outro site (clickjacking).
        { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'X-Frame-Options', value: 'DENY' },
      ],
    }];
  },
};

export default nextConfig;
