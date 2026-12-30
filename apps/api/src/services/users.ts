import { DEFAULT_LEGAL_NOTICE, DEFAULT_STEPS, trialEndFrom } from '@relances/core';
import type { PrismaClient } from '@relances/db';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Crée le compte avec la séquence J+1 / J+7 / J+15 et le texte légal par défaut. */
export async function createUserWithDefaults(
  prisma: PrismaClient,
  input: { email: string; passwordHash: string | null },
) {
  return prisma.user.create({
    data: {
      email: input.email,
      passwordHash: input.passwordHash,
      trialEndsAt: trialEndFrom(new Date()),
      settings: {
        create: { senderName: '', senderEmail: input.email, senderAddress: '', legalNoticeText: DEFAULT_LEGAL_NOTICE },
      },
      steps: {
        create: DEFAULT_STEPS.map((s) => ({ rank: s.rank, offsetDays: s.offsetDays, subject: s.subject, body: s.body })),
      },
    },
  });
}
