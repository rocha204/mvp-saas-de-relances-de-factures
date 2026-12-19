import { isoToDbDate } from '@relances/core';
import type { CsvInvoiceRow } from '@relances/core/csv';
import type { PrismaClient } from '@relances/db';
import { randomToken } from '../lib/crypto';
import { cancelPendingReminders } from './invoices';

export interface ImportCounts {
  created: number;
  updated: number;
  markedPaid: number;
}

export async function countExisting(prisma: PrismaClient, userId: string, rows: CsvInvoiceRow[]): Promise<number> {
  if (rows.length === 0) return 0;
  return prisma.invoice.count({ where: { userId, number: { in: rows.map((r) => r.number) } } });
}

/**
 * Crée ou met à jour les factures (clé : numéro de facture, par utilisateur).
 * Hypothèse : le CSV fait foi pour le client, le montant et les dates. En revanche un
 * « non » ne repasse jamais en impayée une facture déjà payée (pour ne pas relancer par erreur).
 */
export async function importInvoiceRows(
  prisma: PrismaClient,
  userId: string,
  rows: CsvInvoiceRow[],
  now: Date,
): Promise<ImportCounts> {
  const counts: ImportCounts = { created: 0, updated: 0, markedPaid: 0 };
  if (rows.length === 0) return counts;

  await prisma.$transaction(
    async (tx) => {
      // Le dernier nom rencontré pour un email devient le nom du client.
      const clientNames = new Map<string, string>();
      for (const row of rows) clientNames.set(row.clientEmail, row.clientName);
      const clientIds = new Map<string, string>();
      for (const [email, name] of clientNames) {
        const client = await tx.client.upsert({
          where: { userId_email: { userId, email } },
          create: { userId, email, name },
          update: { name },
          select: { id: true },
        });
        clientIds.set(email, client.id);
      }

      const existing = await tx.invoice.findMany({
        where: { userId, number: { in: rows.map((r) => r.number) } },
        select: { id: true, number: true, paidAt: true },
      });
      const byNumber = new Map(existing.map((inv) => [inv.number, inv]));
      const newlyPaid: string[] = [];

      for (const row of rows) {
        const data = {
          clientId: clientIds.get(row.clientEmail) as string,
          amountCents: row.amountCents,
          issueDate: isoToDbDate(row.issueDate),
          dueDate: isoToDbDate(row.dueDate),
        };
        const current = byNumber.get(row.number);
        if (current) {
          const becomesPaid = row.paid && current.paidAt === null;
          await tx.invoice.update({ where: { id: current.id }, data: { ...data, ...(becomesPaid ? { paidAt: now } : {}) } });
          if (becomesPaid) {
            newlyPaid.push(current.id);
            counts.markedPaid += 1;
          }
          counts.updated += 1;
        } else {
          await tx.invoice.create({
            data: { ...data, userId, number: row.number, paidAt: row.paid ? now : null, stopToken: randomToken(24) },
          });
          counts.created += 1;
        }
      }
      await cancelPendingReminders(tx, newlyPaid, 'Facture marquée payée par import');
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  return counts;
}
