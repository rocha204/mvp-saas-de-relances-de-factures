import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Sortie autonome pour l'image Docker uniquement ; ailleurs (Render, Railway, local) : `next start`.
  output: process.env.NEXT_OUTPUT_STANDALONE === '1' ? 'standalone' : undefined,
  // Monorepo : le traçage des fichiers part de la racine pour embarquer les dépendances partagées.
  outputFileTracingRoot: path.join(__dirname, '../..'),
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      {
        // Tout sauf la racine (page de présentation) reste hors des moteurs de recherche, y compris les
        // réponses sans HTML (API, CSV). Les fichiers de rendu et ceux destinés aux robots sont laissés neutres.
        source: '/((?!_next/|robots\\.txt$|sitemap\\.xml$).+)',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
    ];
  },
};

export default nextConfig;
