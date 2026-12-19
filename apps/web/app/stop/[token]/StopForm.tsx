'use client';

import { useState, type FormEvent } from 'react';
import useSWR from 'swr';
import { AuthCard } from '@/components/AuthCard';
import { Alert, Button, Field, Loading, Textarea } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';

interface StopInfo {
  invoiceNumber: string;
  senderName: string;
  state: 'active' | 'stopped' | 'paid';
}

const REASONS = [
  { value: 'ALREADY_PAID', label: "J'ai déjà réglé cette facture" },
  { value: 'DISPUTE', label: 'Je conteste cette facture' },
  { value: 'OTHER', label: 'Autre raison' },
] as const;

/** Page publique, destinée au client relancé : arrête les relances de cette seule facture. */
export function StopForm({ token }: { token: string }) {
  const { data, error, isLoading } = useSWR<StopInfo>(`/public/stop/${encodeURIComponent(token)}`, fetcher);
  const [reason, setReason] = useState<(typeof REASONS)[number]['value']>('ALREADY_PAID');
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setSubmitError(null);
    try {
      await api(`/public/stop/${encodeURIComponent(token)}`, { method: 'POST', json: { reason, message: message || undefined } });
      setDone(true);
    } catch (err) {
      setSubmitError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  if (isLoading) return <AuthCard title="Arrêter les relances"><Loading /></AuthCard>;
  if (error || !data) {
    return (
      <AuthCard title="Arrêter les relances">
        <Alert>Ce lien n&apos;est pas valide.</Alert>
      </AuthCard>
    );
  }

  const subtitle = `Facture ${data.invoiceNumber}${data.senderName ? ` émise par ${data.senderName}` : ''}`;
  if (done || data.state !== 'active') {
    return (
      <AuthCard title="Arrêter les relances" subtitle={subtitle}>
        <Alert tone="green">
          {data.state === 'paid'
            ? 'Cette facture est déjà marquée comme payée : vous ne recevrez plus de relance.'
            : "C'est noté : vous ne recevrez plus de relance pour cette facture. L'émetteur en est informé."}
        </Alert>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Arrêter les relances" subtitle={subtitle}>
      <form onSubmit={submit} className="space-y-4">
        <fieldset className="space-y-2">
          {REASONS.map((r) => (
            <label key={r.value} className="flex items-center gap-2 text-sm text-slate-700">
              <input type="radio" name="reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} />
              {r.label}
            </label>
          ))}
        </fieldset>
        <Field label="Message pour l'émetteur (facultatif)">
          <Textarea rows={3} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} className="font-sans" />
        </Field>
        {submitError && <Alert>{submitError}</Alert>}
        <Button type="submit" loading={loading} className="w-full">
          Ne plus recevoir de relance pour cette facture
        </Button>
        <p className="text-xs text-slate-500">
          Arrêter les relances ne règle pas la facture : pensez à contacter directement l&apos;émetteur si nécessaire.
        </p>
      </form>
    </AuthCard>
  );
}
