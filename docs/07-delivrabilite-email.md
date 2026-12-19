# 7. Délivrabilité : Resend, SPF, DKIM, DMARC

Une relance qui arrive en spam ne sert à rien. Les emails partent d'un **sous-domaine dédié** au SaaS (par exemple `mail.monsaas.fr`), avec le nom de l'émetteur en nom affiché et son adresse en `Reply-To` :

```
From: "Studio Martin" <relances@mail.monsaas.fr>
Reply-To: contact@studio-martin.fr
```

Pourquoi un sous-domaine : la réputation des relances (parfois mal reçues) reste isolée de celle du domaine principal (emails transactionnels, boîtes des collaborateurs).

## 1. Configurer Resend

1. Créez un compte Resend, puis **Domains → Add domain** : `mail.monsaas.fr`, en choisissant la région UE si vos clients sont européens.
2. Resend affiche les enregistrements DNS à créer (étape 2 ci-dessous). Attendez le statut **Verified**.
3. **API Keys → Create** avec la permission « Sending access », restreinte à ce domaine. Placez la clé dans `RESEND_API_KEY`, jamais dans le code.
4. **Webhooks → Add endpoint** : URL `https://app.monsaas.fr/api/webhooks/resend`, événements `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained` (et `email.failed` si proposé). Copiez le secret de signature (`whsec_…`) dans `RESEND_WEBHOOK_SECRET`.
5. Dans `.env` : `EMAIL_TRANSPORT=resend` et `EMAIL_FROM_ADDRESS=relances@mail.monsaas.fr`.

Hypothèses sur le service : Resend accepte l'en-tête `Idempotency-Key` (fenêtre de 24 h), signe ses webhooks au format Svix, et réserve `email.bounced` aux rejets définitifs. À revérifier dans leur documentation au moment de la mise en production : les noms d'événements et les valeurs DNS exactes viennent toujours du tableau de bord Resend.

## 2. Enregistrements DNS

Les valeurs exactes (clé DKIM, hôte MX) sont celles affichées par Resend ; ci-dessous, leur rôle et leur forme habituelle.

| Type | Nom | Valeur (forme habituelle) | Rôle |
| --- | --- | --- | --- |
| TXT | `resend._domainkey.mail` | `p=MIGfMA0GCSqGSIb3…` (clé publique fournie) | **DKIM** : signature cryptographique de chaque email, prouve qu'il vient bien de vous et n'a pas été modifié. |
| MX | `send.mail` | `feedback-smtp.eu-west-1.amazonses.com` (priorité 10) | Adresse de retour (bounces) du sous-domaine d'envoi. |
| TXT | `send.mail` | `v=spf1 include:amazonses.com ~all` | **SPF** : liste des serveurs autorisés à envoyer pour l'adresse de retour. |
| TXT | `_dmarc.mail` (ou `_dmarc` sur le domaine principal) | `v=DMARC1; p=none; rua=mailto:dmarc@monsaas.fr; adkim=r; aspf=r` | **DMARC** : indique quoi faire d'un email non authentifié et où envoyer les rapports. |

Pourquoi SPF et DKIM sont tous deux nécessaires : SPF valide le serveur expéditeur (via l'adresse de retour), DKIM valide le contenu et le domaine signataire. DMARC exige qu'au moins l'un des deux soit **aligné** sur le domaine du `From`. Ici, DKIM est aligné (`mail.monsaas.fr`), et l'alignement SPF est assuré en mode relâché (`aspf=r`) par le sous-domaine `send.mail.monsaas.fr`.

## 3. Mise en place progressive de DMARC

1. Semaines 1 à 2 : `p=none` avec `rua=` pour recevoir les rapports agrégés, sans impact sur la délivrance.
2. Rapports propres (100 % aligné) : `p=quarantine; pct=25`, puis `pct=100`.
3. Ensuite : `p=reject`.

Depuis 2024, Gmail et Yahoo exigent SPF **et** DKIM, un enregistrement DMARC (au minimum `p=none`) et la désinscription en un clic pour les expéditeurs en volume. Le MVP remplit ces conditions.

## 4. Ce que fait déjà le code

- En-têtes `List-Unsubscribe` et `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058) : bouton « Se désabonner » natif dans Gmail et Outlook, qui arrête les relances de la facture concernée.
- Lien d'arrêt visible en bas de chaque email.
- Version texte et version HTML de chaque email.
- Arrêt automatique des relances vers un client après un rejet définitif (bounce) ou une plainte pour spam.
- Envois de jour uniquement, en semaine et le samedi, limités à 2 par seconde.

## 5. Vérification

- Envoyez une relance de test vers une adresse Gmail, puis **Afficher l'original** : `SPF: PASS`, `DKIM: PASS`, `DMARC: PASS`.
- Outils : mail-tester.com (score sur 10), `dig TXT _dmarc.mail.monsaas.fr`, Google Postmaster Tools pour suivre la réputation.
