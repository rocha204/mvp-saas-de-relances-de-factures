# 5. Job quotidien d'envoi : erreurs et réessais

Code : [`apps/api/src/worker.ts`](../apps/api/src/worker.ts), [`services/planner.ts`](../apps/api/src/services/planner.ts), [`services/sender.ts`](../apps/api/src/services/sender.ts), [`lib/queues.ts`](../apps/api/src/lib/queues.ts).

## Deux files BullMQ

| File | Déclencheur | Rôle |
| --- | --- | --- |
| `planner` | Planificateur BullMQ `daily-planning`, cron `5 8 * * *`, fuseau `Europe/Paris` | `planAll` : pour chaque compte, crée les relances dues (`planRemindersForUser`), puis remet en file les relances orphelines. Concurrence 1. |
| `send-reminder` | Un job par relance, `jobId = id de la relance` | `sendReminder` : envoie un email. Concurrence 2, limité à 2 envois par seconde. |

Le planificateur est enregistré avec `upsertJobScheduler` au démarrage du worker : redémarrer ou lancer plusieurs workers ne crée pas de doublon. Il tourne aussi le dimanche ; les relances créées ce jour-là sont simplement programmées pour le lundi 8 h.

Planification à la demande : bouton « Calculer les relances maintenant » (`POST /api/reminders/plan`, pour un compte), ou `pnpm plan:now` (pour tous les comptes).

## Déroulé de la planification d'un compte

1. Essai terminé sans abonnement : le compte est ignoré (`SUBSCRIPTION_INACTIVE`). Coordonnées de l'émetteur incomplètes : le compte est ignoré (`SENDER_PROFILE_INCOMPLETE`), aucune relance n'est créée.
2. Chargement des factures impayées, non arrêtées et échues, avec leurs relances.
3. Pour chacune, `planNextReminder` (voir [03](03-regles-metier.md)). En cas de création, dans une transaction : lignes `SKIPPED` pour les paliers sautés, puis la relance en `PENDING_APPROVAL` ou `SCHEDULED`.
4. Relance `SCHEDULED` : mise en file avec un délai jusqu'au prochain créneau autorisé.

Idempotence : relancer la planification le même jour ne crée rien de plus. Une création concurrente du même palier échoue sur la contrainte unique (`P2002`) et est ignorée. L'échec d'un compte est journalisé sans bloquer les autres.

## Déroulé d'un envoi (`sendReminder`)

```
lecture de la relance
├─ absente, ou statut autre que SCHEDULED / SENDING ────────► NOT_SENDABLE (rien à faire)
├─ facture payée ou arrêtée ────────────────────────────────► CANCELLED
├─ essai terminé sans abonnement ───────────────────────────► SUBSCRIPTION_INACTIVE (reste SCHEDULED)
├─ hors créneau (20 h–8 h, dimanche) ───────────────────────► report au prochain créneau
├─ SENDING depuis moins de 10 min (un autre worker envoie) ─► report à la fin de ces 10 min
├─ coordonnées de l'émetteur incomplètes ───────────────────► FAILED (définitif)
├─ réservation atomique : UPDATE … WHERE status = SCHEDULED
│  (ou SENDING abandonné depuis plus de 10 min) → SENDING, attempts + 1
│  └─ 0 ligne modifiée ─────────────────────────────────────► NOT_SENDABLE (déjà pris)
├─ rendu de l'email + envoi Resend (Idempotency-Key = reminder-<id>)
│  ├─ succès ───────────────────────────────────────────────► SENT (contenu envoyé figé)
│  ├─ erreur temporaire, tentatives restantes ──────────────► retour à SCHEDULED, nouvel essai
│  └─ erreur définitive ou dernière tentative ──────────────► FAILED (job en échec définitif)
│  (toute erreur après la réservation passe par ces deux branches : jamais bloquée en SENDING)
```

Les reports (hors créneau, envoi en cours ailleurs) utilisent `job.moveToDelayed` + `DelayedError` : ils ne consomment pas de tentative.

## Classement des erreurs

| Cas | Classement |
| --- | --- |
| Réseau, délai dépassé (15 s), Resend `5xx` | temporaire |
| Resend `429` (quota) et `409` (requête idempotente encore en cours) | temporaire |
| Autres `4xx` : clé invalide, domaine non vérifié, adresse refusée | définitif |
| Coordonnées de l'émetteur incomplètes | définitif |
| Erreur inattendue après la réservation (bug de rendu, par exemple) | temporaire, donc `FAILED` après la dernière tentative |
| Base de données injoignable avant la réservation | le job échoue sans changer la relance, qui reste `SCHEDULED` et sera remise en file (voir plus bas) |

## Réessais

5 tentatives en backoff exponentiel à partir d'une minute : 1, 2, 4 puis 8 minutes entre les essais (environ 15 minutes au total). Chaque tentative est comptée dans `Reminder.attempts`, la dernière erreur dans `lastError`, et les deux s'affichent dans le journal. Les jobs terminés sont conservés 7 jours dans Redis, les jobs en échec 30 jours. Le job de planification quotidienne a sa propre politique : 3 tentatives, espacées de 5 puis 10 minutes.

## Garantie « jamais deux fois »

Quatre protections se cumulent :

1. **Base** : contrainte unique `(invoiceId, stepRank)` sur `Reminder`.
2. **File** : `jobId` = id de la relance. Ajouter deux fois la même relance ne crée qu'un job.
3. **Réservation atomique** avant l'envoi : deux workers ne peuvent pas envoyer la même relance (vérifié par le test d'intégration avec 3 appels simultanés).
4. **Idempotence Resend** : si le worker plante après l'envoi mais avant d'écrire `SENT`, la relance reste `SENDING`. Elle est reprise 10 minutes plus tard avec la même clé, et Resend ne renvoie pas l'email. Hypothèse : fenêtre d'idempotence de 24 h chez Resend.

## Reprise après incident

- **Redis vidé, job perdu** entre l'écriture en base et la mise en file, **ou job en échec définitif** alors que la relance est encore à envoyer (base injoignable pendant les 5 tentatives) : au démarrage du worker et à chaque planification quotidienne, `requeueOrphans` remet en file les relances `SCHEDULED` et `SENDING` abandonnées. Un ancien job terminé portant le même `jobId` est d'abord supprimé, sinon BullMQ ignorerait le nouvel ajout pendant les 30 jours de conservation. Aucun doublon possible : un job en attente n'est pas dupliqué, et la réservation atomique protège l'envoi.
- **Worker arrêté plusieurs jours** : à la reprise, la planification fait du rattrapage (seul le palier le plus élevé atteint est envoyé).
- **Redis** doit tourner avec `maxmemory-policy noeviction` (déjà configuré dans `docker-compose.yml`) pour ne jamais perdre de jobs.

## Suivi de délivrance (webhook Resend)

`POST /api/webhooks/resend` enregistre chaque événement (`EmailEvent`) et met à jour le statut de la relance sans jamais le faire reculer : `SENT` < `DELIVERED` < `BOUNCED` / `FAILED` < `COMPLAINED`. Sur `email.bounced` ou `email.complained`, toutes les factures de ce client passent en « relances arrêtées » (`stopReason = BOUNCED` / `COMPLAINED`) et leurs relances en attente sont annulées, pour protéger la réputation d'envoi.
