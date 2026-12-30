import Fastify, { type FastifyError } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import Stripe from 'stripe';
import { z, ZodError } from 'zod';
import type { AppContext } from './context';
import { HttpError } from './lib/errors';
import { logger } from './lib/logger';
import { authPlugin } from './plugins/auth';
import { authRoutes } from './routes/auth';
import { billingRoutes, publicBillingRoutes } from './routes/billing';
import { dashboardRoutes } from './routes/dashboard';
import { importRoutes } from './routes/imports';
import { invoiceRoutes } from './routes/invoices';
import { logRoutes } from './routes/logs';
import { publicRoutes } from './routes/public';
import { reminderRoutes } from './routes/reminders';
import { settingsRoutes } from './routes/settings';
import { stepRoutes } from './routes/steps';
import { webhookRoutes } from './routes/webhooks';

z.config(z.locales.fr());

export async function buildApp(ctx: AppContext) {
  // Nombre de sauts et non `true` : avec `true`, l'IP retenue (et donc la limite de débit des
  // connexions) serait l'entrée la plus à gauche de X-Forwarded-For, que le client choisit.
  const hops = ctx.config.TRUSTED_PROXY_HOPS;
  const app = Fastify({ loggerInstance: logger, trustProxy: (_address, hop) => hop < hops, bodyLimit: 1024 * 1024 });

  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 5 } });
  await app.register(rateLimit, { global: false });
  await app.register(authPlugin, { prisma: ctx.prisma });

  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'VALIDATION',
        message: 'Données invalides.',
        issues: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (error instanceof HttpError) {
      return reply.status(error.statusCode).send({ error: error.code, message: error.message });
    }
    // Avant le cas général : ces erreurs portent le code HTTP de Stripe. Une clé invalide (401) serait
    // prise par le navigateur pour une session expirée.
    if (error instanceof Stripe.errors.StripeError) {
      request.log.error({ err: error }, 'Erreur Stripe');
      return reply.status(502).send({ error: 'STRIPE_ERROR', message: 'Le service de paiement ne répond pas correctement, réessayez plus tard.' });
    }
    const statusCode = 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (statusCode < 500) {
      return reply.status(statusCode).send({ error: 'code' in error ? error.code : 'ERROR', message: error.message });
    }
    request.log.error({ err: error }, 'Erreur non gérée');
    return reply.status(500).send({ error: 'INTERNAL', message: 'Erreur interne, réessayez plus tard.' });
  });

  await app.register(
    async (api) => {
      api.get('/health', async () => ({ ok: true }));
      await api.register(async (scope) => authRoutes(scope, ctx));
      await api.register(async (scope) => publicRoutes(scope, ctx));
      await api.register(async (scope) => publicBillingRoutes(scope, ctx));
      await api.register(async (scope) => webhookRoutes(scope, ctx));
      await api.register(async (scope) => {
        scope.addHook('preHandler', scope.requireUser);
        await dashboardRoutes(scope, ctx);
        await invoiceRoutes(scope, ctx);
        await importRoutes(scope, ctx);
        await reminderRoutes(scope, ctx);
        await stepRoutes(scope, ctx);
        await settingsRoutes(scope, ctx);
        await logRoutes(scope, ctx);
        await billingRoutes(scope, ctx);
      });
    },
    { prefix: '/api' },
  );

  return app;
}
