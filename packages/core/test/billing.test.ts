import { describe, expect, it } from 'vitest';
import { billingAccess, trialEndFrom } from '../src/billing';

const signup = new Date('2026-12-01T10:00:00Z');
const trialEndsAt = trialEndFrom(signup);
const during = new Date('2026-12-15T09:59:59Z');
const after = new Date('2026-12-15T10:00:00Z');
const access = (subscriptionStatus: string | null, now: Date, billingEnabled = true) =>
  billingAccess({ billingEnabled, subscriptionStatus, trialEndsAt, now });

describe('billingAccess', () => {
  it("ouvre l'accès pendant exactement 14 jours, puis le ferme", () => {
    expect(access(null, during)).toBe('TRIAL');
    expect(access(null, after)).toBe('INACTIVE');
  });

  it.each(['active', 'trialing', 'past_due'])('un abonnement %s donne accès après l’essai', (status) => {
    expect(access(status, after)).toBe('SUBSCRIBED');
  });

  it.each(['canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused'])("un abonnement %s ne donne pas accès après l'essai", (status) => {
    expect(access(status, after)).toBe('INACTIVE');
  });

  it("résilier pendant l'essai ne retire pas les jours restants", () => {
    expect(access('canceled', during)).toBe('TRIAL');
  });

  it("ne bloque rien quand le paiement n'est pas configuré", () => {
    expect(access(null, after, false)).toBe('DISABLED');
  });
});
