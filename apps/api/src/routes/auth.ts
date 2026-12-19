import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { randomToken, sha256 } from '../lib/crypto';
import { conflict, unauthorized } from '../lib/errors';
import { logger } from '../lib/logger';
import { formatFrom } from '../lib/mailer';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../lib/password';
import { currentUserId } from '../plugins/auth';
import { closeSession, openSession, SESSION_COOKIE } from '../services/sessions';
import { createUserWithDefaults, normalizeEmail } from '../services/users';

const MAGIC_LINK_TTL_MS = 15 * 60_000;

const registerBody = z.object({
  email: z.email().max(254),
  password: z.string().min(10, 'Le mot de passe doit contenir au moins 10 caractères.').max(128),
});
const loginBody = z.object({ email: z.email().max(254), password: z.string().min(1).max(128) });
const magicLinkBody = z.object({ email: z.email().max(254) });
const verifyBody = z.object({ token: z.string().min(20).max(200) });

export async function authRoutes(app: FastifyInstance, ctx: AppContext) {
  const { prisma, config, mailer } = ctx;
  const strictLimit = { rateLimit: { max: 10, timeWindow: '15 minutes' } };

  app.post('/auth/register', { config: strictLimit }, async (request, reply) => {
    const body = registerBody.parse(request.body);
    const email = normalizeEmail(body.email);
    if (await prisma.user.findUnique({ where: { email } })) {
      throw conflict('Un compte existe déjà avec cet email.', 'EMAIL_TAKEN');
    }
    const user = await createUserWithDefaults(prisma, { email, passwordHash: await hashPassword(body.password) });
    await openSession(prisma, config, reply, user.id);
    return reply.status(201).send({ user: { id: user.id, email: user.email } });
  });

  app.post('/auth/login', { config: strictLimit }, async (request, reply) => {
    const body = loginBody.parse(request.body);
    const user = await prisma.user.findUnique({ where: { email: normalizeEmail(body.email) } });
    if (!user?.passwordHash) {
      await burnPasswordCheck(body.password);
      throw unauthorized('Email ou mot de passe incorrect.');
    }
    if (!(await verifyPassword(user.passwordHash, body.password))) throw unauthorized('Email ou mot de passe incorrect.');
    await openSession(prisma, config, reply, user.id);
    return reply.send({ user: { id: user.id, email: user.email } });
  });

  app.post('/auth/magic-link', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const { email } = magicLinkBody.parse(request.body);
    const user = await prisma.user.findUnique({ where: { email: normalizeEmail(email) } });
    if (user) {
      const token = randomToken();
      await prisma.magicLinkToken.create({
        data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + MAGIC_LINK_TTL_MS) },
      });
      const link = `${config.APP_URL}/auth/magic?token=${encodeURIComponent(token)}`;
      try {
        await mailer.send({
          from: formatFrom(config.AUTH_EMAIL_FROM_NAME, config.EMAIL_FROM_ADDRESS),
          to: user.email,
          subject: 'Votre lien de connexion',
          text: `Bonjour,\n\nPour vous connecter, ouvrez ce lien (valable 15 minutes, utilisable une seule fois) :\n${link}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez cet email.`,
          html: `<p>Bonjour,</p><p>Pour vous connecter, cliquez sur ce lien (valable 15 minutes, utilisable une seule fois) :</p><p><a href="${link}">Se connecter</a></p><p>Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.</p>`,
        });
      } catch (err) {
        logger.error({ err }, "Échec d'envoi du magic link");
      }
    }
    // Même réponse que le compte existe ou non : on ne révèle pas quels emails sont inscrits.
    return reply.status(204).send();
  });

  app.post('/auth/magic-link/verify', { config: strictLimit }, async (request, reply) => {
    const { token } = verifyBody.parse(request.body);
    const now = new Date();
    const record = await prisma.magicLinkToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!record || record.usedAt || record.expiresAt <= now) throw unauthorized('Lien invalide ou expiré.');
    // Usage unique, même si deux requêtes arrivent en même temps.
    const { count } = await prisma.magicLinkToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: now } });
    if (count === 0) throw unauthorized('Lien invalide ou expiré.');
    const user = await prisma.user.findUniqueOrThrow({ where: { id: record.userId } });
    await openSession(prisma, config, reply, user.id);
    return reply.send({ user: { id: user.id, email: user.email } });
  });

  app.post('/auth/logout', async (request, reply) => {
    await closeSession(prisma, reply, request.cookies[SESSION_COOKIE]);
    return reply.status(204).send();
  });

  app.get('/auth/me', { preHandler: app.requireUser }, async (request) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: currentUserId(request) } });
    return { user: { id: user.id, email: user.email, hasPassword: user.passwordHash !== null } };
  });
}
