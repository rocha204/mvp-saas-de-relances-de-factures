import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { todayIn } from '@relances/core';
import type { AppContext } from '../context';
import { notFound } from '../lib/errors';
import { currentUserId } from '../plugins/auth';
import { INVOICE_FILTERS, invoiceWhere, markInvoicePaid, stopInvoices, toInvoiceDto } from '../services/invoices';

const listQuery = z.object({
  filter: z.enum(INVOICE_FILTERS).default('all'),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const idParam = z.object({ id: z.string().min(1) });
const stopBody = z.object({ note: z.string().trim().max(1000).optional() }).default({});

export async function invoiceRoutes(app: FastifyInstance, { prisma }: AppContext) {
  async function findOwned(userId: string, id: string) {
    const invoice = await prisma.invoice.findFirst({ where: { id, userId } });
    if (!invoice) throw notFound('Facture introuvable.');
    return invoice;
  }

  app.get('/invoices', async (request) => {
    const userId = currentUserId(request);
    const query = listQuery.parse(request.query);
    const today = todayIn(new Date());
    const where = invoiceWhere(userId, query.filter, today, query.q);
    const [total, invoices] = await Promise.all([
      prisma.invoice.count({ where }),
      prisma.invoice.findMany({
        where,
        include: { client: true, reminders: { select: { stepRank: true, status: true, sentAt: true, scheduledFor: true } } },
        orderBy: query.filter === 'overdue' ? [{ dueDate: 'asc' }] : [{ dueDate: 'desc' }, { number: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { items: invoices.map((inv) => toInvoiceDto(inv, today)), total, page: query.page, pageSize: query.pageSize };
  });

  app.get('/invoices/:id', async (request) => {
    const userId = currentUserId(request);
    const { id } = idParam.parse(request.params);
    const invoice = await prisma.invoice.findFirst({
      where: { id, userId },
      include: {
        client: true,
        reminders: {
          orderBy: { stepRank: 'asc' },
          include: { step: { select: { offsetDays: true } }, events: { orderBy: { occurredAt: 'asc' } } },
        },
      },
    });
    if (!invoice) throw notFound('Facture introuvable.');
    return {
      invoice: toInvoiceDto(invoice, todayIn(new Date())),
      reminders: invoice.reminders.map((r) => ({
        id: r.id,
        stepRank: r.stepRank,
        offsetDays: r.step.offsetDays,
        status: r.status,
        toEmail: r.toEmail,
        scheduledFor: r.scheduledFor,
        approvedAt: r.approvedAt,
        sentAt: r.sentAt,
        attempts: r.attempts,
        lastError: r.lastError,
        sentSubject: r.sentSubject,
        events: r.events.map((e) => ({ type: e.type, occurredAt: e.occurredAt })),
      })),
    };
  });

  app.post('/invoices/:id/mark-paid', async (request) => {
    const userId = currentUserId(request);
    const { id } = idParam.parse(request.params);
    const invoice = await findOwned(userId, id);
    if (!invoice.paidAt) await markInvoicePaid(prisma, id, new Date());
    return { ok: true };
  });

  app.post('/invoices/:id/mark-unpaid', async (request) => {
    const userId = currentUserId(request);
    const { id } = idParam.parse(request.params);
    await findOwned(userId, id);
    await prisma.invoice.update({ where: { id }, data: { paidAt: null } });
    return { ok: true };
  });

  app.post('/invoices/:id/stop', async (request) => {
    const userId = currentUserId(request);
    const { id } = idParam.parse(request.params);
    const { note } = stopBody.parse(request.body ?? {});
    await findOwned(userId, id);
    await stopInvoices(prisma, { id, userId }, 'MANUAL', new Date(), note);
    return { ok: true };
  });

  app.post('/invoices/:id/resume', async (request) => {
    const userId = currentUserId(request);
    const { id } = idParam.parse(request.params);
    await findOwned(userId, id);
    await prisma.invoice.update({ where: { id }, data: { stoppedAt: null, stopReason: null, stopNote: null } });
    return { ok: true };
  });
}
