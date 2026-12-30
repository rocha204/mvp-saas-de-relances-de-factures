import Stripe from 'stripe';
import type { Config } from '../config';

/** Null si STRIPE_SECRET_KEY est absente : le paiement est désactivé et rien n'est bloqué. */
export function createStripe(config: Pick<Config, 'STRIPE_SECRET_KEY'>): Stripe | null {
  if (!config.STRIPE_SECRET_KEY) return null;
  // Délais courts : l'utilisateur attend la redirection, et la synchronisation tient un verrou en base.
  return new Stripe(config.STRIPE_SECRET_KEY, { timeout: 10_000, maxNetworkRetries: 1 });
}
