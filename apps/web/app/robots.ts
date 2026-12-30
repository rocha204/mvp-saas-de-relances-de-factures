import type { MetadataRoute } from 'next';
import { siteOrigin } from '@/lib/site';

export const dynamic = 'force-dynamic';

/**
 * Rien n'est interdit au crawl, volontairement : une page bloquée ici peut quand même apparaître dans
 * Google, car le robot ne lit jamais son « noindex ». L'exclusion passe par l'en-tête X-Robots-Tag
 * (next.config.ts) et la balise robots du layout.
 */
export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();
  return {
    rules: { userAgent: '*', allow: '/' },
    ...(origin && { sitemap: `${origin}/sitemap.xml` }),
  };
}
