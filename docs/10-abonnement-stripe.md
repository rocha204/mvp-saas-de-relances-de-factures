# 10. Abonnement Stripe

Une seule formule : **19 € TTC par mois**, après **14 jours d'essai gratuit**. Prix et durée se changent dans [`packages/core/src/billing.ts`](../packages/core/src/billing.ts).

## Fonctionnement

- **L'essai démarre à l'inscription, sans carte bancaire.** S'abonner pendant l'essai ne fait pas perdre de jours : le premier prélèvement a lieu à la fin de l'essai. À moins de 49 h de la fin, il est repoussé à 49 h après l'abonnement, car Stripe impose un minimum de 48 h.
- **Essai terminé sans abonnement** : aucune relance n'est calculée, validée ni envoyée. Tout le reste (factures, import, journal) reste accessible. Les relances déjà programmées sont conservées et repartent dès l'abonnement.
- **Paiement** sur une page hébergée par Stripe (Checkout). Aucune donnée de carte ne passe par l'application.
- **Carte, factures et résiliation** dans le portail client Stripe. Une résiliation prend effet à la fin de la période payée.
- **Prélèvement refusé** (`past_due`) : l'accès reste ouvert pendant que Stripe réessaie, avec un avertissement. Il se ferme quand Stripe passe l'abonnement à `unpaid` ou `canceled`.
- **Comptes créés avant cette fonction** : 14 jours d'essai à partir de la migration.
- **Sans `STRIPE_SECRET_KEY`**, le paiement est désactivé et toute l'application reste ouverte.

Le tarif, le produit et la configuration du portail sont créés automatiquement dans Stripe à la première utilisation.

## Mise en route en mode test

1. Créez un compte sur [stripe.com](https://dashboard.stripe.com/register) et restez en mode test (sandbox).
2. Copiez la clé secrète `sk_test_…` ([Clés API](https://dashboard.stripe.com/test/apikeys)) dans `STRIPE_SECRET_KEY`.
3. Créez un [webhook](https://dashboard.stripe.com/test/webhooks) vers `https://app.monsaas.fr/api/webhooks/stripe`, avec les événements `checkout.session.completed` et tous les `customer.subscription.*`. Copiez son secret `whsec_…` dans `STRIPE_WEBHOOK_SECRET`.
4. Redémarrez l'application : `docker compose up -d`.
5. Abonnez-vous avec la carte `4242 4242 4242 4242`, une date future et un code quelconque. Essayez aussi la résiliation.

En local, le webhook n'est pas indispensable : l'état est relu au retour de la page de paiement. Pour le tester, utilisez `stripe listen --forward-to localhost:3000/api/webhooks/stripe`.

## Passage en réel

1. Activez votre compte Stripe (identité, entreprise, IBAN).
2. Vérifiez la TVA : le prix affiché est TTC et Stripe ne calcule pas la TVA. Configurez les mentions de vos factures dans Stripe selon votre statut (franchise en base ou non).
3. Dans les réglages d'abonnement de Stripe, choisissez d'**annuler l'abonnement** (ou de le marquer impayé) après l'échec des relances de paiement. Sinon, un impayé reste `past_due` et garde l'accès.
4. Remplacez les deux variables par la clé `sk_live_…` et le secret d'un webhook créé en mode réel.
5. Effacez les abonnements de test de la base, car ils n'existent pas en mode réel :
   ```bash
   docker compose exec postgres psql -U relances relances -c 'UPDATE "User" SET "stripeCustomerId" = NULL, "subscriptionStatus" = NULL, "subscriptionPeriodEnd" = NULL, "subscriptionCancelAt" = NULL;'
   ```
   **À faire une seule fois, avant le premier vrai client** : ensuite, cette commande couperait le lien avec les abonnements réels.

Pour offrir du temps à un testeur : `UPDATE "User" SET "trialEndsAt" = now() + interval '30 days' WHERE email = '…';`

## Choix techniques

- Un webhook sert seulement de signal : l'état est toujours relu chez Stripe (`syncCustomer`), sous verrou. Un événement en double ou dans le désordre est donc sans effet.
- L'accès est calculé à un seul endroit (`billingAccess`) et vérifié à la planification, à la validation et au moment de l'envoi.
- Changer le prix crée un nouveau tarif Stripe. Les abonnés existants gardent l'ancien, mais la page « Abonnement » affiche le nouveau prix à tout le monde : prévoyez de les migrer dans Stripe.

## Vérifié, et non vérifié

- **Vérifié** : tests automatiques avec le SDK Stripe et un faux serveur, format des requêtes contrôlé avec `stripe-mock`, parcours dans le navigateur avec Stripe simulé.
- **Non vérifié, faute de compte Stripe** : un vrai paiement de test, l'affichage de la page Stripe et la réception d'un vrai webhook. Suivez la mise en route ci-dessus avant d'ouvrir au public.
