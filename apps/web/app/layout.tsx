import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Relances — relances de factures automatisées',
  description: 'Relances de factures impayées pour TPE et indépendants.',
  // Par défaut, rien n'est indexable ; seule la page de présentation (app/page.tsx) l'autorise.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
