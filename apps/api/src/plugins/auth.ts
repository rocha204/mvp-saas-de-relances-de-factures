import fp from 'fastify-plugin';
import type { FastifyRequest } from 'fastify';
import type { PrismaClient } from '@relances/db';
import { sha256 } from '../lib/crypto';
import { unauthorized } from '../lib/errors';
import { SESSION_COOKIE } from '../services/sessions';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string | null;
  }
  interface FastifyInstance {
    requireUser: (request: FastifyRequest) => Promise<void>;
  }
}

export const authPlugin = fp<{ prisma: PrismaClient }>(async (app, { prisma }) => {
  app.decorateRequest('userId', null);
  app.decorate('requireUser', async (request: FastifyRequest) => {
    const token = request.cookies[SESSION_COOKIE];
    if (!token) throw unauthorized();
    const session = await prisma.session.findUnique({ where: { tokenHash: sha256(token) } });
    if (!session || session.expiresAt <= new Date()) throw unauthorized('Session expirée, reconnectez-vous.');
    request.userId = session.userId;
  });
});

export function currentUserId(request: FastifyRequest): string {
  if (!request.userId) throw unauthorized();
  return request.userId;
}
