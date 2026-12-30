import { z } from 'zod';

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().positive().default(4000),
    /** URL publique du front : sert aux liens des emails (magic link, arrêt des relances). */
    APP_URL: z.url().default('http://localhost:3000'),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
    EMAIL_TRANSPORT: z.enum(['console', 'resend']).default('console'),
    RESEND_API_KEY: optionalString,
    RESEND_WEBHOOK_SECRET: optionalString,
    /** Absente : paiement désactivé, l'application reste entièrement ouverte. */
    STRIPE_SECRET_KEY: optionalString,
    STRIPE_WEBHOOK_SECRET: optionalString,
    /** Adresse d'expédition sur un domaine vérifié chez Resend (SPF/DKIM). */
    EMAIL_FROM_ADDRESS: z.email().default('relances@example.com'),
    AUTH_EMAIL_FROM_NAME: z.string().default('Relances'),
    SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
    /**
     * Nombre de proxys de confiance devant l'API, relais Next.js compris. 1 = seul le relais Next :
     * l'IP client est alors la dernière entrée de X-Forwarded-For, ajoutée par le reverse proxy HTTPS
     * (Caddy, Render, Railway). Les entrées plus à gauche viennent du client et ne sont pas fiables.
     */
    TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  })
  .superRefine((env, ctx) => {
    if (env.EMAIL_TRANSPORT === 'resend' && !env.RESEND_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'obligatoire quand EMAIL_TRANSPORT=resend' });
    }
    // Sans webhook, une résiliation ou un impayé ne serait jamais répercuté.
    if (env.NODE_ENV === 'production' && env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['STRIPE_WEBHOOK_SECRET'], message: 'obligatoire en production quand STRIPE_SECRET_KEY est définie' });
    }
  });

export type Config = z.infer<typeof schema>;

let cached: Config | undefined;

export function getConfig(): Config {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => `  - ${i.path.join('.')} : ${i.message}`).join('\n');
      throw new Error(`Configuration invalide :\n${details}`);
    }
    cached = parsed.data;
  }
  return cached;
}

export function isSecureCookie(config: Config): boolean {
  return config.APP_URL.startsWith('https://');
}
