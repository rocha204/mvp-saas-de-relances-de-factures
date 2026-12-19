# 3. Règles métier : statut, palier de relance, créneaux d'envoi

Tout est dans `packages/core`, sous forme de fonctions pures (date du jour et données passées en paramètres), couvertes par 88 tests Vitest :

```bash
pnpm --filter @relances/core test
```

## Statut d'une facture — `computeInvoiceStatus` (`status.ts`)

| Condition (dans cet ordre) | Statut |
| --- | --- |
| `paidAt` renseigné | **Payée** (prime sur « arrêtée » : une facture arrêtée puis réglée compte comme encaissée) |
| `stoppedAt` renseigné | **Relances arrêtées** |
| aujourd'hui ≤ échéance | **À jour** (le jour même de l'échéance, la facture n'est pas en retard) |
| aujourd'hui > échéance | **En retard de N jours**, N = jours calendaires depuis l'échéance |

« Aujourd'hui » est la date à Paris (`todayIn`) : à 0 h 30 heure française, on est déjà le lendemain même si l'horloge UTC dit le contraire.

## Choix de la relance — `planNextReminder` (`reminder-plan.ts`)

Entrées : statut, paliers configurés, relances déjà existantes pour la facture, état de validation du client, date du jour. Décision :

1. Facture payée, arrêtée ou pas en retard : **rien**.
2. Une relance est déjà engagée (`PENDING_APPROVAL`, `SCHEDULED` ou `SENDING`) : **rien**.
3. Paliers candidats = actifs, délai ≤ retard, rang supérieur au plus haut rang déjà traité, et sans ligne existante (quel que soit son statut, y compris échec ou annulation). **Jamais deux fois le même palier**, jamais de retour en arrière.
4. Aucun candidat : **rien**.
5. Dernière relance envoyée il y a moins de 3 jours (`DEFAULT_MIN_DAYS_BETWEEN_REMINDERS`) : **rien** pour l'instant.
6. Client pas encore validé :
   - s'il a déjà une relance en attente de validation (sur une autre facture) : **rien** ;
   - sinon : **créer en attente de validation**.
7. Sinon : **créer et programmer** le palier candidat le plus élevé. Les candidats inférieurs sont enregistrés comme **sautés** (rattrapage sans rafale d'emails).

La garantie « jamais deux fois » est doublée en base par la contrainte unique `(invoiceId, stepRank)`, et à l'envoi par une réservation atomique et une clé d'idempotence (voir [05](05-job-quotidien.md)).

### Exemples (séquence J+1 / J+7 / J+15, client validé)

| Retard | Relances existantes | Décision |
| --- | --- | --- |
| 0 j | — | rien (à jour) |
| 1 j | — | palier 1 |
| 6 j | P1 envoyée à J+1 | rien (palier 2 pas encore atteint) |
| 7 j | P1 envoyée à J+1 | palier 2 |
| 20 j | — | palier 3, paliers 1 et 2 sautés |
| 12 j | P1 envoyée à J+11 (validée tard) | rien (délai minimal de 3 jours) |
| 60 j | P1, P2, P3 envoyées | rien (séquence terminée) |

## Contenu des emails — `renderReminderEmail` (`template.ts`)

- Variables : `{{client_name}}`, `{{invoice_number}}`, `{{amount}}`, `{{issue_date}}`, `{{due_date}}`, `{{days_late}}`, `{{sender_name}}`, `{{sender_email}}`, `{{sender_phone}}`, `{{sender_address}}`, `{{sender_siret}}`, `{{payment_instructions}}`. Une variable inconnue est refusée à l'enregistrement du modèle.
- **Toujours ajoutés**, quel que soit le modèle : un récapitulatif (numéro, montant TTC, échéance), les coordonnées de l'émetteur et le lien d'arrêt des relances.
- **À partir du palier 2** : le texte des pénalités configuré dans les paramètres. S'il ne mentionne pas l'indemnité forfaitaire de 40 €, une phrase la rappelant est ajoutée (`buildLegalNotice`).
- Aucun envoi tant que les coordonnées obligatoires de l'émetteur (nom, email, adresse) sont incomplètes (`missingSenderFields`).
- Les données importées sont échappées dans la version HTML.

## Créneaux d'envoi — `sending-window.ts`

- Autorisé du lundi au samedi, de 8 h 00 à 19 h 59, heure de Paris.
- `nextSendingTime(instant)` renvoie l'instant lui-même s'il est autorisé, sinon l'ouverture du créneau suivant (samedi 21 h → lundi 8 h). Les changements d'heure sont testés (29 mars et 25 octobre 2026).
- La règle est vérifiée **au moment de l'envoi**, pas seulement à la planification : un réessai qui tomberait après 20 h est reporté.

## Ce que couvrent les tests

| Fichier | Contenu |
| --- | --- |
| `status.test.ts` | Jour de l'échéance, J+1, changement d'année, année bissextile, priorités payée / arrêtée. |
| `reminder-plan.test.ts` | Paliers, payée/arrêtée, jamais deux fois, échec définitif, relances engagées, pas de retour en arrière, rattrapage, délai minimal, paliers désactivés, validation manuelle, cohérence de séquence. |
| `sending-window.test.ts` | Bornes 8 h / 20 h, dimanche, samedi, heure d'été et d'hiver, dates à Paris, bornes du mois. |
| `template.test.ts` | Mentions obligatoires, pénalités à partir du palier 2, texte configuré, 40 € ajoutés d'office, échappement HTML, variables inconnues. |
| `money.test.ts`, `csv.test.ts` | Formats de montants et de dates, en-têtes, séparateurs, encodage Windows-1252, erreurs ligne par ligne, doublons. |
