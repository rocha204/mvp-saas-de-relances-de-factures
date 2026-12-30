import type { FastifyInstance } from 'fastify';
import { MONTHLY_PRICE_CENTS, TRIAL_DAYS } from '@relances/core';
import type { User } from '@relances/db';
import type { AppContext } from '../context';
import { conflict, HttpError } from '../lib/errors';
import { currentUserId } from '../plugins/auth';
import { accessFor, createCheckoutUrl, createPortalUrl, syncCustomer } from '../services/billing';

/** Offre affichée à l'inscription, avant toute connexion. */
export async function publicBillingRoutes(app: FastifyInstance, { stripe }: AppContext) {
  app.get('/public/offer', async () => ({
    billingEnabled: stripe !== null,
    priceCents: MONTHLY_PRICE_CENTS,
    trialDays: TRIAL_DAYS,
  }));
}

export async function billingRoutes(app: FastifyInstance, ctx: AppContext) {
  const { prisma, config } = ctx;
  const limit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  const deps = () => {
    if (!ctx.stripe) throw new HttpError(503, "Le paiement n'est pas encore configuré.", 'BILLING_DISABLED');
    return { ...ctx, stripe: ctx.stripe };
  };
  const view = (user: User) => ({
    access: accessFor(user, config, new Date()),
    priceCents: MONTHLY_PRICE_CENTS,
    trialEndsAt: user.trialEndsAt,
    subscription: user.subscriptionStatus
      ? { status: user.subscriptionStatus, periodEnd: user.subscriptionPeriodEnd, cancelAt: user.subscriptionCancelAt }
      : null,
    // Clé de test : aucun paiement réel, l'interface le signale.
    testMode: /^(sk|rk)_test_/.test(config.STRIPE_SECRET_KEY ?? ''),
  });
  const loadUser = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });

  app.get('/billing', async (request) => view(await loadUser(currentUserId(request))));

  /** Relit l'abonnement chez Stripe : au retour du paiement, le webhook n'est pas toujours déjà arrivé. */
  app.post('/billing/refresh', limit, async (request) => {
    const user = await loadUser(currentUserId(request));
    if (!user.stripeCustomerId) return view(user);
    return view((await syncCustomer(deps(), user.stripeCustomerId, new Date())) ?? user);
  });

  app.post('/billing/checkout', limit, async (request) => ({
    url: await createCheckoutUrl(deps(), currentUserId(request), new Date()),
  }));

  app.post('/billing/portal', limit, async (request) => {
    const billing = deps();
    const user = await loadUser(currentUserId(request));
    if (!user.stripeCustomerId) throw conflict("Vous n'avez pas encore d'abonnement.", 'NO_SUBSCRIPTION');
    return { url: await createPortalUrl(billing, user.stripeCustomerId) };
  });
}
