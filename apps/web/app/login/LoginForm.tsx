'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AuthCard, safeNext } from '@/components/AuthCard';
import { Alert, Button, Field, Input } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export function LoginForm({ next }: { next?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<'password' | 'magic'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [magicSent, setMagicSent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (mode === 'password') {
        await api('/auth/login', { method: 'POST', json: { email, password } });
        router.push(safeNext(next));
      } else {
        await api('/auth/magic-link', { method: 'POST', json: { email } });
        setMagicSent(true);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard
      title="Connexion"
      footer={
        <>
          Pas encore de compte ?{' '}
          <Link href="/register" className="font-medium text-indigo-700 hover:underline">
            Créer un compte
          </Link>
        </>
      }
    >
      <div className="mb-5 grid grid-cols-2 rounded-md bg-slate-100 p-1 text-sm font-medium">
        {(['password', 'magic'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setMode(m);
              setError(null);
              setMagicSent(false);
            }}
            className={`rounded px-3 py-1.5 ${mode === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            {m === 'password' ? 'Mot de passe' : 'Lien par email'}
          </button>
        ))}
      </div>

      {magicSent ? (
        <Alert tone="green">
          Si un compte existe pour <strong>{email}</strong>, un lien de connexion vient d&apos;être envoyé. Il est valable 15 minutes.
        </Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email">
            <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {mode === 'password' && (
            <Field label="Mot de passe">
              <Input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          )}
          {error && <Alert>{error}</Alert>}
          <Button type="submit" loading={loading} className="w-full">
            {mode === 'password' ? 'Se connecter' : 'Recevoir un lien de connexion'}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
