import type { FastifyInstance } from 'fastify';
import { missingSenderFields, monthBounds, SENT_STATES, todayIn } from '@relances/core';
import type { ReminderStatus } from '@relances/db';
import type { AppContext } from '../context';
import { currentUserId } from '../plugins/auth';
import { invoiceWhere } from '../services/invoices';
import { senderFromSettings } from '../services/reminder-content';

export async function dashboardRoutes(app: FastifyInstance, { prisma }: AppContext) {
  app.get('/dashboard', async (request) => {
    const userId = currentUserId(request);
    const now = new Date();
    const today = todayIn(now);
    const month = monthBounds(now);
    const [outstanding, overdue, recovered, pendingApproval, scheduled, settings] = await Promise.all([
      prisma.invoice.aggregate({ where: { userId, paidAt: null }, _sum: { amountCents: true }, _count: true }),
      // Même définition que le filtre « en retard » de la liste (hors factures arrêtées).
      prisma.invoice.aggregate({ where: invoiceWhere(userId, 'overdue', today), _sum: { amountCents: true }, _count: true }),
      // « Récupéré » : payé ce mois-ci après au moins une relance envoyée.
      prisma.invoice.aggregate({
        where: {
          userId,
          paidAt: { gte: month.start, lt: month.end },
          reminders: { some: { status: { in: SENT_STATES as ReminderStatus[] } } },
        },
        _sum: { amountCents: true },
        _count: true,
      }),
      prisma.reminder.count({ where: { status: 'PENDING_APPROVAL', invoice: { userId } } }),
      prisma.reminder.count({ where: { status: { in: ['SCHEDULED', 'SENDING'] }, invoice: { userId } } }),
      prisma.settings.findUniqueOrThrow({ where: { userId } }),
    ]);
    return {
      outstanding: { amountCents: outstanding._sum.amountCents ?? 0, count: outstanding._count },
      overdue: { amountCents: overdue._sum.amountCents ?? 0, count: overdue._count },
      recoveredThisMonth: { amountCents: recovered._sum.amountCents ?? 0, count: recovered._count },
      pendingApprovalCount: pendingApproval,
      scheduledCount: scheduled,
      missingSenderFields: missingSenderFields(senderFromSettings(settings)),
    };
  });
}
