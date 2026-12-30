import type { MetadataRoute } from 'next';
import { siteOrigin } from '@/lib/site';

export const dynamic = 'force-dynamic';

/** Seule la page de présentation est indexable. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  return origin ? [{ url: `${origin}/` }] : [];
}
