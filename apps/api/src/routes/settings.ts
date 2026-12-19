import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DEFAULT_LEGAL_NOTICE, missingSenderFields } from '@relances/core';
import type { AppContext } from '../context';
import { currentUserId } from '../plugins/auth';
import { senderFromSettings } from '../services/reminder-content';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const settingsBody = z.object({
  senderName: z.string().trim().min(1).max(200),
  senderEmail: z.email().max(254),
  senderAddress: z.string().trim().min(5).max(500),
  senderPhone: optionalText(50),
  senderSiret: optionalText(20).refine((v) => v === null || /^\d{14}$/.test(v.replace(/\s/g, '')), {
    message: 'Le SIRET doit comporter 14 chiffres.',
  }),
  paymentInstructions: optionalText(2000),
  legalNoticeText: z.string().trim().min(20).max(3000),
});

export async function settingsRoutes(app: FastifyInstance, { prisma }: AppContext) {
  app.get('/settings', async (request) => {
    const settings = await prisma.settings.findUniqueOrThrow({ where: { userId: currentUserId(request) } });
    return { settings, missingFields: missingSenderFields(senderFromSettings(settings)), defaultLegalNotice: DEFAULT_LEGAL_NOTICE };
  });

  app.put('/settings', async (request) => {
    const body = settingsBody.parse(request.body);
    const settings = await prisma.settings.update({ where: { userId: currentUserId(request) }, data: body });
    return { settings, missingFields: missingSenderFields(senderFromSettings(settings)), defaultLegalNotice: DEFAULT_LEGAL_NOTICE };
  });
}
