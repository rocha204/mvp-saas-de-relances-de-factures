# 9. Limites connues et prochaines étapes

## Limites connues

**Métier et juridique**

- **Clients particuliers** : l'indemnité forfaitaire de 40 € et les pénalités de l'article L441-10 ne s'appliquent qu'entre professionnels. Le MVP suppose que tous les clients le sont : il manque un indicateur « particulier » par client, qui retirerait ces mentions.
- **Jours fériés** non exclus des envois (seuls le dimanche et la nuit le sont).
- **Pas de paiement partiel** ni d'avoir : une facture est payée ou impayée, et le montant affiché est le TTC initial.
- **Une seule devise** (euro) et un seul fuseau horaire (Paris) ; les DOM-TOM ne sont pas gérés.
- **Refus d'une relance à valider** : seul le palier concerné est abandonné ; le client reste « à valider » et la prochaine relance due sera à nouveau soumise.
- **Le texte légal par défaut** est un modèle courant, pas un conseil juridique : à faire relire selon les CGV de chaque utilisateur (taux de pénalités contractuel, par exemple).

**Technique**

- **L'API et le worker s'exécutent avec `tsx`** (TypeScript compilé au démarrage), sans étape de build JS. Simple et fiable pour un MVP, avec un coût de démarrage d'environ une seconde et une image plus lourde. À remplacer par un bundle `tsup`/esbuild.
- **Relance en échec (`FAILED`) non renvoyable** : pas de bouton « renvoyer ». Le palier compte comme traité ; la facture recevra le palier suivant à sa date.
- **Domaine d'envoi partagé** par tous les utilisateurs : un compte qui relance des adresses invalides dégrade la réputation de tous. L'arrêt automatique après un rejet limite le risque, mais il manque un suivi du taux de rejet par compte.
- **Pas de suivi des ouvertures ni des clics** : seuls l'envoi, la délivrance, les rejets et les plaintes sont connus.
- **Inscription** : la réponse `409` indique qu'un email est déjà inscrit (la connexion et le magic link, eux, ne le révèlent pas). Pour s'en protéger, il faudrait confirmer l'inscription par email.
- **Échec d'envoi du magic link** : seulement journalisé ; l'écran affiche « email envoyé » dans tous les cas.
- **Limitation de débit en mémoire**, par instance de l'API : avec plusieurs instances, la passer sur Redis. Elle repose sur l'IP ajoutée par le reverse proxy (`TRUSTED_PROXY_HOPS`) : un réglage faux la rend inefficace ou commune à tous les clients.
- **Protection CSRF** assurée par le cookie `SameSite=Lax` et la même origine, sans jeton anti-CSRF dédié.
- **Import synchrone** dans une transaction (5 000 lignes au maximum) : au-delà, passer par un job BullMQ.
- **Pas de réinitialisation de mot de passe** dédiée : le magic link en tient lieu.
- **Pas de suppression de compte** dans l'interface (la base la gère en cascade), ni d'export des données (RGPD).
- **Lien d'arrêt sans expiration** : il reste valable tant que la facture existe.
- **Observabilité minimale** : logs JSON (pino), pas de métriques ni d'alertes. Un échec du job quotidien n'est visible que dans les logs.
- **Tests du front** : vérifiés manuellement avec un parcours Playwright, pas de suite automatisée dans le dépôt, sauf pour les accès publics et l'indexation (`apps/web/test`).

## Prochaines étapes proposées

1. **Abonnement Stripe** (Checkout + portail client, webhooks `customer.subscription.*`), avec un blocage des envois si l'abonnement est inactif.
2. **Indicateur « client particulier »** et texte légal adapté (B2C).
3. **Jours fériés français** dans `sending-window.ts` (calcul de Pâques inclus).
4. **Notification de l'utilisateur** par email quotidien : relances à valider, arrêts demandés par des clients, rejets.
5. **Intégrations comptables** (Pennylane, Axonaut, Sellsy, Tiime) pour remplacer l'import CSV et marquer automatiquement les factures payées.
6. **Paiement en ligne dans l'email** (lien Stripe Payment Link ou GoCardless), pour mesurer le taux de recouvrement directement.
7. **Domaine d'envoi personnalisé** par utilisateur (vérification DNS via l'API Resend), pour envoyer depuis `factures@son-entreprise.fr`.
8. **Multi-utilisateurs** : organisation, rôles, journal d'audit des validations.
9. **Statistiques** : délai moyen de paiement, taux de paiement par palier, meilleurs et pires payeurs.
10. **Industrialisation** : CI (typecheck, tests, intégration sur PostgreSQL), bundle de l'API, Sentry, métriques BullMQ (Bull Board), sauvegardes automatisées testées.
