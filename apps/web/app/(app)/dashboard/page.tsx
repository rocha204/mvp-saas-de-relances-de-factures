'use client';

import Link from 'next/link';
import { useState } from 'react';
import useSWR from 'swr';
import { Alert, Button, Card, Loading, PageHeader } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';
import { formatEuros } from '@/lib/format';
import type { Dashboard, PlanSummary } from '@/lib/types';

function Kpi({ label, value, detail, href, tone = 'slate' }: { label: string; value: string; detail: string; href?: string; tone?: 'slate' | 'rose' | 'green' | 'amber' }) {
  const color = { slate: 'text-slate-900', rose: 'text-rose-700', green: 'text-emerald-700', amber: 'text-amber-700' }[tone];
  const content = (
    <Card className="h-full p-5 transition-shadow hover:shadow-md">
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className={`mt-2 text-3xl font-semibold tracking-tight tabular-nums ${color}`}>{value}</p>
      <p className="mt-1 text-sm text-slate-500">{detail}</p>
    </Card>
  );
  return href ? <Link href={href}>{content}</Link> : content;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export default function DashboardPage() {
  const { data, error, mutate } = useSWR<Dashboard>('/dashboard', fetcher);
  const [planning, setPlanning] = useState(false);
  const [planMessage, setPlanMessage] = useState<{ tone: 'green' | 'rose' | 'amber'; text: string } | null>(null);

  async function planNow() {
    setPlanning(true);
    setPlanMessage(null);
    try {
      const { summary } = await api<{ summary: PlanSummary }>('/reminders/plan', { method: 'POST' });
      if (summary.ignoredReason === 'SUBSCRIPTION_INACTIVE') {
        setPlanMessage({ tone: 'amber', text: 'Aucune relance calculée : votre essai ou votre abonnement est terminé.' });
      } else if (summary.ignoredReason) {
        setPlanMessage({ tone: 'amber', text: "Complétez d'abord vos coordonnées dans les paramètres : elles figurent obligatoirement dans chaque relance." });
      } else {
        setPlanMessage({
          tone: 'green',
          text: `${plural(summary.scheduled, 'relance programmée', 'relances programmées')}, ${plural(summary.awaitingApproval, 'relance à valider', 'relances à valider')}.`,
        });
      }
      await mutate();
    } catch (err) {
      setPlanMessage({ tone: 'rose', text: errorMessage(err) });
    } finally {
      setPlanning(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Tableau de bord"
        description="Les relances sont calculées chaque jour à 8 h 05 et envoyées du lundi au samedi, entre 8 h et 20 h."
        actions={
          <Button variant="secondary" onClick={planNow} loading={planning}>
            Calculer les relances maintenant
          </Button>
        }
      />
      {error && <Alert>{errorMessage(error)}</Alert>}
      {planMessage && (
        <div className="mb-6">
          <Alert tone={planMessage.tone}>{planMessage.text}</Alert>
        </div>
      )}
      {!data ? (
        <Loading />
      ) : (
        <div className="space-y-6">
          {data.missingSenderFields.length > 0 && (
            <Alert tone="amber">
              Aucune relance ne partira tant que vos coordonnées sont incomplètes ({data.missingSenderFields.join(', ')}).{' '}
              <Link href="/settings" className="font-medium underline">
                Compléter mes paramètres
              </Link>
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi
              label="Montant en attente"
              value={formatEuros(data.outstanding.amountCents)}
              detail={plural(data.outstanding.count, 'facture impayée', 'factures impayées')}
              href="/invoices"
            />
            <Kpi
              label="Factures en retard"
              value={String(data.overdue.count)}
              detail={`${formatEuros(data.overdue.amountCents)} échus`}
              href="/invoices?filter=overdue"
              tone={data.overdue.count > 0 ? 'rose' : 'slate'}
            />
            <Kpi
              label="Récupéré ce mois-ci"
              value={formatEuros(data.recoveredThisMonth.amountCents)}
              detail={`${plural(data.recoveredThisMonth.count, 'facture payée', 'factures payées')} après relance`}
              tone="green"
            />
            <Kpi
              label="Relances à valider"
              value={String(data.pendingApprovalCount)}
              detail={`${plural(data.scheduledCount, 'relance programmée', 'relances programmées')}`}
              href="/approvals"
              tone={data.pendingApprovalCount > 0 ? 'amber' : 'slate'}
            />
          </div>
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-slate-900">Comment ça marche</h2>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-slate-600">
              <li>
                <Link href="/import" className="text-indigo-700 hover:underline">Importez vos factures</Link> au format CSV (vous pouvez réimporter : les factures existantes sont mises à jour).
              </li>
              <li>
                La première relance de chaque client attend votre <Link href="/approvals" className="text-indigo-700 hover:underline">validation</Link> ; les suivantes partent automatiquement.
              </li>
              <li>
                À partir de la 2e relance, les pénalités de retard et l&apos;indemnité forfaitaire de 40 € sont mentionnées (texte modifiable dans les{' '}
                <Link href="/settings" className="text-indigo-700 hover:underline">paramètres</Link>).
              </li>
              <li>Marquez une facture payée (ou réimportez-la avec « payé = oui ») : ses relances s&apos;arrêtent aussitôt.</li>
            </ol>
          </Card>
        </div>
      )}
    </>
  );
}
