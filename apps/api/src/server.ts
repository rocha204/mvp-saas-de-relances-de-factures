import { disconnectPrisma, getPrisma } from '@relances/db';
import { buildApp } from './app';
import { getConfig } from './config';
import { createMailer } from './lib/mailer';
import { closeQueues, makeEnqueueSend } from './lib/queues';

const config = getConfig();
const app = await buildApp({
  prisma: getPrisma(),
  config,
  mailer: createMailer(config),
  enqueueSend: makeEnqueueSend(config.REDIS_URL),
});

await app.listen({ host: config.HOST, port: config.PORT });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await closeQueues();
    await disconnectPrisma();
    process.exit(0);
  });
}
