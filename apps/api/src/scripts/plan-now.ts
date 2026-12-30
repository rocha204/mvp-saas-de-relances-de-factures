// Lance une planification immédiate pour tous les comptes (utile en local ou pour rattraper un jour manqué).
import { disconnectPrisma, getPrisma } from '@relances/db';
import { getConfig } from '../config';
import { closeQueues, makeEnqueueSend } from '../lib/queues';
import { planAll } from '../services/planner';

const config = getConfig();
const result = await planAll({ prisma: getPrisma(), enqueueSend: makeEnqueueSend(config.REDIS_URL), config }, new Date());
console.log(JSON.stringify(result, null, 2));
await closeQueues();
await disconnectPrisma();
