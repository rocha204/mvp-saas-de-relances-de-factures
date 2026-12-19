'use client';

import Link from 'next/link';
import { useState } from 'react';
import useSWR from 'swr';
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';
import { formatDate, formatEuros } from '@/lib/format';
import type { PendingReminder } from '@/lib/types';

function PendingCard({ item, onDone }: { item: PendingReminder; onDone: () => Promise<unknown> }) {
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(item.template.subject);
  const [body, setBody] = useState(item.template.body);
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: 'approve' | 'reject') {
    setBusy(decision);
    setError(null);
    try {
      await api(`/reminders/${item.id}/${decision}`, {
        method: 'POST',
        json: decision === 'approve' && editing ? { subject, body } : {},
      });
      await onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900">{item.client.name}</h2>
            <Badge tone="amber">Première relance de ce client</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            <Link href={`/invoices/${item.invoice.id}`} className="font-medium text-indigo-700 hover:underline">
              Facture {item.invoice.number}
            </Link>{' '}
            · {formatEuros(item.invoice.amountCents)} · échue le {formatDate(item.invoice.dueDate)} · relance {item.stepRank} (J+{item.offsetDays}) → {item.toEmail}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="danger" loading={busy === 'reject'} disabled={busy !== null} onClick={() => decide('reject')}>
            Ne pas envoyer
          </Button>
          <Button loading={busy === 'approve'} disabled={busy !== null} onClick={() => decide('approve')}>
            Valider et envoyer
          </Button>
        </div>
      </div>
      <div className="space-y-4 px-5 py-4">
        {error && <Alert>{error}</Alert>}
        {editing ? (
          <>
            <Field label="Objet">
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
            </Field>
            <Field label="Message" hint="Le récapitulatif de la facture, vos coordonnées, les mentions légales et le lien d'arrêt sont ajoutés automatiquement.">
              <Textarea rows={10} value={body} onChange={(e) => setBody(e.target.value)} />
            </Field>
          </>
        ) : (
          <div>
            <p className="text-sm text-slate-500">
              Objet : <span className="font-medium text-slate-900">{item.preview.subject}</span>
            </p>
            <pre className="mt-3 max-h-80 overflow-y-auto rounded-md bg-slate-50 p-4 font-sans text-sm whitespace-pre-wrap text-slate-800 ring-1 ring-slate-200">
              {item.preview.text}
            </pre>
          </div>
        )}
        <button onClick={() => setEditing((v) => !v)} className="text-sm font-medium text-indigo-700 hover:underline">
          {editing ? "Revenir à l'aperçu (sans modification)" : 'Modifier le message pour ce client'}
        </button>
      </div>
    </Card>
  );
}

export default function ApprovalsPage() {
  const { data, error, mutate } = useSWR<{ items: PendingReminder[] }>('/reminders/pending', fetcher);
  return (
    <>
      <PageHeader
        title="Relances à valider"
        description="La première relance envoyée à chaque client attend votre accord. Une fois validée, les relances suivantes de ce client partent automatiquement."
      />
      {error && <Alert>{errorMessage(error)}</Alert>}
      {!data ? (
        <Loading />
      ) : data.items.length === 0 ? (
        <Card>
          <EmptyState title="Rien à valider pour le moment">Les nouvelles relances apparaissent ici après le calcul quotidien de 8 h 05.</EmptyState>
        </Card>
      ) : (
        <div className="space-y-6">
          {data.items.map((item) => (
            <PendingCard key={item.id} item={item} onDone={() => mutate()} />
          ))}
        </div>
      )}
    </>
  );
}
