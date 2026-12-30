# 2. Arborescence du projet

Monorepo pnpm : la logique métier est isolée dans un paquet pur, testable sans base ni réseau.

```
relances-mvp/
├── package.json, pnpm-workspace.yaml, tsconfig.base.json
├── Dockerfile                  # images « api » (API + worker) et « web » (Next.js standalone)
├── docker-compose.yml          # postgres, redis, migrate, api, worker, web
├── .env.example
├── examples/factures-exemple.csv
├── docs/                       # documentation des livrables
│
├── packages/
│   ├── core/                   # @relances/core : logique métier pure (aucune E/S)
│   │   ├── src/
│   │   │   ├── dates.ts            # dates calendaires, fuseau Europe/Paris, changements d'heure
│   │   │   ├── status.ts           # statut calculé : à jour / en retard de X jours / payée / arrêtée
│   │   │   ├── reminder-plan.ts    # choix du palier à envoyer, rattrapage, validation, délai minimal
│   │   │   ├── sending-window.ts   # créneau 8 h–20 h, hors dimanche
│   │   │   ├── template.ts         # rendu des emails, mentions légales, échappement HTML
│   │   │   ├── money.ts            # montants « à la française » → centimes
│   │   │   ├── csv.ts              # lecture et validation du CSV (export @relances/core/csv)
│   │   │   └── defaults.ts         # séquence et modèles par défaut
│   │   └── test/                   # 88 tests Vitest
│   │
│   └── db/                     # @relances/db : schéma Prisma, migrations, client
│       ├── prisma/schema.prisma
│       ├── prisma/migrations/
│       ├── prisma.config.ts
│       └── src/index.ts            # getPrisma() (adaptateur pg) ; client généré dans src/generated/
│
└── apps/
    ├── api/                    # @relances/api : API Fastify + worker BullMQ (même code, 2 processus)
    │   ├── src/
    │   │   ├── server.ts           # point d'entrée HTTP
    │   │   ├── worker.ts           # point d'entrée du worker (planification quotidienne + envois)
    │   │   ├── app.ts              # construction de l'app Fastify (injectable pour les tests)
    │   │   ├── config.ts           # variables d'environnement validées par zod
    │   │   ├── plugins/auth.ts     # session par cookie
    │   │   ├── routes/             # auth, dashboard, invoices, imports, reminders, steps, settings, logs, public, webhooks
    │   │   ├── services/           # planner, sender, import, invoices, webhooks, sessions, users, reminder-content
    │   │   ├── lib/                # mailer (Resend / console), queues (BullMQ), crypto, password, errors, logger
    │   │   └── scripts/            # seed.ts, plan-now.ts
    │   └── test/                   # signature webhook, client Resend, parcours d'intégration
    │
    └── web/                    # @relances/web : Next.js 16 (App Router) + Tailwind 4
        ├── proxy.ts                # redirection vers /login sans cookie de session
        ├── app/page.tsx            # page de présentation publique, seule page indexable
        ├── app/robots.ts, sitemap.ts   # fichiers pour les moteurs de recherche
        ├── app/api/[...path]/route.ts   # relais vers l'API (même origine pour le cookie)
        ├── app/(app)/              # écrans connectés : dashboard, invoices, import, approvals, sequences, journal, settings
        ├── app/login, register, auth/magic   # authentification
        ├── app/stop/[token]        # page publique « arrêter les relances »
        ├── components/             # AppShell, ui, badges
        └── lib/                    # client API, types, formatage
```

Écart avec le plan initial : le worker n'est pas une application séparée (`apps/worker`), c'est un second point d'entrée de `apps/api`. Il partage ainsi le code d'envoi et de planification, et la même image Docker sert pour les deux processus.
