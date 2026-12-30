import { isWithinSendingWindow, missingSenderFields, nextSendingTime } from '@relances/core';
import type { PrismaClient } from '@relances/db';
import { formatFrom, MailerError, type Mailer } from '../lib/mailer';
import { accessFor, type BillingConfig } from './billing';
import { oneClickStopUrl, renderForReminder, senderFromSettings } from './reminder-content';

/** Au-delà de ce délai, une relance « en cours d'envoi » est considérée comme abandonnée (crash). */
export const STALE_SENDING_MS = 10 * 60_000;

export type SendOutcome =
  | { outcome: 'SENT'; providerMessageId: string }
  | { outcome: 'CANCELLED' | 'NOT_SENDABLE' | 'SUBSCRIPTION_INACTIVE' }
  | { outcome: 'DEFERRED'; retryAt: Date; reason: 'OUTSIDE_WINDOW' | 'IN_PROGRESS_ELSEWHERE' };

/** Échec temporaire : le job doit être réessayé. */
export class RetryableSendError extends Error {}
/** Échec définitif : la relance est marquée FAILED, inutile de réessayer. */
export class FinalSendError extends Error {}

interface SenderDeps {
  prisma: PrismaClient;
  mailer: Mailer;
  appUrl: string;
  fromAddress: string;
  config: BillingConfig;
}

export async function sendReminder(
  deps: SenderDeps,
  reminderId: string,
  now: Date,
  opts: { isLastAttempt: boolean },
): Promise<SendOutcome> {
  const { prisma } = deps;
  const reminder = await prisma.reminder.findUnique({
    where: { id: reminderId },
    include: { step: true, invoice: { include: { client: true, user: { include: { settings: true } } } } },
  });
  if (!reminder || (reminder.status !== 'SCHEDULED' && reminder.status !== 'SENDING')) {
    return { outcome: 'NOT_SENDABLE' };
  }

  const { invoice } = reminder;
  if (invoice.paidAt || invoice.stoppedAt) {
    await prisma.reminder.updateMany({
      where: { id: reminderId, status: { in: ['SCHEDULED', 'SENDING'] } },
      data: { status: 'CANCELLED', lastError: 'Facture payée ou arrêtée avant envoi' },
    });
    return { outcome: 'CANCELLED' };
  }

  // Essai terminé sans abonnement : la relance reste programmée et sera remise en file à la reprise
  // de l'abonnement (syncCustomer) ou par la planification quotidienne.
  if (accessFor(invoice.user, deps.config, now) === 'INACTIVE') return { outcome: 'SUBSCRIPTION_INACTIVE' };

  // Vérifié au moment de l'envoi, pas seulement à la planification : un réessai peut tomber après 20 h.
  if (!isWithinSendingWindow(now)) {
    return { outcome: 'DEFERRED', retryAt: nextSendingTime(now), reason: 'OUTSIDE_WINDOW' };
  }

  // Horloge réelle (et non `now`) : updatedAt est écrit par Prisma avec l'heure système.
  const staleBefore = new Date(Date.now() - STALE_SENDING_MS);
  if (reminder.status === 'SENDING' && reminder.updatedAt > staleBefore) {
    return {
      outcome: 'DEFERRED',
      retryAt: new Date(reminder.updatedAt.getTime() + STALE_SENDING_MS + 1000),
      reason: 'IN_PROGRESS_ELSEWHERE',
    };
  }

  const settings = invoice.user.settings;
  if (!settings || missingSenderFields(senderFromSettings(settings)).length > 0) {
    await prisma.reminder.update({
      where: { id: reminderId },
      data: { status: 'FAILED', lastError: "Coordonnées de l'émetteur incomplètes" },
    });
    throw new FinalSendError("Coordonnées de l'émetteur incomplètes");
  }

  // Réservation atomique : si deux workers traitent la même relance, un seul passe.
  const claimed = await prisma.reminder.updateMany({
    where: {
      id: reminderId,
      OR: [{ status: 'SCHEDULED' }, { status: 'SENDING', updatedAt: { lte: staleBefore } }],
    },
    data: { status: 'SENDING', attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return { outcome: 'NOT_SENDABLE' };

  let email: ReturnType<typeof renderForReminder>;
  let providerMessageId: string;
  // Tout ce qui suit la réservation est dans le try : une relance ne doit jamais rester bloquée en SENDING.
  try {
    email = renderForReminder({
      reminder,
      step: reminder.step,
      invoice,
      client: invoice.client,
      settings,
      appUrl: deps.appUrl,
      now,
    });
    const result = await deps.mailer.send({
      from: formatFrom(settings.senderName, deps.fromAddress),
      to: reminder.toEmail,
      replyTo: settings.senderEmail,
      subject: email.subject,
      text: email.text,
      html: email.html,
      headers: {
        'List-Unsubscribe': `<${oneClickStopUrl(deps.appUrl, invoice.stopToken)}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
      tags: [
        { name: 'type', value: 'reminder' },
        { name: 'reminder_id', value: reminder.id },
      ],
      // Clé stable par relance : un réessai après un envoi réussi mais non enregistré ne duplique pas l'email.
      idempotencyKey: `reminder-${reminder.id}`,
    });
    providerMessageId = result.providerMessageId;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const retryable = err instanceof MailerError ? err.retryable : true;
    if (retryable && !opts.isLastAttempt) {
      await prisma.reminder.update({ where: { id: reminderId }, data: { status: 'SCHEDULED', lastError: message } });
      throw new RetryableSendError(message);
    }
    await prisma.reminder.update({ where: { id: reminderId }, data: { status: 'FAILED', lastError: message } });
    throw new FinalSendError(message);
  }

  // Si cette écriture échoue, la relance reste SENDING : elle sera reprise après STALE_SENDING_MS
  // avec la même clé d'idempotence, donc sans second email.
  await prisma.reminder.update({
    where: { id: reminderId },
    data: { status: 'SENT', sentAt: now, providerMessageId, sentSubject: email.subject, sentText: email.text, lastError: null },
  });
  return { outcome: 'SENT', providerMessageId };
}
