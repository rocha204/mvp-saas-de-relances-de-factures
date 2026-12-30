# Relances — MVP de relances de factures automatisées

SaaS pour TPE et indépendants français : import des factures en CSV, statut de retard calculé chaque jour, séquences de relance J+1 / J+7 / J+15 modifiables, validation manuelle de la première relance de chaque client, puis envoi automatique avec journal et suivi de délivrance.

| Élément | Choix |
| --- | --- |
| Backend | Node.js 22, TypeScript, **Fastify 5**, validation **zod 4** |
| Base de données | PostgreSQL 16, **Prisma 7** (client TypeScript + adaptateur `pg`) |
| File de tâches | **BullMQ 6** + Redis 7 (planification quotidienne et envois avec réessais) |
| Emails | **Resend** (API HTTP + webhooks signés), transport « console » en développement |
| Paiement | **Stripe** (Checkout, portail client, webhooks signés), désactivé sans clé |
| Frontend | **Next.js 16** (App Router), React 19, **Tailwind CSS 4**, SWR |
| Tests | **Vitest 5** : 88 tests de logique métier, 31 tests côté API dont un parcours complet sur PostgreSQL |

## Documentation (dans l'ordre des livrables)

1. [Schéma de base de données et relations](docs/01-base-de-donnees.md)
2. [Arborescence du projet](docs/02-arborescence.md)
3. [Règles métier : statut, palier de relance, créneaux d'envoi](docs/03-regles-metier.md)
4. [API REST : routes, paramètres, réponses](docs/04-api.md)
5. [Job quotidien, erreurs et réessais](docs/05-job-quotidien.md)
6. [Interface](docs/06-interface.md)
7. Lancement local : ci-dessous, et [`.env.example`](.env.example)
8. [Limites connues et prochaines étapes](docs/09-limites-et-suite.md)

Compléments : [abonnement Stripe](docs/10-abonnement-stripe.md), [délivrabilité (SPF, DKIM, DMARC)](docs/07-delivrabilite-email.md) et [déploiement Render / Railway / VPS](docs/08-deploiement.md).

## Lancement local avec Docker Compose (le plus simple)

Prérequis : Docker et Docker Compose.

```bash
cp .env.example .env
# Éditez .env : choisissez POSTGRES_PASSWORD (et reportez-le dans DATABASE_URL).
docker compose up --build
```

Ouvrez http://localhost:3000, créez un compte, renseignez vos coordonnées dans **Paramètres**, puis importez `examples/factures-exemple.csv` (ou votre propre fichier).

Services démarrés : `postgres`, `redis`, `migrate` (applique les migrations puis s'arrête), `api` (port 4000, interne), `worker` (BullMQ) et `web` (port 3000). Par défaut `EMAIL_TRANSPORT=console` : aucun email ne part, leur contenu s'affiche dans `docker compose logs -f api worker` (le magic link de connexion aussi).

## Lancement local sans Docker (développement)

Prérequis : Node.js ≥ 22, pnpm 10 (`corepack enable`), PostgreSQL 16 et Redis 7 locaux (ou seulement `docker compose up -d postgres redis`).

```bash
cp .env.example .env            # puis adaptez DATABASE_URL / REDIS_URL
pnpm install                    # génère aussi le client Prisma
pnpm db:deploy                  # applique les migrations (pnpm db:migrate pour en créer)
pnpm dev                        # API sur :4000 + front sur :3000 (rechargement à chaud)
pnpm dev:worker                 # dans un 2e terminal : planification et envois
```

Scripts utiles :

| Commande | Effet |
| --- | --- |
| `pnpm test` | Tests unitaires (core + API). Le test d'intégration est ignoré sans `TEST_DATABASE_URL`. |
| `TEST_DATABASE_URL=postgresql://… pnpm --filter @relances/api test` | Ajoute le parcours complet sur une base **dédiée** (migrée avec `DATABASE_URL=… pnpm db:deploy`). |
| `pnpm typecheck` | Vérification TypeScript de tous les paquets. |
| `pnpm plan:now` | Lance immédiatement la planification de tous les comptes (au lieu d'attendre 8 h 05). |
| `SEED_DEMO_EMAIL=… SEED_DEMO_PASSWORD=… pnpm seed` | Crée un compte de démonstration avec 5 factures. |

Pour envoyer de vrais emails : `EMAIL_TRANSPORT=resend`, `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS` sur un domaine vérifié, et le webhook décrit dans [docs/07](docs/07-delivrabilite-email.md).

## Hypothèses retenues

Validées avant le développement :

- **Première relance d'un client** = la toute première relance jamais envoyée à ce client (identifié par son email, en minuscules). Tant qu'elle n'est pas validée, aucune autre relance ne part vers ce client. Une fois validée, tout part automatiquement, y compris pour ses factures suivantes.
- **Rattrapage** : une facture importée avec 20 jours de retard ne reçoit qu'une relance, celle du palier le plus élevé atteint (J+15). Les paliers précédents sont marqués « sautés ».
- **Paliers** comptés en jours calendaires après l'échéance (heure de Paris). Une relance due la nuit ou le dimanche part au prochain créneau (lundi–samedi, 8 h–20 h).
- **« Récupéré ce mois-ci »** = factures passées à « payée » ce mois-ci et qui avaient reçu au moins une relance. Une facture déjà payée à l'import ne compte pas.

Ajoutées pendant le développement (à valider) :

- **Format CSV** : ligne d'en-tête obligatoire, noms de colonnes comparés sans accents ni casse (alias acceptés : `N° facture`, `Montant TTC`, `Date d'échéance`…). Séparateur `;`, `,` ou tabulation détecté automatiquement. Encodage UTF-8, ou Windows-1252 en repli. Dates `JJ/MM/AAAA` ou `AAAA-MM-JJ`. Montants « 1 234,56 », « 1.234,56 » ou « 1234.56 » ; « 1.234 » est refusé car ambigu. Une cellule « payé » vide vaut « non ». 5 000 lignes et 2 Mo au maximum.
- **Ré-import** : la clé est le numéro de facture (par compte). Le CSV fait foi pour le client, le montant et les dates, mais un « non » ne repasse jamais en impayée une facture déjà payée.
- **Délai minimal de 3 jours** entre deux relances d'une même facture. Sans lui, une première relance validée en retard serait suivie de la seconde dès le lendemain.
- **Mentions légales** : à partir du palier 2 (rang dans la séquence), même si c'est le premier email envoyé pour la facture (cas du rattrapage). Si le texte configuré ne mentionne pas « 40 € », une phrase sur l'indemnité forfaitaire est ajoutée d'office.
- **Expéditeur** : les emails partent d'une adresse du domaine du SaaS (`EMAIL_FROM_ADDRESS`), avec le nom de l'émetteur en nom affiché et son email en `Reply-To`. Chaque utilisateur n'a donc pas à vérifier son propre domaine.
- **Resend** : idempotence par en-tête `Idempotency-Key` (fenêtre supposée de 24 h), webhooks signés au format Svix, événement `email.bounced` considéré comme un rejet définitif, quota par défaut supposé de 2 requêtes/s.
- **Rejet ou plainte** (bounce, spam) : toutes les factures de ce client passent en « relances arrêtées », pour protéger la réputation d'envoi.
- **Reverse proxy** : en production, un reverse proxy HTTPS (Caddy, Render, Railway) ajoute l'IP du client à la fin de `X-Forwarded-For`. L'API retient cette dernière entrée pour limiter les tentatives de connexion par client (`TRUSTED_PROXY_HOPS=1`).
- **Clients professionnels** : les pénalités et l'indemnité de 40 € ne s'appliquent qu'entre professionnels. Le MVP suppose que tous les clients le sont (voir les limites).
