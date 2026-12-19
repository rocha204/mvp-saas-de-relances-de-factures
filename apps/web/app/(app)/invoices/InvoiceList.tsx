'use client';

import Link from 'next/link';
import { useState } from 'react';
import useSWR from 'swr';
import { InvoiceStatusBadge, ReminderStatusBadge } from '@/components/badges';
import { Alert, Button, Card, EmptyState, Input, Loading, PageHeader, Td, Th } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';
import { formatDate, formatEuros, STOP_REASON_LABELS } from '@/lib/format';
import type { InvoiceItem, Paginated } from '@/lib/types';

const FILTERS = [
  { value: 'all', label: 'Toutes' },
  { value: 'overdue', label: 'En retard' },
  { value: 'upcoming', label: 'À échoir' },
  { value: 'paid', label: 'Payées' },
  { value: 'stopped', label: 'Arrêtées' },
] as const;
type Filter = (typeof FILTERS)[number]['value'];

export function InvoiceList({ initialFilter }: { initialFilter: Filter }) {
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const params = new URLSearchParams({ filter, page: String(page), pageSize: '25', ...(q.trim() ? { q: q.trim() } : {}) });
  const { data, error, mutate } = useSWR<Paginated<InvoiceItem>>(`/invoices?${params}`, fetcher, { keepPreviousData: true });

  async function act(invoice: InvoiceItem, action: 'mark-paid' | 'stop' | 'resume') {
    setBusy(invoice.id + action);
    setActionError(null);
    try {
      await api(`/invoices/${invoice.id}/${action}`, { method: 'POST' });
      await mutate();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="Factures"
        description="Le statut est recalculé chaque jour : une facture est en retard à partir du lendemain de son échéance."
        actions={
          <Link href="/import">
            <Button>Importer un CSV</Button>
          </Link>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex rounded-md bg-white p-1 shadow-sm ring-1 ring-slate-200">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              onClick={() => {
                setFilter(f.value);
                setPage(1);
              }}
              className={`rounded px-3 py-1.5 text-sm font-medium ${filter === f.value ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:text-slate-900'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <Input
          type="search"
          placeholder="Rechercher un numéro, un client…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          className="max-w-xs"
        />
      </div>
      {(error || actionError) && (
        <div className="mb-4">
          <Alert>{actionError ?? errorMessage(error)}</Alert>
        </div>
      )}
      <Card className="overflow-x-auto">
        {!data ? (
          <Loading />
        ) : data.items.length === 0 ? (
          <EmptyState title="Aucune facture">
            <Link href="/import" className="text-indigo-700 hover:underline">Importez un fichier CSV</Link> pour commencer.
          </EmptyState>
        ) : (
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                <Th>N°</Th>
                <Th>Client</Th>
                <Th className="text-right whitespace-nowrap">Montant TTC</Th>
                <Th>Échéance</Th>
                <Th>Statut</Th>
                <Th>Dernière relance</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <Td className="whitespace-nowrap">
                    <Link href={`/invoices/${inv.id}`} className="font-medium text-indigo-700 hover:underline">
                      {inv.number}
                    </Link>
                  </Td>
                  <Td>
                    <div className="font-medium text-slate-900">{inv.client.name}</div>
                    <div className="text-xs text-slate-500">{inv.client.email}</div>
                  </Td>
                  <Td className="text-right tabular-nums">{formatEuros(inv.amountCents)}</Td>
                  <Td className="tabular-nums">{formatDate(inv.dueDate)}</Td>
                  <Td>
                    <InvoiceStatusBadge invoice={inv} />
                    {inv.stopReason && !inv.paidAt && <div className="mt-1 text-xs text-slate-500">{STOP_REASON_LABELS[inv.stopReason]}</div>}
                  </Td>
                  <Td>
                    {inv.lastReminder ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs whitespace-nowrap text-slate-500">Relance {inv.lastReminder.stepRank}</span>
                        <ReminderStatusBadge status={inv.lastReminder.status} />
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </Td>
                  <Td className="text-right whitespace-nowrap">
                    {!inv.paidAt && (
                      <Button variant="secondary" className="mr-2 px-2 py-1 text-xs" loading={busy === inv.id + 'mark-paid'} onClick={() => act(inv, 'mark-paid')}>
                        Marquer payée
                      </Button>
                    )}
                    {!inv.paidAt && !inv.stoppedAt && (
                      <Button variant="danger" className="px-2 py-1 text-xs" loading={busy === inv.id + 'stop'} onClick={() => act(inv, 'stop')}>
                        Arrêter
                      </Button>
                    )}
                    {!inv.paidAt && inv.stoppedAt && (
                      <Button variant="ghost" className="px-2 py-1 text-xs" loading={busy === inv.id + 'resume'} onClick={() => act(inv, 'resume')}>
                        Reprendre
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {data && data.total > data.pageSize && (
        <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>
            {data.total} factures · page {page} / {pages}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Précédente
            </Button>
            <Button variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              Suivante
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
