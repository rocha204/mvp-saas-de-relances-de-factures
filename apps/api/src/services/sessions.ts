import type { FastifyReply } from 'fastify';
import type { PrismaClient } from '@relances/db';
import { isSecureCookie, type Config } from '../config';
import { randomToken, sha256 } from '../lib/crypto';

export const SESSION_COOKIE = 'sid';

export async function openSession(prisma: PrismaClient, config: Config, reply: FastifyReply, userId: string): Promise<void> {
  const token = randomToken();
  const maxAgeSeconds = config.SESSION_TTL_DAYS * 24 * 3600;
  await prisma.session.create({
    data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + maxAgeSeconds * 1000) },
  });
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureCookie(config),
    maxAge: maxAgeSeconds,
  });
}

export async function closeSession(prisma: PrismaClient, reply: FastifyReply, token: string | undefined): Promise<void> {
  if (token) await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}
