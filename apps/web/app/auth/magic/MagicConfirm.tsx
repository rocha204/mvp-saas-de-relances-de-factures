'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AuthCard } from '@/components/AuthCard';
import { Alert, Button } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

/**
 * Le jeton n'est consommé qu'au clic : les antivirus de messagerie ouvrent les liens
 * automatiquement et grilleraient un lien à usage unique consommé dès l'affichage.
 */
export function MagicConfirm({ token }: { token: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(token ? null : 'Lien incomplet.');

  async function confirm() {
    setLoading(true);
    setError(null);
    try {
      await api('/auth/magic-link/verify', { method: 'POST', json: { token } });
      router.push('/dashboard');
    } catch (err) {
      setError(errorMessage(err));
      setLoading(false);
    }
  }

  return (
    <AuthCard title="Connexion par lien" subtitle="Confirmez pour ouvrir votre session.">
      {error ? (
        <div className="space-y-4">
          <Alert>{error}</Alert>
          <Link href="/login" className="block text-center text-sm font-medium text-indigo-700 hover:underline">
            Demander un nouveau lien
          </Link>
        </div>
      ) : (
        <Button onClick={confirm} loading={loading} className="w-full">
          Me connecter
        </Button>
      )}
    </AuthCard>
  );
}
