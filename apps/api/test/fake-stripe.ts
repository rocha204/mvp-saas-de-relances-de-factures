import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import Stripe from 'stripe';

export interface FakeSubscription {
  id: string;
  customer: string;
  status: string;
  cancel_at: number | null;
  cancel_at_period_end: boolean;
  items: { data: { current_period_end: number }[] };
}

/** Faux serveur Stripe en mémoire : le vrai SDK lui parle en HTTP, sans compte ni réseau. */
export async function startFakeStripe() {
  const state = {
    calls: [] as { method: string; path: string; params: URLSearchParams }[],
    prices: [] as { id: string; lookup_key: string | null }[],
    portals: [] as { id: string; metadata: { app: string | null } }[],
    sessions: [] as { id: string; url: string; status: string; customer: string | null }[],
    subscriptions: [] as FakeSubscription[],
    failWith: null as number | null,
  };
  let seq = 0;
  const list = (data: unknown[]) => ({ object: 'list', data, has_more: false });

  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url ?? '/', 'http://fake');
    const params = req.method === 'GET' ? url.searchParams : new URLSearchParams(raw);
    const path = url.pathname.replace('/v1', '');
    const route = `${req.method} ${path}`;
    state.calls.push({ method: req.method ?? '', path, params });
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (state.failWith) return send(state.failWith, { error: { type: 'invalid_request_error', message: 'Erreur simulée' } });

    const id = (prefix: string) => `${prefix}_${++seq}`;
    const expire = /^\/checkout\/sessions\/(.+)\/expire$/.exec(path);
    if (expire) {
      const session = state.sessions.find((s) => s.id === expire[1]);
      if (session) session.status = 'expired';
      return send(200, session);
    }
    switch (route) {
      case 'POST /customers':
        return send(200, { id: `${id('cus')}_${Date.now()}` });
      case 'GET /prices':
        return send(200, list(state.prices.filter((p) => p.lookup_key === params.get('lookup_keys[0]'))));
      case 'POST /prices': {
        const price = { id: id('price'), lookup_key: params.get('lookup_key') };
        state.prices.push(price);
        return send(200, price);
      }
      case 'GET /checkout/sessions':
        return send(200, list(state.sessions.filter((s) => s.customer === params.get('customer') && s.status === params.get('status'))));
      case 'POST /checkout/sessions': {
        const session = { id: id('cs'), url: 'https://checkout.stripe.test/pay', status: 'open', customer: params.get('customer') };
        state.sessions.push(session);
        return send(200, session);
      }
      case 'GET /subscriptions':
        return send(200, list(state.subscriptions.filter((s) => s.customer === params.get('customer'))));
      case 'GET /billing_portal/configurations':
        return send(200, list(state.portals));
      case 'POST /billing_portal/configurations': {
        const portal = { id: id('bpc'), metadata: { app: params.get('metadata[app]') } };
        state.portals.push(portal);
        return send(200, portal);
      }
      case 'POST /billing_portal/sessions':
        return send(200, { id: id('bps'), url: 'https://billing.stripe.test/portal' });
      default:
        return send(404, { error: { type: 'invalid_request_error', message: `Route non simulée : ${route}` } });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    state,
    stripe: new Stripe('sk_test_fake', { host: '127.0.0.1', port, protocol: 'http', maxNetworkRetries: 0 }),
    lastCall: (method: string, path: string) => state.calls.findLast((c) => c.method === method && c.path === path),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
