import type { FastifyInstance } from 'fastify';
import Stripe from 'stripe';
import type { AppContext } from '../context';
import { syncCustomer } from '../services/billing';
import { handleResendEvent, verifySvixSignature, type ResendEvent } from '../services/webhooks';

export async function webhookRoutes(app: FastifyInstance, ctx: AppContext) {
  const { prisma, config } = ctx;
  // La signature porte sur le corps brut : on désactive le parseur JSON dans ce périmètre.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));

  app.post('/webhooks/resend', async (request, reply) => {
    const secret = config.RESEND_WEBHOOK_SECRET;
    if (!secret) return reply.status(503).send({ error: 'WEBHOOK_DISABLED', message: 'RESEND_WEBHOOK_SECRET non configuré.' });
    const header = (name: string) => {
      const v = request.headers[name];
      return Array.isArray(v) ? v[0] : v;
    };
    const raw = typeof request.body === 'string' ? request.body : '';
    const webhookId = header('svix-id');
    const valid = verifySvixSignature({
      secret,
      id: webhookId,
      timestamp: header('svix-timestamp'),
      signature: header('svix-signature'),
      body: raw,
      now: new Date(),
    });
    if (!valid || !webhookId) return reply.status(401).send({ error: 'INVALID_SIGNATURE', message: 'Signature invalide.' });

    let event: ResendEvent;
    try {
      event = JSON.parse(raw) as ResendEvent;
    } catch {
      return reply.status(400).send({ error: 'INVALID_JSON', message: 'Corps JSON invalide.' });
    }
    const result = await handleResendEvent(prisma, webhookId, event, new Date());
    return { result };
  });

  app.post('/webhooks/stripe', async (request, reply) => {
    const secret = config.STRIPE_WEBHOOK_SECRET;
    const { stripe } = ctx;
    if (!stripe || !secret) return reply.status(503).send({ error: 'WEBHOOK_DISABLED', message: 'Stripe non configuré.' });
    const signature = request.headers['stripe-signature'];
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(typeof request.body === 'string' ? request.body : '', signature ?? '', secret);
    } catch (err) {
      if (!(err instanceof Stripe.errors.StripeSignatureVerificationError)) throw err;
      return reply.status(401).send({ error: 'INVALID_SIGNATURE', message: 'Signature invalide.' });
    }
    if (event.type !== 'checkout.session.completed' && !event.type.startsWith('customer.subscription.')) return { result: 'ignored' };
    const { customer } = event.data.object as { customer?: string | { id: string } | null };
    const customerId = typeof customer === 'string' ? customer : customer?.id;
    if (!customerId) return { result: 'ignored' };
    // En cas d'erreur, la réponse 5xx fait réessayer Stripe plus tard.
    const user = await syncCustomer({ ...ctx, stripe }, customerId, new Date());
    return { result: user ? 'processed' : 'unknown-customer' };
  });
}
