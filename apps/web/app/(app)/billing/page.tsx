'use client';

import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { Alert, Badge, Button, Card, Loading, PageHeader } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';
import { daysLeft, formatEuros, formatInstantDate } from '@/lib/format';
import type { Billing } from '@/lib/types';

/** Abonnements encore ouverts chez Stripe : on les gère dans le portail, on n'en crée pas un second. */
const OPEN_STATUSES = ['active', 'trialing', 'past_due', 'unpaid', 'paused'];

function statusOf(billing: Billing): { tone: 'green' | 'amber' | 'rose' | 'indigo'; label: string; detail: string } {
  const { subscription: sub, access } = billing;
  const price = formatEuros(billing.priceCents);
  if (sub && access === 'SUBSCRIBED') {
    if (sub.status === 'past_due') {
      return { tone: 'amber', label: 'Paiement en échec', detail: 'Le dernier prélèvement a échoué. Mettez à jour votre carte pour éviter l’arrêt des relances.' };
    }
    if (sub.cancelAt) {
      return { tone: 'amber', label: 'Résilié', detail: `Vos relances continuent jusqu’au ${formatInstantDate(sub.cancelAt)}. Vous ne serez plus prélevé ensuite.` };
    }
    if (sub.status === 'trialing') {
      return { tone: 'green', label: 'Abonné, essai en cours', detail: `Premier prélèvement de ${price} le ${formatInstantDate(sub.periodEnd)}.` };
    }
    return { tone: 'green', label: 'Actif', detail: `Prochain prélèvement le ${formatInstantDate(sub.periodEnd)}.` };
  }
  if (sub && ['unpaid', 'paused'].includes(sub.status)) {
    return { tone: 'rose', label: 'Suspendu', detail: 'Aucune relance ne part. Réglez la facture en attente depuis la gestion de l’abonnement.' };
  }
  if (access === 'TRIAL') {
    return { tone: 'indigo', label: 'Essai gratuit', detail: `Jusqu’au ${formatInstantDate(billing.trialEndsAt)}. Abonnez-vous dès maintenant sans perdre vos jours gratuits.` };
  }
  return { tone: 'rose', label: 'Inactif', detail: 'Aucune relance ne part. Vos factures et votre historique sont conservés.' };
}

export default function BillingPage() {
  const { data, error, mutate } = useSWR<Billing>('/billing', fetcher);
  const [redirecting, setRedirecting] = useState(false);
  const [message, setMessage] = useState<{ tone: 'green' | 'amber' | 'rose'; text: string } | null>(null);

  // Au retour de Stripe, on relit l'abonnement sans attendre le webhook.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paid = params.get('checkout') === 'success';
    if (!paid && !params.has('portal')) return;
    window.history.replaceState(null, '', '/billing');
    api<Billing>('/billing/refresh', { method: 'POST' })
      .then(async (billing) => {
        await mutate(billing, { revalidate: false });
        if (!paid) return;
        setMessage(
          billing.access === 'SUBSCRIBED'
            ? { tone: 'green', text: 'Merci, votre abonnement est enregistré.' }
            : { tone: 'amber', text: 'Votre paiement est en cours de confirmation. Rechargez cette page dans quelques minutes.' },
        );
      })
      .catch((err) => setMessage({ tone: 'rose', text: errorMessage(err) }));
  }, [mutate]);

  // Le bouton « retour » du navigateur peut réafficher la page figée avec son bouton en chargement.
  useEffect(() => {
    const reset = () => setRedirecting(false);
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  async function redirectTo(path: '/billing/checkout' | '/billing/portal') {
    setRedirecting(true);
    setMessage(null);
    try {
      const { url } = await api<{ url: string }>(path, { method: 'POST' });
      window.location.assign(url);
    } catch (err) {
      setMessage({ tone: 'rose', text: errorMessage(err) });
      setRedirecting(false);
      await mutate();
    }
  }

  const status = data && data.access !== 'DISABLED' ? statusOf(data) : null;
  const open = data?.subscription && OPEN_STATUSES.includes(data.subscription.status);

  return (
    <>
      <PageHeader title="Abonnement" description="Une seule formule, sans engagement." />
      <div className="max-w-2xl space-y-6">
        {error && <Alert>{errorMessage(error)}</Alert>}
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        {!data && !error && <Loading />}
        {data?.access === 'DISABLED' && <Alert tone="indigo">Le paiement n’est pas configuré : l’application est ouverte sans abonnement.</Alert>}
        {data && status && (
          <>
            {data.testMode && <Alert tone="indigo">Mode test : aucun paiement réel. Utilisez la carte 4242 4242 4242 4242, une date future et un code quelconque.</Alert>}
            <Card className="p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <p>
                  <span className="text-3xl font-semibold tracking-tight text-slate-900 tabular-nums">{formatEuros(data.priceCents)}</span>
                  <span className="text-sm text-slate-500"> TTC par mois</span>
                </p>
                <Badge tone={status.tone}>{status.label}</Badge>
              </div>
              <p className="mt-3 text-sm text-slate-700">{status.detail}</p>
              {data.access === 'TRIAL' && !open && <p className="mt-1 text-sm text-slate-500">{daysLeft(data.trialEndsAt)}</p>}
              <div className="mt-6 flex flex-wrap gap-2">
                {open ? (
                  <Button onClick={() => redirectTo('/billing/portal')} loading={redirecting}>
                    Gérer mon abonnement
                  </Button>
                ) : (
                  <>
                    <Button onClick={() => redirectTo('/billing/checkout')} loading={redirecting}>
                      S’abonner
                    </Button>
                    {data.subscription && (
                      <Button variant="secondary" onClick={() => redirectTo('/billing/portal')} disabled={redirecting}>
                        Voir mes factures
                      </Button>
                    )}
                  </>
                )}
              </div>
              <p className="mt-4 text-xs text-slate-500">
                Paiement sécurisé par Stripe. {open ? 'Carte, factures et résiliation se gèrent au même endroit.' : 'Vous pouvez résilier en ligne à tout moment.'}
              </p>
            </Card>
          </>
        )}
      </div>
    </>
  );
}
