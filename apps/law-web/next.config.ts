import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@fokus/ui'],
  async redirects() {
    return [{ source: '/', destination: '/tasks', permanent: false }];
  },
};

export default nextConfig;
