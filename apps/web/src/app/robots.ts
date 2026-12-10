import type { MetadataRoute } from 'next';
import { INDEXABLE, SITE_URL } from '@/config/env';

/* AC-33: production allows the public pages only; every other deployment disallows everything. */
export default function robots(): MetadataRoute.Robots {
  if (!INDEXABLE) return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    rules: [{ userAgent: '*', allow: ['/$', '/how-it-works'], disallow: ['/app', '/demo', '/api', '/offline'] }],
    sitemap: SITE_URL + '/sitemap.xml',
    host: SITE_URL ?? undefined,
  };
}
