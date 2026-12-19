import { Queue, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';

export const PLANNER_QUEUE = 'planner';
export const SEND_QUEUE = 'send-reminder';

export interface SendJobData {
  reminderId: string;
}

/** 5 tentatives espacées de 1, 2, 4 puis 8 minutes. */
export const SEND_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 60_000 },
  removeOnComplete: { age: 7 * 24 * 3600, count: 10_000 },
  removeOnFail: { age: 30 * 24 * 3600 },
};

export function createRedis(url: string): Redis {
  // maxRetriesPerRequest: null est exigé par BullMQ pour les connexions bloquantes des workers.
  return new Redis(url, { maxRetriesPerRequest: null });
}

let sendQueue: Queue<SendJobData> | undefined;
let connection: Redis | undefined;

export function getSendQueue(redisUrl: string): Queue<SendJobData> {
  if (!sendQueue) {
    connection = createRedis(redisUrl);
    sendQueue = new Queue<SendJobData>(SEND_QUEUE, { connection });
  }
  return sendQueue;
}

export type EnqueueSend = (reminderId: string, at: Date) => Promise<void>;

export function makeEnqueueSend(redisUrl: string): EnqueueSend {
  return async (reminderId, at) => {
    const queue = getSendQueue(redisUrl);
    // Un job terminé (échoué après 5 tentatives, par exemple pendant une panne de la base) garde son
    // jobId dans Redis et empêcherait toute remise en file. On n'est appelé que pour une relance encore
    // à envoyer ; la réservation atomique de sendReminder empêche tout double envoi.
    const previous = await queue.getJob(reminderId);
    if (previous && ((await previous.isFailed()) || (await previous.isCompleted()))) await previous.remove();
    // jobId = id de la relance : ajouter deux fois la même relance ne crée qu'un seul job.
    await queue.add(
      'send',
      { reminderId },
      { ...SEND_JOB_OPTIONS, jobId: reminderId, delay: Math.max(0, at.getTime() - Date.now()) },
    );
  };
}

export async function closeQueues(): Promise<void> {
  await sendQueue?.close();
  connection?.disconnect();
  sendQueue = undefined;
  connection = undefined;
}
