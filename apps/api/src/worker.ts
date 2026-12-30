import { DelayedError, Queue, UnrecoverableError, Worker } from 'bullmq';
import { BUSINESS_TIMEZONE } from '@relances/core';
import { disconnectPrisma, getPrisma } from '@relances/db';
import { getConfig } from './config';
import { logger as rootLogger } from './lib/logger';
import { createMailer } from './lib/mailer';
import { closeQueues, createRedis, makeEnqueueSend, PLANNER_QUEUE, SEND_QUEUE, type SendJobData } from './lib/queues';
import { planAll, requeueOrphans } from './services/planner';
import { FinalSendError, sendReminder } from './services/sender';

const logger = rootLogger.child({ service: 'worker' });
const config = getConfig();
const prisma = getPrisma();
const mailer = createMailer(config);
const enqueueSend = makeEnqueueSend(config.REDIS_URL);
const connection = createRedis(config.REDIS_URL);

// Planification quotidienne à 8 h 05, heure de Paris. Le dimanche, les relances créées
// sont simplement programmées pour le lundi 8 h (voir nextSendingTime).
const plannerQueue = new Queue(PLANNER_QUEUE, { connection });
await plannerQueue.upsertJobScheduler(
  'daily-planning',
  { pattern: '5 8 * * *', tz: BUSINESS_TIMEZONE },
  { name: 'plan-all', opts: { attempts: 3, backoff: { type: 'exponential', delay: 5 * 60_000 }, removeOnComplete: 100, removeOnFail: 100 } },
);

const plannerWorker = new Worker(
  PLANNER_QUEUE,
  async (job) => {
    if (job.name !== 'plan-all') return null;
    const result = await planAll({ prisma, enqueueSend, config }, new Date());
    logger.info(
      {
        users: result.users,
        requeued: result.requeued,
        scheduled: result.summaries.reduce((n, s) => n + s.scheduled, 0),
        awaitingApproval: result.summaries.reduce((n, s) => n + s.awaitingApproval, 0),
        incompleteProfiles: result.summaries.filter((s) => s.ignoredReason === 'SENDER_PROFILE_INCOMPLETE').length,
        inactiveSubscriptions: result.summaries.filter((s) => s.ignoredReason === 'SUBSCRIPTION_INACTIVE').length,
      },
      'Planification quotidienne terminée',
    );
    return result;
  },
  { connection, concurrency: 1 },
);

const sendWorker = new Worker<SendJobData>(
  SEND_QUEUE,
  async (job, token) => {
    const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    try {
      const result = await sendReminder(
        { prisma, mailer, appUrl: config.APP_URL, fromAddress: config.EMAIL_FROM_ADDRESS, config },
        job.data.reminderId,
        new Date(),
        { isLastAttempt },
      );
      if (result.outcome === 'DEFERRED') {
        // Reporte le job sans consommer de tentative (hors créneau 8 h–20 h ou dimanche).
        await job.moveToDelayed(result.retryAt.getTime(), token);
        throw new DelayedError();
      }
      return result.outcome;
    } catch (err) {
      if (err instanceof FinalSendError) throw new UnrecoverableError(err.message);
      throw err;
    }
  },
  {
    connection,
    concurrency: 2,
    // Hypothèse : quota Resend par défaut de 2 requêtes par seconde.
    limiter: { max: 2, duration: 1000 },
  },
);

sendWorker.on('completed', (job, outcome) => logger.info({ reminderId: job.data.reminderId, outcome }, 'Relance traitée'));
sendWorker.on('failed', (job, err) =>
  logger.warn({ reminderId: job?.data.reminderId, attempt: job?.attemptsMade, err: err.message }, "Échec d'envoi"),
);
plannerWorker.on('failed', (_job, err) => logger.error({ err }, 'Échec de la planification quotidienne'));

const requeued = await requeueOrphans({ prisma, enqueueSend, config }, new Date());
logger.info({ requeued }, 'Worker démarré');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    logger.info('Arrêt du worker…');
    await Promise.all([plannerWorker.close(), sendWorker.close()]);
    await plannerQueue.close();
    await closeQueues();
    connection.disconnect();
    await disconnectPrisma();
    process.exit(0);
  });
}
