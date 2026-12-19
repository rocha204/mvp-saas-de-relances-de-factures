'use client';

import Link from 'next/link';
import { Fragment, useState } from 'react';
import useSWR from 'swr';
import { ReminderStatusBadge } from '@/components/badges';
import { Alert, Card, EmptyState, Input, Loading, PageHeader, Td, Th } from '@/components/ui';
import { errorMessage, fetcher } from '@/lib/api';
import { EVENT_LABELS, formatDateTime, REMINDER_STATUS_LABELS } from '@/lib/format';
import type { LogDetail, LogItem, Paginated, ReminderStatus } from '@/lib/types';

function Detail({ id }: { id: string }) {
  const { data } = useSWR<LogDetail>(`/logs/${id}`, fetcher);
  if (!data) return <p className="text-sm text-slate-500">Chargement…</p>;
  return (
    <div className="space-y-2 text-sm">
      {data.sentSubject ? (
        <>
          <p className="text-slate-500">
            Objet : <span className="font-medium text-slate-900">{data.sentSubject}</span>
          </p>
          <pre className="max-h-72 overflow-y-auto rounded-md bg-white p-3 font-sans whitespace-pre-wrap text-slate-800 ring-1 ring-slate-200">{data.sentText}</pre>
        </>
      ) : (
        <p className="text-slate-500">Cet email n&apos;a pas été envoyé.</p>
      )}
      {data.providerMessageId && <p className="font-mono text-xs text-slate-400">ID Resend : {data.providerMessageId}</p>}
    </div>
  );
}

export default function JournalPage() {
  const [status, setStatus] = useState<ReminderStatus | ''>('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const params = new URLSearchParams({ pageSize: '100', ...(status ? { status } : {}), ...(q.trim() ? { q: q.trim() } : {}) });
  const { data, error } = useSWR<Paginated<LogItem>>(`/logs?${params}`, fetcher, { keepPreviousData: true, refreshInterval: 30_000 });

  return (
    <>
      <PageHeader title="Journal d'envoi" description="Chaque relance, à qui elle a été envoyée, quand, et ce qu'en dit le serveur de messagerie du destinataire." />
      <div className="mb-4 flex flex-wrap gap-3">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as ReminderStatus | '')}
          className="rounded-md border-0 bg-white px-3 py-2 text-sm shadow-sm ring-1 ring-slate-300"
        >
          <option value="">Tous les statuts</option>
          {(Object.keys(REMINDER_STATUS_LABELS) as ReminderStatus[]).map((s) => (
            <option key={s} value={s}>
              {REMINDER_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <Input type="search" placeholder="Client, email, n° de facture…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
      </div>
      {error && <Alert>{errorMessage(error)}</Alert>}
      <Card className="overflow-x-auto">
        {!data ? (
          <Loading />
        ) : data.items.length === 0 ? (
          <EmptyState title="Aucune relance enregistrée" />
        ) : (
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                <Th>Date</Th>
                <Th>Destinataire</Th>
                <Th>Facture</Th>
                <Th>Relance</Th>
                <Th>Statut</Th>
                <Th>Délivrance</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((log) => (
                <Fragment key={log.id}>
                  <tr className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(open === log.id ? null : log.id)}>
                    <Td className="whitespace-nowrap tabular-nums">{formatDateTime(log.sentAt ?? log.updatedAt)}</Td>
                    <Td>
                      <div className="font-medium text-slate-900">{log.clientName}</div>
                      <div className="text-xs text-slate-500">{log.toEmail}</div>
                    </Td>
                    <Td>
                      <Link href={`/invoices/${log.invoice.id}`} onClick={(e) => e.stopPropagation()} className="text-indigo-700 hover:underline">
                        {log.invoice.number}
                      </Link>
                    </Td>
                    <Td className="whitespace-nowrap">
                      {log.stepRank} <span className="text-slate-400">(J+{log.offsetDays})</span>
                      {log.approvedAt && <div className="text-xs text-slate-500">validée manuellement</div>}
                    </Td>
                    <Td>
                      <ReminderStatusBadge status={log.status} />
                      {log.attempts > 1 && <div className="mt-1 text-xs text-slate-500">{log.attempts} tentatives</div>}
                      {log.lastError && log.status !== 'SKIPPED' && <div className="mt-1 max-w-56 text-xs text-rose-700">{log.lastError}</div>}
                    </Td>
                    <Td className="text-xs text-slate-500">
                      {log.events.length === 0
                        ? '—'
                        : log.events.map((e, i) => (
                            <div key={i}>
                              {EVENT_LABELS[e.type] ?? e.type} · {formatDateTime(e.occurredAt)}
                            </div>
                          ))}
                    </Td>
                  </tr>
                  {open === log.id && (
                    <tr className="bg-slate-50">
                      <td colSpan={6} className="px-4 py-4">
                        <Detail id={log.id} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {data && data.total > data.items.length && <p className="mt-3 text-xs text-slate-500">{data.items.length} relances les plus récentes sur {data.total}.</p>}
    </>
  );
}
