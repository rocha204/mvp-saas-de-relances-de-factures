# 1. Schéma de base de données

Fichier source : [`packages/db/prisma/schema.prisma`](../packages/db/prisma/schema.prisma). Migration initiale : `packages/db/prisma/migrations/*_init/migration.sql`.

## Vue d'ensemble

```
User ─┬─ 1:1 ─ Settings          (coordonnées de l'émetteur, texte des pénalités)
      ├─ 1:n ─ Session           (sessions de connexion, jeton haché)
      ├─ 1:n ─ MagicLinkToken    (liens de connexion à usage unique, jeton haché)
      ├─ 1:n ─ ReminderStep      (paliers J+1, J+7, J+15… et leur modèle d'email)
      ├─ 1:n ─ CsvImport         (historique des imports)
      ├─ 1:n ─ Client ── 1:n ─ Invoice ── 1:n ─ Reminder ── 1:n ─ EmailEvent
      └─ 1:n ─ Invoice                         │
                                               └─ n:1 ─ ReminderStep
```

## Tables et relations

| Modèle | Rôle | Clés et contraintes notables |
| --- | --- | --- |
| `User` | Compte (un seul utilisateur par compte dans ce MVP). | `email` unique, en minuscules. `passwordHash` (argon2id) nullable pour un usage « magic link » seul. `trialEndsAt` : fin de l'essai. `stripeCustomerId` (unique) et `subscription*` : copie de l'état Stripe. |
| `Session` | Session de connexion. Le cookie `sid` contient un jeton aléatoire ; seule son empreinte SHA-256 est stockée. | `tokenHash` unique, `expiresAt`. Suppression en cascade avec l'utilisateur. |
| `MagicLinkToken` | Lien de connexion envoyé par email. | `tokenHash` unique, `expiresAt` (15 min), `usedAt` (usage unique). |
| `Settings` | Coordonnées de l'émetteur reprises dans chaque email, instructions de paiement, texte des pénalités. | Clé primaire = `userId` (relation 1:1). |
| `Client` | Destinataire des relances. | Unique `(userId, email)` : un client est identifié par son email. `firstReminderApprovedAt` mémorise la validation manuelle de sa première relance. |
| `Invoice` | Facture importée. | Unique `(userId, number)`, clé de ré-import. `amountCents` en centimes (entier, pas de flottant). `issueDate` et `dueDate` en `DATE` (sans heure). `paidAt`, `stoppedAt` + `stopReason` (`MANUAL`, `RECIPIENT`, `BOUNCED`, `COMPLAINED`). `stopToken` unique et aléatoire pour le lien public d'arrêt. |
| `ReminderStep` | Palier de la séquence : délai (`offsetDays`), objet, corps, actif ou non. Le modèle d'email est porté par le palier (relation 1:1 fusionnée dans la même table). | Unique `(userId, rank)`. Pas de suppression : un palier utilisé sert d'historique, on le désactive. |
| `Reminder` | Une relance pour une facture et un palier, de sa création à sa délivrance. | **Unique `(invoiceId, stepRank)`** : c'est la garantie en base qu'un palier n'est jamais envoyé deux fois pour une facture. `status` (voir ci-dessous), `scheduledFor`, `attempts`, `lastError`, `providerMessageId` (unique, id Resend), contenu envoyé figé (`sentSubject`, `sentText`), surcharges éventuelles saisies à la validation. |
| `EmailEvent` | Événement de délivrance reçu par webhook. | `webhookId` unique : un webhook reçu deux fois n'est traité qu'une fois. `payload` brut en JSON. |
| `CsvImport` | Historique des imports (compteurs et erreurs). | — |

### Cycle de vie d'une relance (`ReminderStatus`)

```
                 ┌──────────── validation refusée ─────────────┐
PENDING_APPROVAL ┴─ validée ─┐                                  ▼
                             ▼                              CANCELLED ◄── facture payée / arrêtée
(client déjà validé) ──► SCHEDULED ──► SENDING ──► SENT ──► DELIVERED
                             ▲            │                 ├──► BOUNCED     (webhook)
                             └─ erreur ───┤                 └──► COMPLAINED  (webhook)
                              temporaire  └─ erreur définitive / dernière tentative ──► FAILED
SKIPPED : palier dépassé lors d'un rattrapage (jamais envoyé).
```

### Choix notables

- **Montants en centimes** (`Int`) : pas d'erreurs d'arrondi. Plafond d'environ 21 M€ par facture, largement suffisant pour une TPE.
- **Dates d'échéance en `DATE`** : le retard se calcule en jours calendaires, à l'heure de Paris, sans ambiguïté de fuseau.
- **`stepRank` copié dans `Reminder`** : la contrainte d'unicité porte sur le rang et non sur l'id du palier. Modifier le délai d'un palier ne permet donc pas de renvoyer une relance déjà partie.
- **Clés étrangères `Invoice → Client` et `Reminder → ReminderStep` en `NO ACTION`** (et non `RESTRICT`) : la suppression d'un compte supprime tout en cascade, sans bloquer sur l'ordre des suppressions.
- **Jetons jamais stockés en clair** (sessions, magic links). Les mots de passe sont hachés en argon2id (paramètres OWASP).
