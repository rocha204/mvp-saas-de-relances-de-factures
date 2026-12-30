/**
 * Offre commerciale. Changer le prix ici suffit : un nouveau tarif Stripe est créé au prochain
 * abonnement, et les abonnés existants gardent leur ancien prix.
 */
export const MONTHLY_PRICE_CENTS = 1900;
export const TRIAL_DAYS = 14;

const DAY_MS = 24 * 3600_000;

export function trialEndFrom(signup: Date): Date {
  return new Date(signup.getTime() + TRIAL_DAYS * DAY_MS);
}

/**
 * DISABLED : paiement non configuré, tout est ouvert. SUBSCRIBED : abonnement Stripe en règle.
 * TRIAL : essai gratuit en cours. INACTIVE : essai terminé sans abonnement, aucun envoi.
 */
export type BillingAccess = 'DISABLED' | 'SUBSCRIBED' | 'TRIAL' | 'INACTIVE';

// past_due : un prélèvement a échoué mais Stripe le retente. On ne coupe qu'à l'échec définitif
// (statut unpaid ou canceled, selon les réglages Stripe).
const SUBSCRIBED_STATUSES = ['active', 'trialing', 'past_due'];

export function billingAccess(input: {
  billingEnabled: boolean;
  subscriptionStatus: string | null;
  trialEndsAt: Date;
  now: Date;
}): BillingAccess {
  if (!input.billingEnabled) return 'DISABLED';
  if (input.subscriptionStatus && SUBSCRIBED_STATUSES.includes(input.subscriptionStatus)) return 'SUBSCRIBED';
  return input.trialEndsAt > input.now ? 'TRIAL' : 'INACTIVE';
}
