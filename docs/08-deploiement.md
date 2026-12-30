# 8. Déploiement

Composants à héberger : PostgreSQL 16, Redis 7 (persistant, politique `noeviction`), l'**API** (privée), le **worker** (sans port) et le **web** (public). Seul le web est exposé sur Internet : le navigateur et les webhooks Resend passent par son relais `/api`.

```
Internet ──https──► reverse proxy (Caddy / Render / Railway) ──► web :3000 ──► api :4000 ──► PostgreSQL
                                                                               worker ────► Redis
```

## Variables d'environnement

| Variable | api | worker | web | Valeur en production |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | ✓ | ✓ | | URL interne de la base |
| `REDIS_URL` | ✓ | ✓ | | URL interne de Redis |
| `APP_URL` | ✓ | ✓ | ✓ | URL publique en **https** (sinon le cookie n'est pas `Secure`). Côté web : adresse annoncée à Google |
| `EMAIL_TRANSPORT`, `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS` | ✓ | ✓ | | `resend`, la clé, l'adresse du domaine vérifié |
| `RESEND_WEBHOOK_SECRET` | ✓ | | | secret `whsec_…` du webhook |
| `TRUSTED_PROXY_HOPS` | ✓ | | | `1` (un reverse proxy devant le web) |
| `NODE_ENV` | ✓ | ✓ | ✓ | `production` |
| `API_INTERNAL_URL` | | | ✓ | adresse privée de l'API |

Les secrets se saisissent dans l'interface de l'hébergeur, jamais dans le dépôt. Les migrations s'appliquent avec `pnpm db:deploy` (`prisma migrate deploy`) avant le démarrage de l'API ; la commande ne fait rien si la base est à jour.

## Option A — Render ou Railway (runtime Node, sans Docker)

Les deux hébergeurs détectent pnpm grâce au champ `packageManager` du `package.json`. On crée trois services depuis le même dépôt, avec ces commandes :

| Service | Commande de build | Commande de démarrage |
| --- | --- | --- |
| **api** (privé) | `pnpm install --frozen-lockfile --prod=false` | `pnpm db:deploy && pnpm --filter @relances/api start` |
| **worker** | `pnpm install --frozen-lockfile --prod=false` | `pnpm --filter @relances/api start:worker` |
| **web** (public) | `pnpm install --frozen-lockfile --prod=false && pnpm --filter @relances/web build` | `pnpm --filter @relances/web start` |

`--prod=false` garantit l'installation des outils de build (TypeScript, Tailwind, CLI Prisma), même si l'hébergeur passe l'installation en mode production. Le client Prisma est généré automatiquement à l'installation. Le web écoute sur `PORT`, fourni par l'hébergeur.

**Render**

1. Créez une base **PostgreSQL** et un **Key Value** (compatible Redis), avec la politique d'éviction `noeviction`.
2. api : **Private Service** ; worker : **Background Worker** ; web : **Web Service** avec votre domaine (HTTPS automatique).
3. Regroupez les variables communes à api et worker dans un *Environment Group*.
4. `API_INTERNAL_URL` du web = l'adresse interne de l'api affichée par Render (`http://<nom-interne>:<port>`).

**Railway**

1. Ajoutez PostgreSQL et Redis, puis référencez leurs URL : `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `REDIS_URL=${{Redis.REDIS_URL}}`.
2. Ne générez un domaine public que pour le web.
3. Sur l'api : `HOST=::`, car le réseau privé de Railway passe par IPv6. Côté web : `API_INTERNAL_URL=http://<nom-du-service-api>.railway.internal:4000`.

## Option B — VPS avec Docker Compose

Sur un VPS de 2 Go de RAM (Debian ou Ubuntu) :

```bash
git clone <dépôt> relances && cd relances
cp .env.example .env    # APP_URL=https://app.monsaas.fr, secrets Resend, mot de passe Postgres robuste
docker compose up -d --build
```

Placez devant un reverse proxy HTTPS. Caddy est le plus simple (certificat automatique) :

```
app.monsaas.fr {
    reverse_proxy localhost:3000
}
```

À prévoir :

- **Sauvegarde quotidienne** de la base, copiée hors du serveur :
  `docker compose exec -T postgres pg_dump -U relances relances | gzip > backup-$(date +%F).sql.gz`
- **Pare-feu** : seuls 22, 80 et 443 ouverts. Docker contourne les règles `ufw` pour les ports qu'il publie ; c'est pourquoi le `docker-compose.yml` fourni n'en publie que sur 127.0.0.1 (Postgres, Redis, web). L'API et le worker n'en publient aucun.
- **Mises à jour** : `git pull && docker compose up -d --build`. Le service `migrate` applique les migrations avant le démarrage de l'API.

## Après le premier déploiement

1. Vérifiez `https://app.monsaas.fr/api/health` → `{"ok":true}`.
2. Configurez le webhook Resend vers `https://app.monsaas.fr/api/webhooks/resend` (voir [07](07-delivrabilite-email.md)).
3. Envoyez une relance de test vers votre propre adresse et contrôlez SPF, DKIM et DMARC.
4. Le lendemain à 8 h 05, cherchez « Planification quotidienne terminée » dans les logs du worker.
5. Pour apparaître sur Google : ouvrez `https://app.monsaas.fr/robots.txt` et vérifiez que la ligne `Sitemap:` porte le bon domaine, puis ajoutez le site dans [Google Search Console](https://search.google.com/search-console) et envoyez-y `sitemap.xml`. Seule la page d'accueil est indexable, le reste du site est en `noindex`.

## Ce qui a été vérifié, et ce qui ne l'a pas été

- **Vérifié** : la pile Docker Compose complète (migration, api, worker, web, parcours navigateur avec envoi). Pour Render et Railway, les commandes de build et de démarrage ci-dessus ont été exécutées sur une copie propre du projet, avec `NODE_ENV=production`, sur une base vide.
- **Hypothèses, non testées faute de compte chez ces hébergeurs** : noms des écrans et options de Render et Railway, format des adresses internes, réglage de la politique `noeviction`, et nécessité de `HOST=::` sur Railway (le conteneur de développement n'a pas d'IPv6). Si Cloudflare ou un autre proxy s'ajoute devant l'hébergeur, l'IP du client se décale d'un cran : passez `TRUSTED_PROXY_HOPS` à 2.
