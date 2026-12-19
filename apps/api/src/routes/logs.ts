import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Prisma, ReminderStatus } from '@relances/db';
import type { AppContext } from '../context';
import { notFound } from '../lib/errors';
import { currentUserId } from '../plugins/auth';

const STATUSES = [
  'PENDING_APPROVAL',
  'SCHEDULED',
  'SENDING',
  'SENT',
  'DELIVERED',
  'BOUNCED',
  'COMPLAINED',
  'FAILED',
  'SKIPPED',
  'CANCELLED',
] as const satisfies readonly ReminderStatus[];

const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
const idParam = z.object({ id: z.string().min(1) });

/** Journal d'envoi : à qui, quand, quel palier, et ce qu'en dit le prestataire d'emails. */
export async function logRoutes(app: FastifyInstance, { prisma }: AppContext) {
  app.get('/logs', async (request) => {
    const userId = currentUserId(request);
    const query = listQuery.parse(request.query);
    const where: Prisma.ReminderWhereInput = {
      invoice: { userId },
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { toEmail: { contains: query.q, mode: 'insensitive' } },
              { invoice: { number: { contains: query.q, mode: 'insensitive' } } },
              { invoice: { client: { name: { contains: query.q, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };
    const [total, reminders] = await Promise.all([
      prisma.reminder.count({ where }),
      prisma.reminder.findMany({
        where,
        include: {
          invoice: { select: { id: true, number: true, client: { select: { name: true } } } },
          step: { select: { offsetDays: true } },
          events: { orderBy: { occurredAt: 'asc' }, select: { type: true, occurredAt: true } },
        },
        orderBy: { updatedAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return {
      total,
      page: query.page,
      pageSize: query.pageSize,
      items: reminders.map((r) => ({
        id: r.id,
        invoice: { id: r.invoice.id, number: r.invoice.number },
        clientName: r.invoice.client.name,
        toEmail: r.toEmail,
        stepRank: r.stepRank,
        offsetDays: r.step.offsetDays,
        status: r.status,
        requiresApproval: r.requiresApproval,
        approvedAt: r.approvedAt,
        scheduledFor: r.scheduledFor,
        sentAt: r.sentAt,
        attempts: r.attempts,
        lastError: r.lastError,
        updatedAt: r.updatedAt,
        events: r.events,
      })),
    };
  });

  app.get('/logs/:id', async (request) => {
    const { id } = idParam.parse(request.params);
    const reminder = await prisma.reminder.findFirst({
      where: { id, invoice: { userId: currentUserId(request) } },
      include: { events: { orderBy: { occurredAt: 'asc' } }, invoice: { select: { number: true } } },
    });
    if (!reminder) throw notFound('Relance introuvable.');
    return {
      id: reminder.id,
      invoiceNumber: reminder.invoice.number,
      status: reminder.status,
      toEmail: reminder.toEmail,
      sentAt: reminder.sentAt,
      sentSubject: reminder.sentSubject,
      sentText: reminder.sentText,
      providerMessageId: reminder.providerMessageId,
      lastError: reminder.lastError,
      events: reminder.events.map((e) => ({ type: e.type, occurredAt: e.occurredAt })),
    };
  });
}
