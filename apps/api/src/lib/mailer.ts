import { randomUUID } from 'node:crypto';
import type { Config } from '../config';
import { logger } from './logger';

export interface OutgoingEmail {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
  tags?: { name: string; value: string }[];
  /** Même clé = même email : Resend ne l'envoie qu'une fois (hypothèse : fenêtre de 24 h). */
  idempotencyKey?: string;
}

export interface SendResult {
  providerMessageId: string;
}

export class MailerError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message);
  }
}

export interface Mailer {
  send(email: OutgoingEmail): Promise<SendResult>;
}

/** Client HTTP minimal de l'API Resend (POST /emails). */
export class ResendMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = 'https://api.resend.com',
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(email: OutgoingEmail): Promise<SendResult> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/emails`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          ...(email.idempotencyKey ? { 'Idempotency-Key': email.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: email.from,
          to: [email.to],
          reply_to: email.replyTo,
          subject: email.subject,
          text: email.text,
          html: email.html,
          headers: email.headers,
          tags: email.tags,
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new MailerError(`Resend injoignable : ${err instanceof Error ? err.message : String(err)}`, true);
    }

    const payload = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (res.ok && typeof payload.id === 'string') return { providerMessageId: payload.id };

    // 409 (requête idempotente encore en cours), 429 (quota) et 5xx sont temporaires.
    // Les autres 4xx (adresse refusée, domaine non vérifié, clé invalide) ne se corrigent pas en réessayant.
    const retryable = res.status === 409 || res.status === 429 || res.status >= 500;
    const reason = payload.message ?? payload.name ?? 'réponse inattendue';
    throw new MailerError(`Resend ${res.status} : ${reason}`, retryable, res.status);
  }
}

/** Transport de développement : l'email est écrit dans les logs au lieu d'être envoyé. */
export class ConsoleMailer implements Mailer {
  readonly outbox: OutgoingEmail[] = [];

  async send(email: OutgoingEmail): Promise<SendResult> {
    this.outbox.push(email);
    logger.info({ to: email.to, subject: email.subject }, `[email console]\n${email.text}`);
    return { providerMessageId: `console-${randomUUID()}` };
  }
}

export function createMailer(config: Config): Mailer {
  if (config.EMAIL_TRANSPORT === 'resend') return new ResendMailer(config.RESEND_API_KEY as string);
  return new ConsoleMailer();
}

/** « Nom » <adresse> : le nom de l'émetteur s'affiche, l'adresse reste celle du domaine vérifié. */
export function formatFrom(displayName: string, address: string): string {
  const safeName = displayName.replace(/[\r\n]/g, ' ').replace(/["\\]/g, '').trim();
  return safeName ? `"${safeName}" <${address}>` : address;
}
