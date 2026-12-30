# 6. Interface

Next.js 16 (App Router), Tailwind CSS 4. Les écrans connectés sont des composants client qui appellent `/api/*` (relais vers Fastify) via SWR.

| Écran | Route | Contenu |
| --- | --- | --- |
| Présentation | `/` | Page publique : fonctionnement, séquence par défaut, fonctions, questions fréquentes, liens d'inscription et de connexion. Seule page indexable par les moteurs de recherche. Un utilisateur connecté est redirigé vers `/dashboard`. |
| Connexion | `/login` | Deux onglets : mot de passe, ou lien par email. Redirection vers la page demandée (`?next=`, chemins internes uniquement). |
| Inscription | `/register` | Email et mot de passe, puis redirection vers les paramètres. |
| Lien de connexion | `/auth/magic?token=…` | Bouton « Me connecter » : le jeton n'est consommé qu'au clic, car les antivirus de messagerie ouvrent les liens automatiquement. |
| Tableau de bord | `/dashboard` | Montant en attente, factures en retard, récupéré ce mois-ci, relances à valider. Alerte si les coordonnées sont incomplètes. Bouton « Calculer les relances maintenant ». |
| Factures | `/invoices` | Filtres (toutes, en retard, à échoir, payées, arrêtées), recherche, pagination. Statut calculé, dernière relance. Actions : marquer payée, arrêter, reprendre. |
| Détail facture | `/invoices/[id]` | Informations, historique des relances (date, tentatives, erreurs, événements de délivrance), motif et message d'arrêt. |
| Import CSV | `/import` | Dépôt de fichier, aperçu (lignes valides, créations et mises à jour, erreurs ligne par ligne), confirmation, historique. Fichier d'exemple téléchargeable. |
| À valider | `/approvals` | Une carte par première relance de client, avec l'email complet tel qu'il partira. Modification ponctuelle de l'objet et du message, « Valider et envoyer » ou « Ne pas envoyer ». Le nombre en attente s'affiche dans le menu. |
| Séquences | `/sequences` | Édition de chaque palier (délai J+N, objet, message, actif), aperçu de l'email complet, ajout d'un palier, liste des variables. |
| Journal d'envoi | `/journal` | Date, destinataire, facture, palier, statut, tentatives, erreurs, événements de délivrance. Un clic affiche le contenu exact envoyé. Filtre par statut et recherche. |
| Paramètres | `/settings` | Coordonnées de l'émetteur (obligatoires), instructions de paiement, texte des pénalités (bouton pour rétablir le texte par défaut). |
| Arrêt des relances | `/stop/[token]` | Page publique pour le client relancé : motif (déjà réglée, contestée, autre) et message facultatif. |

Le fichier `apps/web/proxy.ts` (nouveau nom de `middleware.ts` depuis Next.js 16) redirige vers `/login` toute page protégée demandée sans cookie de session. La validité de la session est vérifiée par l'API ; en cas de `401`, le client redirige vers la connexion.
