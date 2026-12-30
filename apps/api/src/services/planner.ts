import {
  computeInvoiceStatus,
  dbDateToIso,
  isoToDbDate,
  missingSenderFields,
  nextSendingTime,
  planNextReminder,
  todayIn,
} from '@relances/core';
import type { PrismaClient } from '@relances/db';
import { isUniqueViolation } from '../lib/errors';
import { logger } from '../lib/logger';
import type { EnqueueSend } from '../lib/queues';
import { accessFor, type BillingConfig } from './billing';
import { senderFromSettings } from './reminder-content';
import { STALE_SENDING_MS } from './sender';

export interface PlanSummary {
  userId: string;
  scheduled: number;
  awaitingApproval: number;
  skipped: number;
  ignoredReason?: 'SENDER_PROFILE_INCOMPLETE' | 'SUBSCRIPTION_INACTIVE';
}

interface PlannerDeps {
  prisma: PrismaClient;
  enqueueSend: EnqueueSend;
  config: BillingConfig;
}

/**
 * Crée les relances dues aujourd'hui pour un utilisateur. Idempotent : relancer la fonction
 * le même jour ne crée rien de plus (contrainte unique facture + palier, et états « en cours »).
 */
export async function planRemindersForUser(deps: PlannerDeps, userId: string, now: Date): Promise<PlanSummary> {
  const { prisma } = deps;
  const summary: PlanSummary = { userId, scheduled: 0, awaitingApproval: 0, skipped: 0 };

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (accessFor(user, deps.config, now) === 'INACTIVE') return { ...summary, ignoredReason: 'SUBSCRIPTION_INACTIVE' };

  const settings = await prisma.settings.findUnique({ where: { userId } });
  if (!settings || missingSenderFields(senderFromSettings(settings)).length > 0) {
    return { ...summary, ignoredReason: 'SENDER_PROFILE_INCOMPLETE' };
  }

  const today = todayIn(now);
  const sendAt = nextSendingTime(now);
  const steps = await prisma.reminderStep.findMany({ where: { userId }, orderBy: { rank: 'asc' } });
  const invoices = await prisma.invoice.findMany({
    where: { userId, paidAt: null, stoppedAt: null, dueDate: { lt: isoToDbDate(today) } },
    include: { client: true, reminders: { select: { stepRank: true, status: true, sentAt: true } } },
    orderBy: [{ dueDate: 'asc' }, { number: 'asc' }],
  });
  const pending = await prisma.reminder.findMany({
    where: { status: 'PENDING_APPROVAL', invoice: { userId } },
    select: { invoice: { select: { clientId: true } } },
  });
  const clientsWithPending = new Set(pending.map((p) => p.invoice.clientId));

  for (const invoice of invoices) {
    const decision = planNextReminder({
      status: computeInvoiceStatus({ dueDate: dbDateToIso(invoice.dueDate), paid: false, stopped: false }, today),
      steps,
      existing: invoice.reminders.map((r) => ({
        stepRank: r.stepRank,
        status: r.status,
        sentOn: r.sentAt ? todayIn(r.sentAt) : null,
      })),
      clientApproved: invoice.client.firstReminderApprovedAt !== null,
      clientHasPendingApproval: clientsWithPending.has(invoice.clientId),
      today,
    });
    if (decision.action !== 'CREATE') continue;

    let reminderId: string;
    try {
      reminderId = await prisma.$transaction(async (tx) => {
        if (decision.skippedSteps.length > 0) {
          await tx.reminder.createMany({
            data: decision.skippedSteps.map((s) => ({
              invoiceId: invoice.id,
              stepId: s.id,
              stepRank: s.rank,
              status: 'SKIPPED' as const,
              scheduledFor: now,
              toEmail: invoice.client.email,
              lastError: 'Palier dépassé : seul le palier le plus récent est envoyé',
            })),
          });
        }
        const created = await tx.reminder.create({
          data: {
            invoiceId: invoice.id,
            stepId: decision.step.id,
            stepRank: decision.step.rank,
            status: decision.requiresApproval ? 'PENDING_APPROVAL' : 'SCHEDULED',
            requiresApproval: decision.requiresApproval,
            scheduledFor: sendAt,
            toEmail: invoice.client.email,
          },
        });
        return created.id;
      });
    } catch (err) {
      // Un autre processus a créé ce palier entre-temps : rien à faire.
      if (isUniqueViolation(err)) continue;
      throw err;
    }

    summary.skipped += decision.skippedSteps.length;
    if (decision.requiresApproval) {
      clientsWithPending.add(invoice.clientId);
      summary.awaitingApproval += 1;
    } else {
      await deps.enqueueSend(reminderId, sendAt);
      summary.scheduled += 1;
    }
  }
  return summary;
}

/**
 * Remet en file les relances programmées dont le job a pu être perdu (Redis vidé, crash entre
 * l'écriture en base et l'ajout du job). Sans risque de doublon : jobId = id de la relance.
 */
export async function requeueOrphans(deps: PlannerDeps, now: Date, userId?: string): Promise<number> {
  const orphans = await deps.prisma.reminder.findMany({
    where: {
      ...(userId && { invoice: { userId } }),
      OR: [
        { status: 'SCHEDULED' },
        { status: 'SENDING', updatedAt: { lte: new Date(now.getTime() - STALE_SENDING_MS) } },
      ],
    },
    select: { id: true, scheduledFor: true },
  });
  for (const r of orphans) await deps.enqueueSend(r.id, r.scheduledFor > now ? r.scheduledFor : now);
  return orphans.length;
}

export async function planAll(deps: PlannerDeps, now: Date): Promise<{ users: number; summaries: PlanSummary[]; requeued: number }> {
  const users = await deps.prisma.user.findMany({ select: { id: true } });
  const summaries: PlanSummary[] = [];
  for (const { id } of users) {
    try {
      summaries.push(await planRemindersForUser(deps, id, now));
    } catch (err) {
      // L'échec d'un compte ne doit pas bloquer les relances des autres.
      logger.error({ err, userId: id }, 'Échec de la planification pour un utilisateur');
    }
  }
  const requeued = await requeueOrphans(deps, now);
  return { users: users.length, summaries, requeued };
}
