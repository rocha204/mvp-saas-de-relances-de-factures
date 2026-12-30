import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import robots from '../app/robots';
import sitemap from '../app/sitemap';
import { proxy } from '../proxy';

const visit = (path: string, cookie?: string) =>
  proxy(new NextRequest(`https://app.example.fr${path}`, { headers: cookie ? { cookie } : {} }));

afterEach(() => vi.unstubAllEnvs());

describe('accès sans connexion', () => {
  it.each(['/', '/login', '/register', '/auth/magic', '/stop/abc'])('%s est accessible', (path) => {
    expect(visit(path).headers.get('location')).toBeNull();
  });

  it.each(['/dashboard', '/invoices/1', '/settings'])('%s renvoie vers la connexion', (path) => {
    expect(visit(path).headers.get('location')).toBe(`https://app.example.fr/login?next=${encodeURIComponent(path)}`);
  });

  it('la racine mène au tableau de bord quand une session existe', () => {
    expect(visit('/', 'sid=x').headers.get('location')).toBe('https://app.example.fr/dashboard');
  });
});

describe('fichiers pour les moteurs de recherche', () => {
  it('annoncent uniquement la racine, sur le domaine de APP_URL', () => {
    vi.stubEnv('APP_URL', 'https://app.example.fr/');
    expect(sitemap()).toEqual([{ url: 'https://app.example.fr/' }]);
    expect(robots().sitemap).toBe('https://app.example.fr/sitemap.xml');
  });

  it("n'annoncent aucune adresse si APP_URL manque", () => {
    vi.stubEnv('APP_URL', '');
    expect(sitemap()).toEqual([]);
    expect(robots().sitemap).toBeUndefined();
  });
});
