import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui';
import { siteOrigin } from '@/lib/site';

// APP_URL est lue à l'exécution (adresse canonique), pas au build.
export const dynamic = 'force-dynamic';

const TITLE = 'Relance automatique de factures impayées pour TPE et indépendants | Relances';
const DESCRIPTION =
  'Importez vos factures en CSV : Relances repère les retards et envoie vos emails de relance à J+1, J+7 et J+15. Vous validez le premier message envoyé à chaque client.';

export function generateMetadata(): Metadata {
  const origin = siteOrigin();
  return {
    title: TITLE,
    description: DESCRIPTION,
    // Seule page du site ouverte à l'indexation : le layout met toutes les autres en noindex.
    robots: { index: true, follow: true },
    ...(origin && { alternates: { canonical: `${origin}/` } }),
    openGraph: {
      type: 'website',
      locale: 'fr_FR',
      siteName: 'Relances',
      title: TITLE,
      description: DESCRIPTION,
      ...(origin && { url: `${origin}/` }),
    },
  };
}

const STEPS = [
  {
    title: 'Importez vos factures',
    text: 'Déposez un fichier CSV avec le client, le montant et la date d’échéance. Vous voyez un aperçu et les erreurs ligne par ligne avant de confirmer.',
  },
  {
    title: 'Validez le premier message',
    text: 'La toute première relance d’un client attend votre accord. Vous lisez l’email complet, vous le modifiez si besoin, puis vous l’envoyez ou non.',
  },
  {
    title: 'Les suivantes partent seules',
    text: 'Une fois ce client validé, ses relances partent automatiquement à la date prévue, jusqu’au paiement ou à la fin de la séquence.',
  },
];

// Paliers de la séquence par défaut (packages/core/src/defaults.ts).
const SEQUENCE = [
  { delay: 'J+1', title: 'Un rappel courtois', text: 'Il s’agit souvent d’un simple oubli : le message rappelle le montant et l’échéance.' },
  { delay: 'J+7', title: 'Une relance plus ferme', text: 'Les pénalités de retard et l’indemnité forfaitaire de 40 € sont ajoutées au message.' },
  { delay: 'J+15', title: 'La dernière relance amiable', text: 'Elle annonce une procédure de recouvrement si la facture reste impayée.' },
];

const FEATURES = [
  { title: 'Tableau de bord', text: 'Le montant en attente, les factures en retard et ce qui a été payé ce mois-ci après une relance.' },
  { title: 'Messages modifiables', text: 'Changez les délais, les objets et les textes, ajoutez une relance ou désactivez-en une.' },
  { title: 'Envois aux heures ouvrables', text: 'Du lundi au samedi, entre 8 h et 20 h, heure de Paris. Rien ne part la nuit ni le dimanche.' },
  { title: 'Réponses chez vous', text: 'L’email porte votre nom et vos coordonnées. Quand votre client répond, la réponse arrive dans votre boîte.' },
  { title: 'Journal d’envoi', text: 'Pour chaque relance : la date, le destinataire, le contenu exact et le suivi de la délivrance.' },
  { title: 'Arrêt à tout moment', text: 'Vous arrêtez les relances d’une facture quand vous le voulez. Votre client peut aussi signaler qu’elle est réglée ou contestée.' },
];

const QUESTIONS = [
  {
    question: 'Faut-il connecter un logiciel de facturation ?',
    answer: 'Non. Relances fonctionne avec un fichier CSV, que vous pouvez exporter de votre logiciel ou préparer dans un tableur. Il n’y a pas encore de connexion directe à un logiciel de comptabilité.',
  },
  {
    question: 'Que se passe-t-il quand une facture est payée ?',
    answer: 'Vous la marquez comme payée, ou vous réimportez votre fichier à jour. Elle ne reçoit alors plus aucune relance.',
  },
  {
    question: 'Et si mes factures sont déjà très en retard ?',
    answer: 'Une facture importée avec plusieurs semaines de retard ne déclenche d’abord qu’un seul email, celui qui correspond à son retard. Votre client ne reçoit pas toute la série d’un coup.',
  },
  {
    question: 'Est-ce adapté aux clients particuliers ?',
    answer: 'Non, pas aujourd’hui. Les mentions de pénalités et l’indemnité de 40 € ne concernent que les factures entre professionnels.',
  },
];

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';

function RegisterLink() {
  return (
    <Link href="/register" className={`inline-flex justify-center rounded-md bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700 ${focusRing}`}>
      Créer un compte
    </Link>
  );
}

function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mx-auto max-w-6xl px-5 py-14 md:py-20">
      <h2 id={id} className="max-w-2xl text-2xl font-semibold tracking-tight text-balance md:text-3xl">
        {title}
      </h2>
      {intro && <p className="mt-3 max-w-2xl text-slate-600">{intro}</p>}
      <div className="mt-8 md:mt-10">{children}</div>
    </section>
  );
}

function ExampleEmail() {
  return (
    <figure>
      <div className="rounded-lg bg-white text-sm shadow-lg shadow-slate-900/5 ring-1 ring-slate-200">
        <div className="space-y-1 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-slate-500">À : Atelier Dupont</p>
            <Badge tone="amber">À valider</Badge>
          </div>
          <p className="font-medium">Rappel : facture F-2026-001 arrivée à échéance</p>
        </div>
        <div className="space-y-3 px-5 py-5 leading-relaxed text-slate-700">
          <p>Bonjour Atelier Dupont,</p>
          <p>
            Sauf erreur de notre part, la facture F-2026-001 d’un montant de 1&nbsp;200,00&nbsp;€, arrivée à échéance le 01/12/2026, n’a pas encore été réglée.
          </p>
          <p>
            Il s’agit sans doute d’un simple oubli&nbsp;: pourriez-vous procéder au règlement dans les meilleurs délais&nbsp;? Si le paiement a déjà été effectué, merci de ne
            pas tenir compte de ce message.
          </p>
          <p>
            Bien cordialement,
            <br />
            Votre entreprise
          </p>
        </div>
      </div>
      <figcaption className="mt-3 text-sm text-slate-500">Exemple fictif : début de la première relance proposée par défaut.</figcaption>
    </figure>
  );
}

export default function LandingPage() {
  return (
    <>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
          <p className="text-lg font-semibold tracking-tight text-indigo-700">Relances</p>
          <nav aria-label="Compte" className="flex items-center gap-1 text-sm font-medium">
            <Link href="/login" className={`rounded-md px-3 py-2 text-slate-700 hover:bg-slate-100 ${focusRing}`}>
              Se connecter
            </Link>
            <Link href="/register" className={`hidden rounded-md px-3 py-2 text-indigo-700 hover:bg-indigo-50 sm:block ${focusRing}`}>
              Créer un compte
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <div className="border-b border-slate-200 bg-white">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-14 md:py-20 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl md:text-5xl">Vos factures impayées, relancées automatiquement</h1>
              <p className="mt-5 max-w-xl text-lg text-slate-600">
                Relances repère les factures en retard et envoie les emails de relance à votre place. Pour les indépendants et les TPE qui facturent des professionnels.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <RegisterLink />
                <Link
                  href="/login"
                  className={`inline-flex justify-center rounded-md px-5 py-3 font-medium text-slate-700 ring-1 ring-slate-300 ring-inset hover:bg-slate-50 ${focusRing}`}
                >
                  J’ai déjà un compte
                </Link>
              </div>
            </div>
            <ExampleEmail />
          </div>
        </div>

        <Section id="fonctionnement" title="Comment ça marche">
          <ol className="grid gap-8 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title}>
                <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white">
                  {i + 1}
                </span>
                <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                <p className="mt-2 text-slate-600">{step.text}</p>
              </li>
            ))}
          </ol>
        </Section>

        <div className="border-y border-slate-200 bg-white">
          <Section
            id="sequence"
            title="Trois relances prêtes à l’emploi"
            intro="Les délais sont comptés en jours après l’échéance. Les textes sont déjà rédigés, et vous pouvez tout modifier."
          >
            <ol className="divide-y divide-slate-200 border-y border-slate-200">
              {SEQUENCE.map((s) => (
                <li key={s.delay} className="grid gap-x-8 gap-y-1 py-5 md:grid-cols-[5rem_18rem_1fr] md:items-baseline">
                  <span className="text-xl font-semibold text-indigo-700 tabular-nums">{s.delay}</span>
                  <h3 className="font-semibold">{s.title}</h3>
                  <p className="text-slate-600">{s.text}</p>
                </li>
              ))}
            </ol>
          </Section>
        </div>

        <Section id="fonctions" title="Vous gardez la main">
          <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title}>
                <dt className="font-semibold">{f.title}</dt>
                <dd className="mt-1.5 text-slate-600">{f.text}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <div className="border-y border-slate-200 bg-white">
          <Section id="questions" title="Questions fréquentes">
            <dl className="grid gap-x-10 gap-y-8 md:grid-cols-2">
              {QUESTIONS.map((q) => (
                <div key={q.question}>
                  <dt className="font-semibold">{q.question}</dt>
                  <dd className="mt-1.5 text-slate-600">{q.answer}</dd>
                </div>
              ))}
            </dl>
          </Section>
        </div>

        <section aria-labelledby="commencer" className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-14 md:flex-row md:items-center md:justify-between md:py-20">
          <div>
            <h2 id="commencer" className="text-2xl font-semibold tracking-tight md:text-3xl">
              Importez vos premières factures
            </h2>
            <p className="mt-2 text-slate-600">Un email et un mot de passe suffisent pour créer votre compte.</p>
          </div>
          <RegisterLink />
        </section>
      </main>

      <footer className="border-t border-slate-200">
        <p className="mx-auto max-w-6xl px-5 py-8 text-sm text-slate-500">Relances, la relance de factures impayées par email.</p>
      </footer>
    </>
  );
}
