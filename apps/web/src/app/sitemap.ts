import type { MetadataRoute } from 'next';
import { INDEXABLE, SITE_URL } from '@/config/env';

/* Only the indexable public pages. /app, /demo, and /offline are never listed (AC-33). */
export default function sitemap(): MetadataRoute.Sitemap {
  if (!INDEXABLE || !SITE_URL) return [];
  return [
    { url: SITE_URL + '/', changeFrequency: 'monthly', priority: 1 },
    { url: SITE_URL + '/how-it-works', changeFrequency: 'monthly', priority: 0.8 },
  ];
}
