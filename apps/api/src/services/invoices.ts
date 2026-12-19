import { computeInvoiceStatus, dbDateToIso, describeStatus, isoToDbDate, type IsoDate } from '@relances/core';
import type { Client, Invoice, Prisma, PrismaClient, Reminder, StopReason } from '@relances/db';

export const INVOICE_FILTERS = ['all', 'overdue', 'upcoming', 'paid', 'stopped'] as const;
export type InvoiceFilter = (typeof INVOICE_FILTERS)[number];

/** Traduction SQL des statuts calculés par computeInvoiceStatus (doit rester cohérente avec elle). */
export function invoiceWhere(userId: string, filter: InvoiceFilter, today: IsoDate, q?: string): Prisma.InvoiceWhereInput {
  const todayDb = isoToDbDate(today);
  const byStatus: Record<InvoiceFilter, Prisma.InvoiceWhereInput> = {
    all: {},
    overdue: { paidAt: null, stoppedAt: null, dueDate: { lt: todayDb } },
    upcoming: { paidAt: null, stoppedAt: null, dueDate: { gte: todayDb } },
    paid: { paidAt: { not: null } },
    stopped: { paidAt: null, stoppedAt: { not: null } },
  };
  const search: Prisma.InvoiceWhereInput = q
    ? {
        OR: [
          { number: { contains: q, mode: 'insensitive' } },
          { client: { name: { contains: q, mode: 'insensitive' } } },
          { client: { email: { contains: q, mode: 'insensitive' } } },
        ],
      }
    : {};
  return { userId, ...byStatus[filter], ...search };
}

type InvoiceWithRelations = Invoice & {
  client: Client;
  reminders?: Pick<Reminder, 'stepRank' | 'status' | 'sentAt' | 'scheduledFor'>[];
};

export function toInvoiceDto(inv: InvoiceWithRelations, today: IsoDate) {
  const status = computeInvoiceStatus(
    { dueDate: dbDateToIso(inv.dueDate), paid: inv.paidAt !== null, stopped: inv.stoppedAt !== null },
    today,
  );
  const lastReminder = [...(inv.reminders ?? [])]
    .filter((r) => r.status !== 'SKIPPED')
    .sort((a, b) => b.stepRank - a.stepRank)[0];
  return {
    id: inv.id,
    number: inv.number,
    client: { id: inv.client.id, name: inv.client.name, email: inv.client.email },
    amountCents: inv.amountCents,
    issueDate: dbDateToIso(inv.issueDate),
    dueDate: dbDateToIso(inv.dueDate),
    paidAt: inv.paidAt,
    stoppedAt: inv.stoppedAt,
    stopReason: inv.stopReason,
    stopNote: inv.stopNote,
    status,
    statusLabel: describeStatus(status),
    lastReminder: lastReminder
      ? {
          stepRank: lastReminder.stepRank,
          status: lastReminder.status,
          sentAt: lastReminder.sentAt,
          scheduledFor: lastReminder.scheduledFor,
        }
      : null,
  };
}

const CANCELLABLE = ['PENDING_APPROVAL', 'SCHEDULED'] as const;

/** Une facture payée ou arrêtée ne doit plus rien recevoir : on annule ce qui est en attente. */
export async function cancelPendingReminders(
  tx: Prisma.TransactionClient | PrismaClient,
  invoiceIds: string[],
  reason: string,
): Promise<number> {
  if (invoiceIds.length === 0) return 0;
  const { count } = await tx.reminder.updateMany({
    where: { invoiceId: { in: invoiceIds }, status: { in: [...CANCELLABLE] } },
    data: { status: 'CANCELLED', lastError: reason },
  });
  return count;
}

export async function stopInvoices(
  prisma: PrismaClient,
  where: Prisma.InvoiceWhereInput,
  reason: StopReason,
  now: Date,
  note?: string | null,
): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const targets = await tx.invoice.findMany({ where: { ...where, paidAt: null, stoppedAt: null }, select: { id: true } });
    const ids = targets.map((t) => t.id);
    if (ids.length === 0) return 0;
    await tx.invoice.updateMany({ where: { id: { in: ids } }, data: { stoppedAt: now, stopReason: reason, stopNote: note ?? null } });
    await cancelPendingReminders(tx, ids, `Relances arrêtées (${reason})`);
    return ids.length;
  });
}

export async function markInvoicePaid(prisma: PrismaClient, invoiceId: string, now: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.invoice.update({ where: { id: invoiceId }, data: { paidAt: now } });
    await cancelPendingReminders(tx, [invoiceId], 'Facture payée avant envoi');
  });
}
