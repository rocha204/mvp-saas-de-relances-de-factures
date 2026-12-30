import type Stripe from 'stripe';
import { billingAccess, MONTHLY_PRICE_CENTS, type BillingAccess } from '@relances/core';
import type { PrismaClient, User } from '@relances/db';
import type { Config } from '../config';
import type { AppContext } from '../context';
import { conflict } from '../lib/errors';
import { requeueOrphans } from './planner';

export type BillingConfig = Pick<Config, 'STRIPE_SECRET_KEY'>;
type BillingUser = Pick<User, 'subscriptionStatus' | 'trialEndsAt'>;
type BillingDeps = Pick<AppContext, 'prisma' | 'config' | 'enqueueSend'> & { stripe: Stripe };

export function accessFor(user: BillingUser, config: BillingConfig, now: Date): BillingAccess {
  return billingAccess({
    billingEnabled: Boolean(config.STRIPE_SECRET_KEY),
    subscriptionStatus: user.subscriptionStatus,
    trialEndsAt: user.trialEndsAt,
    now,
  });
}

const HOUR_MS = 3600_000;
/** Stripe exige une fin d'essai à 48 h au moins ; une heure de marge pour l'horloge. */
const MIN_STRIPE_TRIAL_MS = 49 * HOUR_MS;

/**
 * Fin d'essai transmise à Stripe : s'abonner tôt ne fait pas perdre de jours gratuits. À moins de
 * 49 h de la fin, l'essai est légèrement prolongé plutôt que d'être débité avant la date annoncée.
 */
export function stripeTrialEnd(trialEndsAt: Date, now: Date): number | undefined {
  if (trialEndsAt <= now) return undefined;
  return Math.ceil(Math.max(trialEndsAt.getTime(), now.getTime() + MIN_STRIPE_TRIAL_MS) / 1000);
}

/** Retrouve le tarif mensuel par sa clé, ou le crée : rien à configurer à la main dans Stripe. */
async function ensurePrice(stripe: Stripe): Promise<string> {
  const lookupKey = `relances_mensuel_${MONTHLY_PRICE_CENTS}`;
  const existing = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
  if (existing.data[0]) return existing.data[0].id;
  const price = await stripe.prices.create(
    {
      currency: 'eur',
      unit_amount: MONTHLY_PRICE_CENTS,
      recurring: { interval: 'month' },
      // Le client paie ce montant, TVA éventuelle comprise.
      tax_behavior: 'inclusive',
      lookup_key: lookupKey,
      product_data: { name: 'Relances, abonnement mensuel' },
    },
    { idempotencyKey: lookupKey },
  );
  return price.id;
}

/** Portail client avec résiliation en fin de période, moyen de paiement et factures. */
async function ensurePortalConfiguration(stripe: Stripe): Promise<string> {
  const existing = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const found = existing.data.find((c) => c.metadata?.app === 'relances');
  if (found) return found.id;
  const created = await stripe.billingPortal.configurations.create(
    {
      metadata: { app: 'relances' },
      features: {
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        customer_update: { enabled: true, allowed_updates: ['name', 'address', 'email', 'tax_id'] },
        subscription_cancel: { enabled: true, mode: 'at_period_end' },
      },
    },
    { idempotencyKey: 'relances_portail_v1' },
  );
  return created.id;
}

async function ensureCustomer(prisma: PrismaClient, stripe: Stripe, user: User): Promise<string> {
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await stripe.customers.create(
    { email: user.email, preferred_locales: ['fr'], metadata: { userId: user.id } },
    // Deux clics simultanés ne créent qu'un client Stripe.
    { idempotencyKey: `relances_client_${user.id}` },
  );
  await prisma.user.update({ where: { id: user.id }, data: { stripeCustomerId: customer.id } });
  return customer.id;
}

// Du plus au moins significatif, si un client Stripe a eu plusieurs abonnements.
const STATUS_PRIORITY = ['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete', 'canceled', 'incomplete_expired'];
/** Abonnements encore ouverts : à gérer dans le portail, sans en créer un second. */
const OPEN_STATUSES = ['active', 'trialing', 'past_due', 'unpaid', 'paused'];

const toDate = (seconds: number | null | undefined) => (seconds ? new Date(seconds * 1000) : null);

/**
 * Recopie en base l'état actuel de l'abonnement, relu chez Stripe. Les webhooks peuvent arriver en
 * double ou dans le désordre : on n'utilise jamais leur contenu, seulement l'identité du client.
 * Le verrou sur le compte empêche une lecture ancienne d'écraser une lecture plus récente.
 */
export async function syncCustomer(deps: BillingDeps, customerId: string, now: Date): Promise<User | null> {
  const { prisma, stripe, config } = deps;
  const result = await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE "stripeCustomerId" = ${customerId} FOR NO KEY UPDATE`;
      const before = await tx.user.findUnique({ where: { stripeCustomerId: customerId } });
      if (!before) return null;
      const { data } = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 });
      const rank = (s: Stripe.Subscription) => {
        const i = STATUS_PRIORITY.indexOf(s.status);
        return i === -1 ? STATUS_PRIORITY.length : i;
      };
      const current = [...data].sort((a, b) => rank(a) - rank(b))[0];
      const periodEnd = toDate(current?.items.data[0]?.current_period_end);
      const after = await tx.user.update({
        where: { id: before.id },
        data: {
          subscriptionStatus: current?.status ?? null,
          subscriptionPeriodEnd: periodEnd,
          // Selon le mode de facturation, Stripe renseigne cancel_at ou cancel_at_period_end.
          subscriptionCancelAt: toDate(current?.cancel_at) ?? (current?.cancel_at_period_end ? periodEnd : null),
        },
      });
      return { before, after };
    },
    { maxWait: 10_000, timeout: 30_000 },
  );
  if (!result) return null;
  // Accès retrouvé : les relances déjà programmées, restées bloquées, repartent sans attendre 8 h 05.
  if (accessFor(result.before, config, now) === 'INACTIVE' && accessFor(result.after, config, now) !== 'INACTIVE') {
    await requeueOrphans(deps, now, result.after.id);
  }
  return result.after;
}

export async function createCheckoutUrl(deps: BillingDeps, userId: string, now: Date): Promise<string> {
  const { prisma, stripe, config } = deps;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const customer = await ensureCustomer(prisma, stripe, user);

  // Une page de paiement oubliée dans un autre onglet permettrait de s'abonner deux fois.
  const open = await stripe.checkout.sessions.list({ customer, status: 'open', limit: 100 });
  for (const session of open.data) {
    // Échoue si elle vient d'être payée : la synchronisation ci-dessous le verra.
    await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
  }
  const synced = await syncCustomer(deps, customer, now);
  if (synced?.subscriptionStatus && OPEN_STATUSES.includes(synced.subscriptionStatus)) {
    throw conflict('Vous avez déjà un abonnement. Gérez-le depuis cette page.', 'ALREADY_SUBSCRIBED');
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer,
    line_items: [{ price: await ensurePrice(stripe), quantity: 1 }],
    subscription_data: { trial_end: stripeTrialEnd(user.trialEndsAt, now) },
    locale: 'fr',
    // Nom et adresse figurent sur les factures d'abonnement.
    billing_address_collection: 'required',
    customer_update: { name: 'auto', address: 'auto' },
    success_url: `${config.APP_URL}/billing?checkout=success`,
    cancel_url: `${config.APP_URL}/billing`,
  });
  if (!session.url) throw new Error('Stripe Checkout sans URL de redirection');
  return session.url;
}

export async function createPortalUrl(deps: BillingDeps, customer: string): Promise<string> {
  const session = await deps.stripe.billingPortal.sessions.create({
    customer,
    configuration: await ensurePortalConfiguration(deps.stripe),
    locale: 'fr',
    return_url: `${deps.config.APP_URL}/billing?portal=return`,
  });
  return session.url;
}
