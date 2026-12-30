/**
 * Test de bout en bout sur une vraie base PostgreSQL (ignoré sans TEST_DATABASE_URL).
 * Base dédiée obligatoire : le test crée et supprime ses propres comptes.
 */
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, todayIn } from '@relances/core';

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)('parcours complet (API + planification + envoi)', async () => {
  process.env.DATABASE_URL = TEST_DB;
  process.env.APP_URL = 'http://localhost:3000';
  process.env.EMAIL_TRANSPORT = 'console';
  process.env.LOG_LEVEL = 'warn';
  const webhookSecretBytes = Buffer.from('secret-webhook-de-test-integration');
  process.env.RESEND_WEBHOOK_SECRET = `whsec_${webhookSecretBytes.toString('base64')}`;

  const { getPrisma, disconnectPrisma } = await import('@relances/db');
  const { buildApp } = await import('../src/app');
  const { getConfig } = await import('../src/config');
  const { ConsoleMailer, MailerError } = await import('../src/lib/mailer');
  const { planRemindersForUser } = await import('../src/services/planner');
  const { sendReminder, RetryableSendError, FinalSendError } = await import('../src/services/sender');

  const prisma = getPrisma();
  const config = getConfig();
  const mailer = new ConsoleMailer();
  const enqueued: string[] = [];
  const enqueueSend = async (id: string) => {
    enqueued.push(id);
  };
  const app = await buildApp({ prisma, config, mailer, enqueueSend, stripe: null });
  const email = `integration-${Date.now()}@example.com`;
  let cookie = '';

  const today = todayIn(new Date());
  const monday10h = new Date('2026-12-21T09:00:00Z'); // lundi 10 h à Paris
  const sunday12h = new Date('2026-12-20T11:00:00Z');
  const sender = { prisma, mailer, appUrl: config.APP_URL, fromAddress: config.EMAIL_FROM_ADDRESS, config };

  const api = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) => {
    const res = await app.inject({ method, url, payload: payload as never, headers: { cookie } });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };

  const csv = [
    'numero;client;email_client;montant_ttc;date_emission;date_echeance;paye',
    `A1;Atelier A;a@client.example;100,00;${addDays(today, -30)};${addDays(today, -1)};non`,
    `A2;Atelier A;a@client.example;200,00;${addDays(today, -40)};${addDays(today, -8)};non`,
    `B1;Bureau B;b@client.example;300,00;${addDays(today, -50)};${addDays(today, -20)};non`,
    `C1;Cabinet C;c@client.example;400,00;${addDays(today, -5)};${addDays(today, 10)};non`,
    `D1;Dépôt D;d@client.example;500,00;${addDays(today, -40)};${addDays(today, -10)};oui`,
    `E1;;pas-un-email;abc;01/01/2026;01/02/2026;non`,
  ].join('\n');

  beforeAll(async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email, password: 'motdepasse-solide' } });
    expect(res.statusCode).toBe(201);
    const sid = res.cookies.find((c) => c.name === 'sid');
    expect(sid?.httpOnly).toBe(true);
    cookie = `sid=${sid?.value}`;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await app.close();
    await disconnectPrisma();
  });

  it('refuse les routes protégées sans session', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/invoices' });
    expect(res.statusCode).toBe(401);
  });

  it("ne planifie rien tant que les coordonnées de l'émetteur sont incomplètes", async () => {
    const { body } = await api('POST', '/api/reminders/plan');
    expect(body.summary.ignoredReason).toBe('SENDER_PROFILE_INCOMPLETE');
    const settings = await api('PUT', '/api/settings', {
      senderName: 'Studio Test',
      senderEmail: 'contact@studio.example',
      senderAddress: '1 place du Test, 69001 Lyon',
      senderSiret: '123 456 789 00012',
      legalNoticeText: 'Pénalités de retard : 3 fois le taux légal. Indemnité forfaitaire : 40 €.',
    });
    expect(settings.status).toBe(200);
    expect(settings.body.missingFields).toEqual([]);
  });

  it('importe le CSV (aperçu puis import réel) en ignorant les lignes invalides', async () => {
    const boundary = '----relances-test';
    const payload = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="factures.csv"\r\nContent-Type: text/csv\r\n\r\n${csv}\r\n--${boundary}--\r\n`;
    const headers = { cookie, 'content-type': `multipart/form-data; boundary=${boundary}` };
    const dry = await app.inject({ method: 'POST', url: '/api/imports?dryRun=true', headers, payload });
    expect(dry.json()).toMatchObject({ dryRun: true, validRows: 5, toCreate: 5, toUpdate: 0 });
    expect(await prisma.invoice.count({ where: { user: { email } } })).toBe(0);

    const real = await app.inject({ method: 'POST', url: '/api/imports?dryRun=false', headers, payload });
    expect(real.statusCode).toBe(201);
    expect(real.json()).toMatchObject({ created: 5, updated: 0 });
    expect(real.json().errors.length).toBeGreaterThan(0);

    const again = await app.inject({ method: 'POST', url: '/api/imports?dryRun=false', headers, payload });
    expect(again.json()).toMatchObject({ created: 0, updated: 5 });
  });

  it('calcule les statuts dans la liste', async () => {
    const { body } = await api('GET', '/api/invoices?filter=all');
    const byNumber = Object.fromEntries(body.items.map((i: { number: string; statusLabel: string }) => [i.number, i.statusLabel]));
    expect(byNumber).toMatchObject({ A1: 'En retard de 1 jour', A2: 'En retard de 8 jours', C1: 'À jour', D1: 'Payée' });
  });

  it('met en attente de validation une seule relance par client, avec rattrapage', async () => {
    const { body } = await api('POST', '/api/reminders/plan');
    expect(body.summary).toMatchObject({ scheduled: 0, awaitingApproval: 2, skipped: 3 });
    const pending = await api('GET', '/api/reminders/pending');
    const items = pending.body.items as { invoice: { number: string }; stepRank: number; preview: { text: string } }[];
    expect(items.map((i) => [i.invoice.number, i.stepRank]).sort()).toEqual([
      ['A2', 2],
      ['B1', 3],
    ]);
    const b1 = items.find((i) => i.invoice.number === 'B1');
    expect(b1?.preview.text).toContain('40 €');
    expect(b1?.preview.text).toContain('Facture n° B1');
    expect(enqueued).toEqual([]);
  });

  it('est idempotente : une 2e planification le même jour ne crée rien', async () => {
    const before = await prisma.reminder.count({ where: { invoice: { user: { email } } } });
    const { body } = await api('POST', '/api/reminders/plan');
    expect(body.summary).toMatchObject({ scheduled: 0, awaitingApproval: 0, skipped: 0 });
    expect(await prisma.reminder.count({ where: { invoice: { user: { email } } } })).toBe(before);
  });

  it("envoie la relance validée une seule fois, même en cas d'appels concurrents", async () => {
    const pending = await api('GET', '/api/reminders/pending');
    const a2 = pending.body.items.find((i: { invoice: { number: string } }) => i.invoice.number === 'A2');
    const approved = await api('POST', `/api/reminders/${a2.id}/approve`, { subject: 'Relance personnalisée {{invoice_number}}' });
    expect(approved.status).toBe(200);
    expect(enqueued).toEqual([a2.id]);

    const results = await Promise.allSettled([
      sendReminder(sender, a2.id, monday10h, { isLastAttempt: false }),
      sendReminder(sender, a2.id, monday10h, { isLastAttempt: false }),
      sendReminder(sender, a2.id, monday10h, { isLastAttempt: false }),
    ]);
    const outcomes = results.map((r) => (r.status === 'fulfilled' ? r.value.outcome : 'error'));
    expect(outcomes.filter((o) => o === 'SENT')).toHaveLength(1);
    expect(mailer.outbox.filter((m) => m.subject === 'Relance personnalisée A2')).toHaveLength(1);
    const later = await sendReminder(sender, a2.id, monday10h, { isLastAttempt: false });
    expect(later.outcome).toBe('NOT_SENDABLE');
    expect(mailer.outbox).toHaveLength(1);
    expect(mailer.outbox[0]?.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
  });

  it('envoie ensuite automatiquement les relances du client validé', async () => {
    const { body } = await api('POST', '/api/reminders/plan');
    expect(body.summary).toMatchObject({ scheduled: 1, awaitingApproval: 0 });
    const a1 = await prisma.reminder.findFirstOrThrow({ where: { invoice: { number: 'A1', user: { email } } } });
    expect(a1).toMatchObject({ status: 'SCHEDULED', stepRank: 1, requiresApproval: false });
  });

  it("n'envoie pas le dimanche : la relance est reportée au lundi 8 h", async () => {
    const a1 = await prisma.reminder.findFirstOrThrow({ where: { invoice: { number: 'A1', user: { email } } } });
    const result = await sendReminder(sender, a1.id, sunday12h, { isLastAttempt: false });
    expect(result).toMatchObject({ outcome: 'DEFERRED', reason: 'OUTSIDE_WINDOW' });
    if (result.outcome === 'DEFERRED') expect(result.retryAt.toISOString()).toBe('2026-12-21T07:00:00.000Z');
  });

  it("remet la relance en file sur erreur temporaire, puis l'échoue à la dernière tentative", async () => {
    const a1 = await prisma.reminder.findFirstOrThrow({ where: { invoice: { number: 'A1', user: { email } } } });
    const flaky = {
      send: async () => {
        throw new MailerError('Resend 503 : indisponible', true, 503);
      },
    };
    await expect(sendReminder({ ...sender, mailer: flaky }, a1.id, monday10h, { isLastAttempt: false })).rejects.toBeInstanceOf(
      RetryableSendError,
    );
    expect(await prisma.reminder.findUniqueOrThrow({ where: { id: a1.id } })).toMatchObject({ status: 'SCHEDULED', attempts: 1 });
    await expect(sendReminder({ ...sender, mailer: flaky }, a1.id, monday10h, { isLastAttempt: true })).rejects.toBeInstanceOf(
      FinalSendError,
    );
    expect(await prisma.reminder.findUniqueOrThrow({ where: { id: a1.id } })).toMatchObject({ status: 'FAILED', attempts: 2 });
  });

  it("arrête les relances via le lien public (POST uniquement)", async () => {
    const b1 = await prisma.invoice.findFirstOrThrow({ where: { number: 'B1', user: { email } } });
    const info = await app.inject({ method: 'GET', url: `/api/public/stop/${b1.stopToken}` });
    expect(info.json()).toMatchObject({ invoiceNumber: 'B1', senderName: 'Studio Test', state: 'active' });
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: b1.id } })).toMatchObject({ stoppedAt: null });

    const oneClick = await app.inject({
      method: 'POST',
      url: `/api/public/stop/${b1.stopToken}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'List-Unsubscribe=One-Click',
    });
    expect(oneClick.statusCode).toBe(200);
    const stopped = await prisma.invoice.findUniqueOrThrow({ where: { id: b1.id }, include: { reminders: true } });
    expect(stopped.stopReason).toBe('RECIPIENT');
    expect(stopped.reminders.find((r) => r.stepRank === 3)?.status).toBe('CANCELLED');
  });

  it('enregistre la délivrance via webhook signé, une seule fois', async () => {
    const sent = await prisma.reminder.findFirstOrThrow({ where: { status: 'SENT', invoice: { user: { email } } } });
    const body = JSON.stringify({ type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: sent.providerMessageId } });
    const ts = String(Math.floor(Date.now() / 1000));
    // Identifiant unique par exécution : les événements survivent à la suppression du compte de test.
    const webhookId = `evt_${Date.now()}`;
    const signature = `v1,${createHmac('sha256', webhookSecretBytes).update(`${webhookId}.${ts}.${body}`).digest('base64')}`;
    const headers = { 'content-type': 'application/json', 'svix-id': webhookId, 'svix-timestamp': ts, 'svix-signature': signature };
    const first = await app.inject({ method: 'POST', url: '/api/webhooks/resend', headers, payload: body });
    expect(first.json()).toEqual({ result: 'processed' });
    const dup = await app.inject({ method: 'POST', url: '/api/webhooks/resend', headers, payload: body });
    expect(dup.json()).toEqual({ result: 'duplicate' });
    const forged = await app.inject({ method: 'POST', url: '/api/webhooks/resend', headers: { ...headers, 'svix-signature': 'v1,faux' }, payload: body });
    expect(forged.statusCode).toBe(401);
    expect(await prisma.reminder.findUniqueOrThrow({ where: { id: sent.id } })).toMatchObject({ status: 'DELIVERED' });
  });

  it('calcule le tableau de bord', async () => {
    const a2 = await prisma.invoice.findFirstOrThrow({ where: { number: 'A2', user: { email } } });
    await api('POST', `/api/invoices/${a2.id}/mark-paid`);
    const { body } = await api('GET', '/api/dashboard');
    // En attente : A1 + B1 (arrêtée mais impayée) + C1 ; en retard : A1 seule (B1 est arrêtée).
    expect(body.outstanding).toEqual({ amountCents: 80_000, count: 3 });
    expect(body.overdue).toEqual({ amountCents: 10_000, count: 1 });
    // Récupéré : A2, payée après une relance envoyée. D1 (payée sans relance) ne compte pas.
    expect(body.recoveredThisMonth).toEqual({ amountCents: 20_000, count: 1 });
  });

  it('expose le journal des envois', async () => {
    const { body } = await api('GET', '/api/logs?status=DELIVERED');
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ invoice: { number: 'A2' }, toEmail: 'a@client.example', stepRank: 2 });
    expect(body.items[0].events[0].type).toBe('email.delivered');
  });
});
