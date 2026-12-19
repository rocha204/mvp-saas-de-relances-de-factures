import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { addDays, findUnknownVariables, renderReminderEmail, TEMPLATE_VARIABLES, todayIn, validateSteps } from '@relances/core';
import type { AppContext } from '../context';
import { badRequest, notFound } from '../lib/errors';
import { currentUserId } from '../plugins/auth';
import { senderFromSettings, stopPageUrl } from '../services/reminder-content';

const stepBody = z.object({
  offsetDays: z.number().int().min(1).max(365),
  subject: z.string().trim().min(3).max(200),
  body: z.string().trim().min(10).max(10_000),
  active: z.boolean().default(true),
});
const previewBody = z.object({
  subject: z.string().max(200),
  body: z.string().max(10_000),
  rank: z.number().int().min(1).max(20),
});
const idParam = z.object({ id: z.string().min(1) });

export function assertKnownVariables(...templates: string[]): void {
  const unknown = findUnknownVariables(templates.join('\n'));
  if (unknown.length > 0) {
    throw badRequest(
      `Variables inconnues : ${unknown.map((v) => `{{${v}}}`).join(', ')}. Variables disponibles : ${TEMPLATE_VARIABLES.join(', ')}.`,
      'UNKNOWN_VARIABLES',
    );
  }
}

export async function stepRoutes(app: FastifyInstance, { prisma, config }: AppContext) {
  app.get('/steps', async (request) => {
    const steps = await prisma.reminderStep.findMany({ where: { userId: currentUserId(request) }, orderBy: { rank: 'asc' } });
    return { steps, variables: TEMPLATE_VARIABLES };
  });

  app.put('/steps/:id', async (request) => {
    const userId = currentUserId(request);
    const { id } = idParam.parse(request.params);
    const body = stepBody.parse(request.body);
    assertKnownVariables(body.subject, body.body);
    const steps = await prisma.reminderStep.findMany({ where: { userId } });
    const target = steps.find((s) => s.id === id);
    if (!target) throw notFound('Palier introuvable.');
    const errors = validateSteps(steps.map((s) => (s.id === id ? { rank: s.rank, offsetDays: body.offsetDays } : s)));
    if (errors.length > 0) throw badRequest(errors.join(' '), 'INVALID_SEQUENCE');
    const step = await prisma.reminderStep.update({ where: { id }, data: body });
    return { step };
  });

  // Pas de suppression : un palier déjà utilisé sert d'historique. On le désactive à la place.
  app.post('/steps', async (request, reply) => {
    const userId = currentUserId(request);
    const body = stepBody.parse(request.body);
    assertKnownVariables(body.subject, body.body);
    const steps = await prisma.reminderStep.findMany({ where: { userId } });
    const rank = steps.length + 1;
    const errors = validateSteps([...steps, { rank, offsetDays: body.offsetDays }]);
    if (errors.length > 0) throw badRequest(errors.join(' '), 'INVALID_SEQUENCE');
    const step = await prisma.reminderStep.create({ data: { ...body, userId, rank } });
    return reply.status(201).send({ step });
  });

  app.post('/steps/preview', async (request) => {
    const body = previewBody.parse(request.body);
    assertKnownVariables(body.subject, body.body);
    const settings = await prisma.settings.findUniqueOrThrow({ where: { userId: currentUserId(request) } });
    const today = todayIn(new Date());
    const daysLate = 8;
    const email = renderReminderEmail({
      subjectTemplate: body.subject,
      bodyTemplate: body.body,
      stepRank: body.rank,
      legalNoticeText: settings.legalNoticeText,
      context: {
        clientName: 'Client Exemple SARL',
        invoiceNumber: 'F-2026-001',
        amountCents: 123_456,
        issueDate: addDays(today, -38),
        dueDate: addDays(today, -daysLate),
        daysLate,
        stopUrl: stopPageUrl(config.APP_URL, 'exemple'),
        sender: senderFromSettings(settings),
      },
    });
    return { preview: email };
  });
}
