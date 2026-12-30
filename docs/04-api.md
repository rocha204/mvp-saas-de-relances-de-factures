# 4. API REST

Toutes les routes sont préfixées par `/api`. Le navigateur passe par le relais Next.js (`https://app…/api/...`), l'API Fastify n'étant pas exposée directement.

**Conventions**

- Authentification : cookie `sid` (HttpOnly, SameSite=Lax, Secure en https), posé par `register`, `login` ou `magic-link/verify`. Toutes les routes sauf `auth/*`, `public/*`, `webhooks/*` et `health` renvoient `401` sans session valide.
- Corps en JSON (`content-type: application/json`), sauf l'import CSV (multipart).
- Dates calendaires au format `YYYY-MM-DD`, instants en ISO 8601 UTC, montants en centimes (`amountCents`).
- Erreurs : `{ "error": "CODE", "message": "texte en français", "issues"?: [{ "path", "message" }] }`. Codes HTTP : `400` validation (`error: "VALIDATION"`, avec `issues`), `401` non connecté, `404` introuvable ou appartenant à un autre compte, `409` conflit d'état, `413` fichier trop gros, `429` trop de requêtes, `500` erreur interne.

## Authentification

| Méthode et route | Corps | Réponse |
| --- | --- | --- |
| `POST /auth/register` | `{ email, password }` (10 à 128 caractères) | `201 { user: { id, email } }` + cookie. `409 EMAIL_TAKEN`. Crée la séquence par défaut. |
| `POST /auth/login` | `{ email, password }` | `200 { user }` + cookie. `401` sinon (temps de réponse identique, que le compte existe ou non). |
| `POST /auth/magic-link` | `{ email }` | `204` dans tous les cas (n'indique pas si le compte existe). Envoie un lien valable 15 min. |
| `POST /auth/magic-link/verify` | `{ token }` | `200 { user }` + cookie. `401` si le lien est expiré ou déjà utilisé. |
| `POST /auth/logout` | — | `204`, session supprimée. |
| `GET /auth/me` | — | `{ user: { id, email, hasPassword } }` |

Limites de débit par IP client : 10 requêtes / 15 min sur `register`, `login` et `verify` ; 5 / 15 min sur `magic-link`. L'IP est la dernière entrée de `X-Forwarded-For` ajoutée par le reverse proxy (réglage `TRUSTED_PROXY_HOPS`).

## Tableau de bord

`GET /dashboard`

```json
{
  "outstanding": { "amountCents": 80000, "count": 3 },
  "overdue": { "amountCents": 10000, "count": 1 },
  "recoveredThisMonth": { "amountCents": 20000, "count": 1 },
  "pendingApprovalCount": 2,
  "scheduledCount": 1,
  "missingSenderFields": []
}
```

- `outstanding` : toutes les factures impayées, y compris celles dont les relances sont arrêtées.
- `overdue` : même définition que le filtre « en retard » de la liste (impayées, non arrêtées, échéance dépassée).
- `recoveredThisMonth` : payées ce mois-ci (heure de Paris) après au moins une relance envoyée.

## Factures

| Méthode et route | Paramètres | Réponse |
| --- | --- | --- |
| `GET /invoices` | `filter` = `all` \| `overdue` \| `upcoming` \| `paid` \| `stopped` (défaut `all`), `q` (numéro, nom ou email du client), `page` (≥ 1), `pageSize` (1–100, défaut 25) | `{ items: Invoice[], total, page, pageSize }` |
| `GET /invoices/:id` | — | `{ invoice: Invoice, reminders: [...] }` (historique des relances et des événements) |
| `POST /invoices/:id/mark-paid` | — | `{ ok: true }`. Annule les relances en attente. |
| `POST /invoices/:id/mark-unpaid` | — | `{ ok: true }` |
| `POST /invoices/:id/stop` | `{ note? }` | `{ ok: true }`. Arrêt manuel, annule les relances en attente. |
| `POST /invoices/:id/resume` | — | `{ ok: true }` |

Format `Invoice` :

```json
{
  "id": "cm…", "number": "F-2026-042",
  "client": { "id": "cm…", "name": "Atelier Dupont", "email": "compta@dupont.fr" },
  "amountCents": 123456, "issueDate": "2026-11-01", "dueDate": "2026-12-01",
  "paidAt": null, "stoppedAt": null, "stopReason": null, "stopNote": null,
  "status": { "kind": "OVERDUE", "daysLate": 18 }, "statusLabel": "En retard de 18 jours",
  "lastReminder": { "stepRank": 2, "status": "DELIVERED", "sentAt": "…", "scheduledFor": "…" }
}
```

## Import CSV

`POST /imports?dryRun=true|false`, en `multipart/form-data` avec un champ `file` (2 Mo maximum).

- `dryRun=true` (par défaut) : analyse sans rien écrire.
  `{ dryRun: true, filename, delimiter, validRows, toCreate, toUpdate, errors: [{ line, field?, message }], preview: Row[] }` (50 premières lignes).
- `dryRun=false` : importe les lignes valides et ignore les autres.
  `201 { dryRun: false, importId, created, updated, markedPaid, errors }`.

`GET /imports` : `{ imports: [{ id, filename, createdCount, updatedCount, errorCount, createdAt }] }` (20 derniers).

## Relances et validation

| Méthode et route | Corps | Réponse |
| --- | --- | --- |
| `GET /reminders/pending` | — | `{ items: [{ id, stepRank, offsetDays, toEmail, invoice, client, template: { subject, body }, preview: { subject, text, html } }] }` |
| `POST /reminders/:id/approve` | `{ subject?, body? }` : modification ponctuelle pour ce client | `{ id, status: "SCHEDULED", scheduledFor }`. Marque le client comme validé et met l'envoi en file. `409 NOT_PENDING` ou `INVOICE_CLOSED`. |
| `POST /reminders/:id/reject` | — | `{ id, status: "CANCELLED" }`. Ce palier ne sera pas envoyé pour cette facture ; le client reste à valider. |
| `POST /reminders/plan` | — | `{ summary: { userId, scheduled, awaitingApproval, skipped, ignoredReason? } }`. Calcule tout de suite les relances du compte (10 appels / min au maximum). `ignoredReason = "SENDER_PROFILE_INCOMPLETE"` si les coordonnées de l'émetteur manquent. |

## Séquences et modèles

| Méthode et route | Corps | Réponse |
| --- | --- | --- |
| `GET /steps` | — | `{ steps: Step[], variables: string[] }` |
| `PUT /steps/:id` | `{ offsetDays, subject, body, active }` | `{ step }`. `400 INVALID_SEQUENCE` si les délais ne sont pas strictement croissants, `400 UNKNOWN_VARIABLES` si une variable est inconnue. |
| `POST /steps` | idem | `201 { step }` : ajoute un palier en fin de séquence. |
| `POST /steps/preview` | `{ subject, body, rank }` | `{ preview: { subject, text, html } }` avec une facture fictive et vos coordonnées. |

## Paramètres

`GET /settings` et `PUT /settings` avec `{ senderName, senderEmail, senderAddress, senderPhone?, senderSiret? (14 chiffres), paymentInstructions?, legalNoticeText }`. Réponse : `{ settings, missingFields, defaultLegalNotice }`.

## Abonnement

Détails dans [10](10-abonnement-stripe.md). `POST /reminders/:id/approve` renvoie `402 SUBSCRIPTION_INACTIVE` et `POST /reminders/plan` `ignoredReason = "SUBSCRIPTION_INACTIVE"` quand l'essai est terminé sans abonnement.

| Méthode et route | Réponse |
| --- | --- |
| `GET /billing` | `{ access: "DISABLED" \| "SUBSCRIBED" \| "TRIAL" \| "INACTIVE", priceCents, trialEndsAt, subscription: { status, periodEnd, cancelAt } \| null, testMode }` |
| `POST /billing/checkout` | `{ url }` de la page de paiement. `409 ALREADY_SUBSCRIBED`. |
| `POST /billing/portal` | `{ url }` du portail client. `409 NO_SUBSCRIPTION`. |
| `POST /billing/refresh` | Relit l'abonnement chez Stripe, même réponse que `GET /billing`. |
| `GET /public/offer` | Sans connexion : `{ billingEnabled, priceCents, trialDays }`. |

`503 BILLING_DISABLED` si Stripe n'est pas configuré, `502 STRIPE_ERROR` si Stripe renvoie une erreur.

## Journal d'envoi

| Méthode et route | Paramètres | Réponse |
| --- | --- | --- |
| `GET /logs` | `status?`, `q?`, `page`, `pageSize` (≤ 100, défaut 50) | `{ items: [{ id, invoice, clientName, toEmail, stepRank, offsetDays, status, requiresApproval, approvedAt, scheduledFor, sentAt, attempts, lastError, updatedAt, events: [{ type, occurredAt }] }], total, page, pageSize }` |
| `GET /logs/:id` | — | Contenu exact envoyé (`sentSubject`, `sentText`), id Resend, événements. |

## Routes publiques (destinataire des relances)

| Méthode et route | Corps | Réponse |
| --- | --- | --- |
| `GET /public/stop/:token` | — | `{ invoiceNumber, senderName, state: "active" \| "stopped" \| "paid" }` |
| `POST /public/stop/:token` | JSON `{ reason?: "ALREADY_PAID" \| "DISPUTE" \| "OTHER", message? }`, ou formulaire `List-Unsubscribe=One-Click` (RFC 8058) | `{ ok: true }`. Arrête les relances de cette facture (`stopReason = RECIPIENT`). |

L'arrêt ne se fait qu'en `POST` : les antivirus de messagerie ouvrent les liens (`GET`) automatiquement.

## Webhooks et santé

- `POST /webhooks/resend` : signature Svix vérifiée sur le corps brut (tolérance de 5 min), dédoublonnage par `svix-id`. Réponses `200 { result: "processed" | "duplicate" | "ignored" | "unknown-message" }`, `400 INVALID_JSON`, `401 INVALID_SIGNATURE`, `503 WEBHOOK_DISABLED` si `RESEND_WEBHOOK_SECRET` est absent.
- `POST /webhooks/stripe` : signature Stripe vérifiée sur le corps brut. Réponses `200 { result: "processed" | "ignored" | "unknown-customer" }`, `401 INVALID_SIGNATURE`, `503 WEBHOOK_DISABLED`.
- `GET /health` : `{ ok: true }`.
