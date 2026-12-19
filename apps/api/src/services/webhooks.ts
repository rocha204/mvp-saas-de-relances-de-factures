import { createHmac } from 'node:crypto';
import type { Prisma, PrismaClient, ReminderStatus } from '@relances/db';
import { isUniqueViolation } from '../lib/errors';
import { safeEqual } from '../lib/crypto';
import { stopInvoices } from './invoices';

/**
 * Hypothèse sur le service externe : Resend signe ses webhooks au format Svix
 * (en-têtes svix-id, svix-timestamp, svix-signature ; secret « whsec_<base64> »).
 */
export function verifySvixSignature(params: {
  secret: string;
  id: string | undefined;
  timestamp: string | undefined;
  signature: string | undefined;
  body: string;
  now: Date;
  toleranceSeconds?: number;
}): boolean {
  const { id, timestamp, signature } = params;
  if (!id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  const tolerance = params.toleranceSeconds ?? 300;
  // Refuse les webhooks trop anciens ou datés du futur (rejeu).
  if (!Number.isFinite(ts) || Math.abs(params.now.getTime() / 1000 - ts) > tolerance) return false;
  const key = Buffer.from(params.secret.startsWith('whsec_') ? params.secret.slice(6) : params.secret, 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${params.body}`).digest('base64');
  return signature.split(' ').some((part) => {
    const [version, sig] = part.split(',');
    return version === 'v1' && typeof sig === 'string' && safeEqual(sig, expected);
  });
}

const EVENT_STATUS: Record<string, ReminderStatus> = {
  'email.delivered': 'DELIVERED',
  'email.bounced': 'BOUNCED',
  'email.complained': 'COMPLAINED',
  'email.failed': 'FAILED',
};

// Les webhooks peuvent arriver dans le désordre : on ne fait jamais « reculer » un statut.
const PRECEDENCE: Partial<Record<ReminderStatus, number>> = {
  SENDING: 0,
  SENT: 1,
  DELIVERED: 2,
  FAILED: 3,
  BOUNCED: 3,
  COMPLAINED: 4,
};

export interface ResendEvent {
  type?: string;
  created_at?: string;
  data?: { email_id?: string; [key: string]: unknown };
}

export type WebhookResult = 'processed' | 'duplicate' | 'ignored' | 'unknown-message';

export async function handleResendEvent(
  prisma: PrismaClient,
  webhookId: string,
  event: ResendEvent,
  now: Date,
): Promise<WebhookResult> {
  const messageId = event.data?.email_id;
  if (!event.type || !messageId) return 'ignored';

  const reminder = await prisma.reminder.findUnique({
    where: { providerMessageId: messageId },
    include: { invoice: { select: { clientId: true, userId: true } } },
  });
  const occurredAt = event.created_at ? new Date(event.created_at) : now;

  try {
    await prisma.emailEvent.create({
      data: {
        webhookId,
        reminderId: reminder?.id ?? null,
        providerMessageId: messageId,
        type: event.type,
        occurredAt: Number.isNaN(occurredAt.getTime()) ? now : occurredAt,
        payload: event as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    if (isUniqueViolation(err)) return 'duplicate';
    throw err;
  }
  if (!reminder) return 'unknown-message';

  const next = EVENT_STATUS[event.type];
  if (next && (PRECEDENCE[next] ?? 0) > (PRECEDENCE[reminder.status] ?? 0)) {
    await prisma.reminder.update({ where: { id: reminder.id }, data: { status: next } });
  }

  if (event.type === 'email.bounced' || event.type === 'email.complained') {
    // Adresse rejetée ou email signalé comme spam : continuer nuirait à la réputation d'envoi.
    // On arrête toutes les relances en cours vers ce client, pas seulement cette facture.
    await stopInvoices(
      prisma,
      { userId: reminder.invoice.userId, clientId: reminder.invoice.clientId },
      event.type === 'email.bounced' ? 'BOUNCED' : 'COMPLAINED',
      now,
    );
  }
  return 'processed';
}
