'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import useSWR from 'swr';
import { AuthCard } from '@/components/AuthCard';
import { Alert, Button, Field, Input } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';
import { formatEuros } from '@/lib/format';
import type { Offer } from '@/lib/types';

export default function RegisterPage() {
  const router = useRouter();
  const { data: offer } = useSWR<Offer>('/public/offer', fetcher);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await api('/auth/register', { method: 'POST', json: { email, password } });
      router.push('/settings?welcome=1');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard
      title="Créer un compte"
      subtitle="Importez vos factures, nous relançons vos clients."
      footer={
        <>
          Déjà inscrit ?{' '}
          <Link href="/login" className="font-medium text-indigo-700 hover:underline">
            Se connecter
          </Link>
        </>
      }
    >
      {offer?.billingEnabled && (
        <p className="mb-4 text-sm text-slate-600">
          {offer.trialDays} jours d’essai gratuit, sans carte bancaire. Ensuite {formatEuros(offer.priceCents)} TTC par mois, sans engagement.
        </p>
      )}
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email">
          <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Mot de passe" hint="10 caractères minimum.">
          <Input type="password" required minLength={10} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Confirmer le mot de passe">
          <Input type="password" required minLength={10} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={loading} className="w-full">
          Créer mon compte
        </Button>
      </form>
    </AuthCard>
  );
}
