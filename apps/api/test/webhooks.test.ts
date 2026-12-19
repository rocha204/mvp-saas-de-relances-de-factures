import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifySvixSignature } from '../src/services/webhooks';

const secretBytes = Buffer.from('cle-secrete-de-test-32-octets!!!');
const secret = `whsec_${secretBytes.toString('base64')}`;
const now = new Date('2026-12-21T09:00:00Z');
const timestamp = String(Math.floor(now.getTime() / 1000));
const body = JSON.stringify({ type: 'email.delivered', data: { email_id: 'abc' } });

function sign(id: string, ts: string, payload: string): string {
  return `v1,${createHmac('sha256', secretBytes).update(`${id}.${ts}.${payload}`).digest('base64')}`;
}

describe('verifySvixSignature', () => {
  it('accepte une signature valide', () => {
    expect(verifySvixSignature({ secret, id: 'msg_1', timestamp, signature: sign('msg_1', timestamp, body), body, now })).toBe(true);
  });

  it('accepte une signature valide parmi plusieurs (rotation de secret)', () => {
    const signature = `v1,ZmF1c3Nl ${sign('msg_1', timestamp, body)}`;
    expect(verifySvixSignature({ secret, id: 'msg_1', timestamp, signature, body, now })).toBe(true);
  });

  it('refuse un corps modifié', () => {
    const signature = sign('msg_1', timestamp, body);
    expect(verifySvixSignature({ secret, id: 'msg_1', timestamp, signature, body: body.replace('abc', 'xyz'), now })).toBe(false);
  });

  it('refuse un webhook trop ancien (rejeu)', () => {
    const old = String(Number(timestamp) - 600);
    expect(verifySvixSignature({ secret, id: 'msg_1', timestamp: old, signature: sign('msg_1', old, body), body, now })).toBe(false);
  });

  it('refuse des en-têtes manquants', () => {
    expect(verifySvixSignature({ secret, id: undefined, timestamp, signature: 'v1,x', body, now })).toBe(false);
  });
});
