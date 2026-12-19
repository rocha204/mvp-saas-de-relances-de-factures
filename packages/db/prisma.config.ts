import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Le fichier .env est à la racine du monorepo.
config({ path: new URL('../../.env', import.meta.url).pathname, quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? '',
  },
});
