import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dbDateToIso, nextSendingTime } from '@relances/core';
import type { AppContext } from '../context';
import { conflict, HttpError, notFound } from '../lib/errors';
import { currentUserId } from '../plugins/auth';
import { accessFor } from '../services/billing';
import { planRemindersForUser } from '../services/planner';
import { renderForReminder } from '../services/reminder-content';
import { assertKnownVariables } from './steps';

const idParam = z.object({ id: z.string().min(1) });
const approveBody = z
  .object({
    subject: z.string().trim().min(3).max(200).optional(),
    body: z.string().trim().min(10).max(10_000).optional(),
  })
  .default({});

export async function reminderRoutes(app: FastifyInstance, ctx: AppContext) {
  const { prisma, config } = ctx;

  /** File de validation : premières relances de chaque client, à valider avant envoi. */
  app.get('/reminders/pending', async (request) => {
    const userId = currentUserId(request);
    const now = new Date();
    const [settings, reminders] = await Promise.all([
      prisma.settings.findUniqueOrThrow({ where: { userId } }),
      prisma.reminder.findMany({
        where: { status: 'PENDING_APPROVAL', invoice: { userId } },
        include: { step: true, invoice: { include: { client: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    return {
      items: reminders.map((r) => ({
        id: r.id,
        stepRank: r.stepRank,
        offsetDays: r.step.offsetDays,
        toEmail: r.toEmail,
        createdAt: r.createdAt,
        invoice: {
          id: r.invoice.id,
          number: r.invoice.number,
          amountCents: r.invoice.amountCents,
          dueDate: dbDateToIso(r.invoice.dueDate),
        },
        client: { id: r.invoice.client.id, name: r.invoice.client.name, email: r.invoice.client.email },
        template: { subject: r.subjectOverride ?? r.step.subject, body: r.bodyOverride ?? r.step.body },
        preview: renderForReminder({
          reminder: r,
          step: r.step,
          invoice: r.invoice,
          client: r.invoice.client,
          settings,
          appUrl: config.APP_URL,
          now,
        }),
      })),
    };
  });

  app.post('/reminders/:id/approve', async (request) => {
    const userId = currentUserId(request);
    const { id } = idParam.parse(request.params);
    const body = approveBody.parse(request.body ?? {});
    const reminder = await prisma.reminder.findFirst({ where: { id, invoice: { userId } }, include: { invoice: { include: { user: true } }, step: true } });
    if (!reminder) throw notFound('Relance introuvable.');
    if (reminder.status !== 'PENDING_APPROVAL') throw conflict("Cette relance n'est plus en attente de validation.", 'NOT_PENDING');
    if (reminder.invoice.paidAt || reminder.invoice.stoppedAt) {
      throw conflict('La facture est payée ou ses relances ont été arrêtées.', 'INVOICE_CLOSED');
    }
    if (accessFor(reminder.invoice.user, config, new Date()) === 'INACTIVE') {
      throw new HttpError(402, 'Votre essai gratuit est terminé. Abonnez-vous pour envoyer cette relance.', 'SUBSCRIPTION_INACTIVE');
    }
    const subject = body.subject ?? reminder.subjectOverride ?? reminder.step.subject;
    const text = body.body ?? reminder.bodyOverride ?? reminder.step.body;
    assertKnownVariables(subject, text);

    const now = new Date();
    const sendAt = nextSendingTime(now);
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.reminder.updateMany({
        where: { id, status: 'PENDING_APPROVAL' },
        data: {
          status: 'SCHEDULED',
          approvedAt: now,
          scheduledFor: sendAt,
          subjectOverride: subject === reminder.step.subject ? null : subject,
          bodyOverride: text === reminder.step.body ? null : text,
        },
      });
      if (count === 0) throw conflict("Cette relance n'est plus en attente de validation.", 'NOT_PENDING');
      // Le client est désormais validé : ses relances suivantes partiront automatiquement.
      await tx.client.updateMany({
        where: { id: reminder.invoice.clientId, firstReminderApprovedAt: null },
        data: { firstReminderApprovedAt: now },
      });
    });
    await ctx.enqueueSend(id, sendAt);
    return { id, status: 'SCHEDULED', scheduledFor: sendAt };
  });

  /** Refuser = ce palier ne sera pas envoyé pour cette facture ; le client reste « à valider ». */
  app.post('/reminders/:id/reject', async (request) => {
    const userId = currentUserId(request);
    const { id } = idParam.parse(request.params);
    const reminder = await prisma.reminder.findFirst({ where: { id, invoice: { userId } } });
    if (!reminder) throw notFound('Relance introuvable.');
    const { count } = await prisma.reminder.updateMany({
      where: { id, status: 'PENDING_APPROVAL' },
      data: { status: 'CANCELLED', lastError: 'Refusée lors de la validation' },
    });
    if (count === 0) throw conflict("Cette relance n'est plus en attente de validation.", 'NOT_PENDING');
    return { id, status: 'CANCELLED' };
  });

  /** Lance immédiatement le calcul des relances du compte (sinon : job quotidien de 8 h 05). */
  app.post('/reminders/plan', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    const summary = await planRemindersForUser(ctx, currentUserId(request), new Date());
    return { summary };
  });
}
