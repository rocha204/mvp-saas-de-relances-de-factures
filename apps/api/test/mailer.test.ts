import { describe, expect, it } from 'vitest';
import { formatFrom, MailerError, ResendMailer, type OutgoingEmail } from '../src/lib/mailer';

const email: OutgoingEmail = {
  from: 'a@example.com',
  to: 'b@example.com',
  subject: 'Relance',
  text: 'texte',
  html: '<p>texte</p>',
  idempotencyKey: 'reminder-1',
};

function fakeFetch(status: number, body: unknown, calls: RequestInit[] = []): typeof fetch {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    calls.push(init ?? {});
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

describe('ResendMailer', () => {
  it("renvoie l'identifiant du message et transmet la clé d'idempotence", async () => {
    const calls: RequestInit[] = [];
    const mailer = new ResendMailer('re_test', 'https://api.resend.test', fakeFetch(200, { id: 'msg_123' }, calls));
    await expect(mailer.send(email)).resolves.toEqual({ providerMessageId: 'msg_123' });
    expect((calls[0]?.headers as Record<string, string>)['Idempotency-Key']).toBe('reminder-1');
  });

  it.each([429, 500, 503, 409])('considère le statut %i comme temporaire', async (status) => {
    const mailer = new ResendMailer('re_test', 'https://api.resend.test', fakeFetch(status, { message: 'oups' }));
    await expect(mailer.send(email)).rejects.toMatchObject({ retryable: true, status });
  });

  it.each([400, 401, 403, 422])('considère le statut %i comme définitif', async (status) => {
    const mailer = new ResendMailer('re_test', 'https://api.resend.test', fakeFetch(status, { message: 'refusé' }));
    await expect(mailer.send(email)).rejects.toMatchObject({ retryable: false, status });
  });

  it('considère une erreur réseau comme temporaire', async () => {
    const failing = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const error = await new ResendMailer('re_test', 'https://api.resend.test', failing).send(email).catch((e) => e);
    expect(error).toBeInstanceOf(MailerError);
    expect(error.retryable).toBe(true);
  });
});

describe('formatFrom', () => {
  it("affiche le nom de l'émetteur avec l'adresse du domaine vérifié", () => {
    expect(formatFrom('Studio Martin', 'relances@mail.example.fr')).toBe('"Studio Martin" <relances@mail.example.fr>');
  });

  it("neutralise les caractères qui casseraient l'en-tête", () => {
    expect(formatFrom('Evil "Name"\r\nBcc: x', 'r@example.fr')).toBe('"Evil Name  Bcc: x" <r@example.fr>');
  });
});
