// Crée un compte de démonstration avec quelques factures. Identifiants lus dans l'environnement,
// jamais écrits dans le code : SEED_DEMO_EMAIL et SEED_DEMO_PASSWORD.
import { addDays, isoToDbDate, todayIn } from '@relances/core';
import { disconnectPrisma, getPrisma } from '@relances/db';
import { randomToken } from '../lib/crypto';
import { hashPassword } from '../lib/password';
import { createUserWithDefaults, normalizeEmail } from '../services/users';

const email = process.env.SEED_DEMO_EMAIL;
const password = process.env.SEED_DEMO_PASSWORD;
if (!email || !password || password.length < 10) {
  console.error('Définissez SEED_DEMO_EMAIL et SEED_DEMO_PASSWORD (10 caractères minimum) pour créer le compte de démo.');
  process.exit(1);
}

const prisma = getPrisma();
const normalized = normalizeEmail(email);
if (await prisma.user.findUnique({ where: { email: normalized } })) {
  console.log(`Le compte ${normalized} existe déjà, rien à faire.`);
  await disconnectPrisma();
  process.exit(0);
}

const user = await createUserWithDefaults(prisma, { email: normalized, passwordHash: await hashPassword(password) });
await prisma.settings.update({
  where: { userId: user.id },
  data: {
    senderName: 'Studio Démo',
    senderAddress: '10 rue de la Paix, 75002 Paris',
    senderPhone: '01 23 45 67 89',
    paymentInstructions: 'Virement : IBAN FR76 0000 0000 0000 0000 0000 000 (exemple).',
  },
});

const today = todayIn(new Date());
const clients = await Promise.all(
  [
    { name: 'Atelier Dupont', email: 'compta@atelier-dupont.example' },
    { name: 'Boulangerie Martin', email: 'contact@boulangerie-martin.example' },
    { name: 'Cabinet Leroy', email: 'factures@cabinet-leroy.example' },
  ].map((c) => prisma.client.create({ data: { ...c, userId: user.id } })),
);

const invoices = [
  { number: 'F-2026-101', client: 0, amountCents: 120_000, dueInDays: 10, paid: false },
  { number: 'F-2026-102', client: 0, amountCents: 45_000, dueInDays: -1, paid: false },
  { number: 'F-2026-103', client: 1, amountCents: 89_900, dueInDays: -8, paid: false },
  { number: 'F-2026-104', client: 2, amountCents: 230_000, dueInDays: -20, paid: false },
  { number: 'F-2026-105', client: 2, amountCents: 60_000, dueInDays: -30, paid: true },
];
for (const inv of invoices) {
  const dueDate = addDays(today, inv.dueInDays);
  await prisma.invoice.create({
    data: {
      userId: user.id,
      clientId: clients[inv.client]!.id,
      number: inv.number,
      amountCents: inv.amountCents,
      issueDate: isoToDbDate(addDays(dueDate, -30)),
      dueDate: isoToDbDate(dueDate),
      paidAt: inv.paid ? new Date() : null,
      stopToken: randomToken(24),
    },
  });
}

console.log(`Compte de démo créé : ${normalized} (${invoices.length} factures).`);
await disconnectPrisma();
