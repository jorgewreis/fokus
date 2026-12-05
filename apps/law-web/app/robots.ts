import type { MetadataRoute } from 'next';

// Sistema interno: bloqueia toda indexação.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', disallow: '/' } };
}
