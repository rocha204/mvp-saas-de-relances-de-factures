import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { notFound } from '../lib/errors';
import { stopInvoices } from '../services/invoices';

const tokenParam = z.object({ token: z.string().min(16).max(100) });
const REASONS = { ALREADY_PAID: 'Déjà réglée', DISPUTE: 'Facture contestée', OTHER: 'Autre' } as const;
const stopBody = z.object({
  reason: z.enum(Object.keys(REASONS) as [keyof typeof REASONS, ...(keyof typeof REASONS)[]]).optional(),
  message: z.string().trim().max(1000).optional(),
  'List-Unsubscribe': z.string().optional(),
});

/** Routes sans authentification, utilisées par le destinataire des relances. */
export async function publicRoutes(app: FastifyInstance, { prisma }: AppContext) {
  // Désinscription « un clic » (RFC 8058) : les messageries envoient un POST urlencodé.
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(String(body))));
  });

  const limit = { rateLimit: { max: 30, timeWindow: '1 minute' } };

  app.get('/public/stop/:token', { config: limit }, async (request) => {
    const { token } = tokenParam.parse(request.params);
    const invoice = await prisma.invoice.findUnique({ where: { stopToken: token }, include: { user: { include: { settings: true } } } });
    if (!invoice) throw notFound('Lien invalide.');
    return {
      invoiceNumber: invoice.number,
      senderName: invoice.user.settings?.senderName ?? '',
      state: invoice.paidAt ? 'paid' : invoice.stoppedAt ? 'stopped' : 'active',
    };
  });

  // POST uniquement : les antivirus de messagerie suivent les liens GET, ils ne doivent pas arrêter les relances.
  app.post('/public/stop/:token', { config: limit }, async (request) => {
    const { token } = tokenParam.parse(request.params);
    const body = stopBody.parse(request.body ?? {});
    const invoice = await prisma.invoice.findUnique({ where: { stopToken: token }, select: { id: true } });
    if (!invoice) throw notFound('Lien invalide.');
    const note = body['List-Unsubscribe']
      ? 'Désinscription en un clic depuis la messagerie'
      : [body.reason ? REASONS[body.reason] : null, body.message].filter(Boolean).join(' — ') || null;
    await stopInvoices(prisma, { id: invoice.id }, 'RECIPIENT', new Date(), note);
    return { ok: true };
  });
}
