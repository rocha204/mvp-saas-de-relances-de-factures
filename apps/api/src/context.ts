import type { PrismaClient } from '@relances/db';
import type { Config } from './config';
import type { Mailer } from './lib/mailer';
import type { EnqueueSend } from './lib/queues';

/** Dépendances injectées dans les routes et services (remplaçables dans les tests). */
export interface AppContext {
  prisma: PrismaClient;
  config: Config;
  mailer: Mailer;
  enqueueSend: EnqueueSend;
}
