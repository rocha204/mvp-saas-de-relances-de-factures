/** Abonnement : essai, paiement, webhooks et blocage des envois (ignoré sans TEST_DATABASE_URL, sauf les calculs). */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isoToDbDate, nextSendingTime, todayIn } from '@relances/core';
import { stripeTrialEnd } from '../src/services/billing';
import { startFakeStripe } from './fake-stripe';

// Avant les imports : le logger lit ce niveau à son chargement.
vi.hoisted(() => {
  process.env.LOG_LEVEL = 'fatal';
});

const HOUR = 3600_000;
const DAY = 24 * HOUR;

describe('stripeTrialEnd', () => {
  const now = new Date('2026-12-21T09:00:00Z');
  const at = (ms: number) => new Date(now.getTime() + ms);

  it("conserve les jours d'essai restants", () => {
    expect(stripeTrialEnd(at(10 * DAY), now)).toBe(at(10 * DAY).getTime() / 1000);
  });
  it('respecte le minimum de 48 h de Stripe en fin d’essai', () => {
    expect(stripeTrialEnd(at(HOUR), now)).toBe(at(49 * HOUR).getTime() / 1000);
  });
  it("prélève tout de suite une fois l'essai terminé", () => {
    expect(stripeTrialEnd(at(-1), now)).toBeUndefined();
  });
});

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)('abonnement (API + faux Stripe)', async () => {
  process.env.DATABASE_URL = TEST_DB;
  process.env.APP_URL = 'http://localhost:3000';
  process.env.EMAIL_TRANSPORT = 'console';
  process.env.STRIPE_SECRET_KEY = 'sk_test_fake';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';

  const { getPrisma, disconnectPrisma } = await import('@relances/db');
  const { buildApp } = await import('../src/app');
  const { getConfig } = await import('../src/config');
  const { ConsoleMailer } = await import('../src/lib/mailer');
  const { sendReminder } = await import('../src/services/sender');

  const prisma = getPrisma();
  const config = getConfig();
  const mailer = new ConsoleMailer();
  const fake = await startFakeStripe();
  const enqueued: string[] = [];
  const app = await buildApp({
    prisma,
    config,
    mailer,
    enqueueSend: async (id) => {
      enqueued.push(id);
    },
    stripe: fake.stripe,
  });
  const email = `billing-${Date.now()}@example.com`;
  let cookie = '';
  let userId = '';
  let reminderId = '';
  let customerId = '';

  const api = async (method: 'GET' | 'POST', url: string) => {
    const res = await app.inject({ method, url: `/api${url}`, headers: { cookie } });
    return { status: res.statusCode, body: res.json() };
  };
  const webhook = async (type: string, object: unknown, secret = 'whsec_test') => {
    const payload = JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object } });
    const signature = fake.stripe.webhooks.generateTestHeaderString({ payload, secret });
    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks/stripe',
      headers: { 'content-type': 'application/json', 'stripe-signature': signature },
      payload,
    });
    return { status: res.statusCode, body: res.json() };
  };
  const setTrialEnd = (ms: number) => prisma.user.update({ where: { id: userId }, data: { trialEndsAt: new Date(Date.now() + ms) } });
  /** Tente l'envoi au prochain créneau autorisé (essai déjà terminé à cette date dans ces tests). */
  const send = () =>
    sendReminder({ prisma, mailer, appUrl: config.APP_URL, fromAddress: config.EMAIL_FROM_ADDRESS, config }, reminderId, nextSendingTime(new Date()), {
      isLastAttempt: false,
    });

  beforeAll(async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email, password: 'motdepasse-solide' } });
    cookie = `sid=${res.cookies.find((c) => c.name === 'sid')?.value}`;
    userId = res.json().user.id;
    await prisma.settings.update({ where: { userId }, data: { senderName: 'Studio', senderAddress: '1 rue du Test, Lyon' } });
    const client = await prisma.client.create({ data: { userId, name: 'Client', email: 'c@client.example' } });
    const dueDate = addDays(todayIn(new Date()), -2);
    await prisma.invoice.create({
      data: {
        userId,
        clientId: client.id,
        number: 'S1',
        amountCents: 10_000,
        issueDate: isoToDbDate(addDays(dueDate, -30)),
        dueDate: isoToDbDate(dueDate),
        stopToken: `billing-${Date.now()}`,
      },
    });
  });

  beforeEach(() => {
    fake.state.failWith = null;
    enqueued.length = 0;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await app.close();
    await fake.close();
    await disconnectPrisma();
  });

  it("démarre un essai de 14 jours à l'inscription, sans passer par Stripe", async () => {
    const { body } = await api('GET', '/billing');
    expect(body).toMatchObject({ access: 'TRIAL', priceCents: 1900, subscription: null, testMode: true });
    const days = (new Date(body.trialEndsAt).getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(13.99);
    expect(days).toBeLessThanOrEqual(14);
    expect(fake.state.calls).toHaveLength(0);
  });

  it('refuse le portail à un compte jamais abonné', async () => {
    expect(await api('POST', '/billing/portal')).toMatchObject({ status: 409, body: { error: 'NO_SUBSCRIPTION' } });
  });

  it('planifie pendant l’essai, puis bloque planification et validation une fois l’essai terminé', async () => {
    expect((await api('POST', '/reminders/plan')).body.summary).toMatchObject({ awaitingApproval: 1 });
    const pending = await api('GET', '/reminders/pending');
    reminderId = pending.body.items[0].id;

    await setTrialEnd(-1000);
    expect((await api('GET', '/billing')).body.access).toBe('INACTIVE');
    expect((await api('POST', '/reminders/plan')).body.summary.ignoredReason).toBe('SUBSCRIPTION_INACTIVE');
    expect(await api('POST', `/reminders/${reminderId}/approve`)).toMatchObject({ status: 402, body: { error: 'SUBSCRIPTION_INACTIVE' } });
  });

  it("n'envoie pas une relance déjà programmée, sans la perdre", async () => {
    await setTrialEnd(DAY);
    expect((await api('POST', `/reminders/${reminderId}/approve`)).status).toBe(200);
    await setTrialEnd(-1000);
    expect((await send()).outcome).toBe('SUBSCRIPTION_INACTIVE');
    expect(mailer.outbox).toHaveLength(0);
    expect((await prisma.reminder.findUniqueOrThrow({ where: { id: reminderId } })).status).toBe('SCHEDULED');
  });

  it("ouvre un paiement de 19 € par mois en conservant les jours d'essai restants", async () => {
    const user = await setTrialEnd(5 * DAY);
    const { status, body } = await api('POST', '/billing/checkout');
    expect({ status, body }).toEqual({ status: 200, body: { url: 'https://checkout.stripe.test/pay' } });
    const price = fake.lastCall('POST', '/prices')!.params;
    expect([price.get('unit_amount'), price.get('currency'), price.get('recurring[interval]')]).toEqual(['1900', 'eur', 'month']);
    const session = fake.lastCall('POST', '/checkout/sessions')!.params;
    expect(session.get('mode')).toBe('subscription');
    expect(session.get('line_items[0][price]')).toBe(fake.state.prices[0]!.id);
    expect(session.get('subscription_data[trial_end]')).toBe(String(Math.ceil(user.trialEndsAt.getTime() / 1000)));
    customerId = (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).stripeCustomerId!;
    expect(session.get('customer')).toBe(customerId);
  });

  it('réutilise client et tarif, ferme la page de paiement précédente, et prélève sans essai s’il est terminé', async () => {
    await setTrialEnd(-1000);
    expect((await api('POST', '/billing/checkout')).status).toBe(200);
    expect(fake.state.prices).toHaveLength(1);
    expect(fake.state.calls.filter((c) => c.path === '/customers')).toHaveLength(1);
    expect(fake.state.sessions.map((s) => s.status)).toEqual(['expired', 'open']);
    expect(fake.lastCall('POST', '/checkout/sessions')!.params.has('subscription_data[trial_end]')).toBe(false);
  });

  it('rejette un webhook mal signé', async () => {
    expect((await webhook('customer.subscription.updated', { customer: customerId }, 'whsec_autre')).status).toBe(401);
    const unsigned = await app.inject({ method: 'POST', url: '/api/webhooks/stripe', payload: { type: 'x' } });
    expect(unsigned.statusCode).toBe(401);
  });

  it("active l'abonnement par webhook et remet en file les relances bloquées", async () => {
    const periodEnd = Math.floor((Date.now() + 30 * DAY) / 1000);
    fake.state.subscriptions.push({
      id: 'sub_1',
      customer: customerId,
      status: 'active',
      cancel_at: null,
      cancel_at_period_end: false,
      items: { data: [{ current_period_end: periodEnd }] },
    });
    expect((await webhook('customer.subscription.created', { customer: customerId })).body.result).toBe('processed');
    expect(enqueued).toEqual([reminderId]);
    expect((await api('GET', '/billing')).body).toMatchObject({
      access: 'SUBSCRIBED',
      subscription: { status: 'active', periodEnd: new Date(periodEnd * 1000).toISOString(), cancelAt: null },
    });
    // Un second événement ne remet rien en file.
    await webhook('customer.subscription.updated', { customer: customerId });
    expect(enqueued).toHaveLength(1);
  });

  it('refuse un second abonnement', async () => {
    expect(await api('POST', '/billing/checkout')).toMatchObject({ status: 409, body: { error: 'ALREADY_SUBSCRIBED' } });
  });

  it('garde l’accès jusqu’à la fin de la période après une résiliation, puis le ferme', async () => {
    const sub = fake.state.subscriptions[0]!;
    sub.cancel_at_period_end = true;
    await webhook('customer.subscription.updated', { customer: customerId });
    const { body } = await api('GET', '/billing');
    expect(body.access).toBe('SUBSCRIBED');
    expect(body.subscription.cancelAt).toBe(body.subscription.periodEnd);

    sub.status = 'canceled';
    // L'événement prétend que l'abonnement est actif (ordre inversé) : seul l'état relu chez Stripe compte.
    await webhook('customer.subscription.updated', { customer: customerId, status: 'active' });
    expect((await api('GET', '/billing')).body.access).toBe('INACTIVE');
  });

  it('retient l’abonnement actif quand un ancien est résilié, au retour du paiement', async () => {
    fake.state.subscriptions.push({ ...fake.state.subscriptions[0]!, id: 'sub_2', status: 'past_due', cancel_at_period_end: false });
    expect((await api('POST', '/billing/refresh')).body).toMatchObject({ access: 'SUBSCRIBED', subscription: { status: 'past_due' } });
  });

  it('ouvre le portail client avec résiliation, en créant sa configuration une seule fois', async () => {
    for (let i = 0; i < 2; i += 1) {
      expect((await api('POST', '/billing/portal')).body.url).toBe('https://billing.stripe.test/portal');
    }
    expect(fake.state.portals).toHaveLength(1);
    expect(fake.lastCall('POST', '/billing_portal/configurations')!.params.get('features[subscription_cancel][enabled]')).toBe('true');
  });

  it('ignore les événements et clients inconnus', async () => {
    expect((await webhook('invoice.paid', { customer: customerId })).body.result).toBe('ignored');
    expect((await webhook('customer.subscription.updated', { customer: 'cus_inconnu' })).body.result).toBe('unknown-customer');
  });

  it('traduit une clé Stripe invalide en 502, jamais en 401 (qui déconnecterait l’utilisateur)', async () => {
    fake.state.failWith = 401;
    expect(await api('POST', '/billing/refresh')).toMatchObject({ status: 502, body: { error: 'STRIPE_ERROR' } });
    expect((await webhook('customer.subscription.updated', { customer: customerId })).status).toBe(502);
  });

  it('envoie la relance conservée une fois l’accès rétabli', async () => {
    expect((await send()).outcome).toBe('SENT');
  });
});
