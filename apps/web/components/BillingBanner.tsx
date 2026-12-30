import Link from 'next/link';
import { daysLeft } from '@/lib/format';
import type { Billing } from '@/lib/types';
import { Alert } from './ui';

/** Rappel affiché sur tous les écrans quand l'accès est limité ou va l'être. */
export function BillingBanner({ billing }: { billing: Billing }) {
  const link = (label: string) => (
    <Link href="/billing" className="font-medium underline">
      {label}
    </Link>
  );
  if (billing.access === 'INACTIVE') {
    return (
      <Alert>
        {billing.subscription ? 'Votre abonnement est inactif' : 'Votre essai gratuit est terminé'} : aucune relance ne part. {link('Voir mon abonnement')}
      </Alert>
    );
  }
  if (billing.subscription?.status === 'past_due') return <Alert tone="amber">Votre dernier paiement a échoué. {link('Mettre à jour ma carte')}</Alert>;
  if (billing.access === 'TRIAL') {
    return (
      <Alert tone="indigo">
        Essai gratuit : {daysLeft(billing.trialEndsAt)}. {link('S’abonner')}
      </Alert>
    );
  }
  return null;
}
