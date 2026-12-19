'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import useSWR from 'swr';
import { InvoiceStatusBadge, ReminderStatusBadge } from '@/components/badges';
import { Alert, Button, Card, EmptyState, Loading, PageHeader } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';
import { EVENT_LABELS, formatDate, formatDateTime, formatEuros, STOP_REASON_LABELS } from '@/lib/format';
import type { InvoiceDetail } from '@/lib/types';

export default function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, mutate } = useSWR<InvoiceDetail>(`/invoices/${id}`, fetcher);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function act(action: 'mark-paid' | 'mark-unpaid' | 'stop' | 'resume') {
    setBusy(action);
    setActionError(null);
    try {
      await api(`/invoices/${id}/${action}`, { method: 'POST' });
      await mutate();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (error) return <Alert>{errorMessage(error)}</Alert>;
  if (!data) return <Loading />;
  const { invoice, reminders } = data;

  return (
    <>
      <Link href="/invoices" className="text-sm text-slate-500 hover:text-slate-900">
        ← Factures
      </Link>
      <PageHeader
        title={`Facture ${invoice.number}`}
        description={`${invoice.client.name} · ${invoice.client.email}`}
        actions={
          <>
            {invoice.paidAt ? (
              <Button variant="secondary" loading={busy === 'mark-unpaid'} onClick={() => act('mark-unpaid')}>
                Repasser en impayée
              </Button>
            ) : (
              <Button variant="secondary" loading={busy === 'mark-paid'} onClick={() => act('mark-paid')}>
                Marquer payée
              </Button>
            )}
            {!invoice.paidAt &&
              (invoice.stoppedAt ? (
                <Button variant="ghost" loading={busy === 'resume'} onClick={() => act('resume')}>
                  Reprendre les relances
                </Button>
              ) : (
                <Button variant="danger" loading={busy === 'stop'} onClick={() => act('stop')}>
                  Arrêter les relances
                </Button>
              ))}
          </>
        }
      />
      {actionError && (
        <div className="mb-4">
          <Alert>{actionError}</Alert>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5">
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-slate-500">Statut</dt>
              <dd className="mt-1">
                <InvoiceStatusBadge invoice={invoice} />
              </dd>
            </div>
            {invoice.stopReason && !invoice.paidAt && (
              <div>
                <dt className="text-slate-500">Relances</dt>
                <dd className="text-slate-900">
                  {STOP_REASON_LABELS[invoice.stopReason]} le {formatDateTime(invoice.stoppedAt)}
                  {invoice.stopNote && <p className="mt-1 text-slate-600 italic">« {invoice.stopNote} »</p>}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-slate-500">Montant TTC</dt>
              <dd className="text-lg font-semibold text-slate-900 tabular-nums">{formatEuros(invoice.amountCents)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Émise le</dt>
              <dd className="text-slate-900">{formatDate(invoice.issueDate)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Échéance</dt>
              <dd className="text-slate-900">{formatDate(invoice.dueDate)}</dd>
            </div>
            {invoice.paidAt && (
              <div>
                <dt className="text-slate-500">Payée le</dt>
                <dd className="text-slate-900">{formatDateTime(invoice.paidAt)}</dd>
              </div>
            )}
          </dl>
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">Relances</h2>
          {reminders.length === 0 ? (
            <EmptyState title="Aucune relance pour l'instant" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {reminders.map((r) => (
                <li key={r.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-medium text-slate-900">
                      Relance {r.stepRank} <span className="font-normal text-slate-500">(J+{r.offsetDays})</span>
                    </div>
                    <ReminderStatusBadge status={r.status} />
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {r.sentAt ? `Envoyée le ${formatDateTime(r.sentAt)} à ${r.toEmail}` : `Prévue le ${formatDateTime(r.scheduledFor)}`}
                    {r.approvedAt && ` · validée le ${formatDateTime(r.approvedAt)}`}
                    {r.attempts > 1 && ` · ${r.attempts} tentatives`}
                  </div>
                  {r.sentSubject && <div className="mt-1 text-sm text-slate-700">« {r.sentSubject} »</div>}
                  {r.lastError && <div className="mt-1 text-xs text-rose-700">{r.lastError}</div>}
                  {r.events.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      {r.events.map((e, i) => (
                        <span key={i}>
                          {EVENT_LABELS[e.type] ?? e.type} · {formatDateTime(e.occurredAt)}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
