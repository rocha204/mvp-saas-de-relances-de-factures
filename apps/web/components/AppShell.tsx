'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import useSWR from 'swr';
import { api, fetcher } from '@/lib/api';
import type { Billing, Dashboard } from '@/lib/types';
import { BillingBanner } from './BillingBanner';

const NAV = [
  { href: '/dashboard', label: 'Tableau de bord' },
  { href: '/invoices', label: 'Factures' },
  { href: '/import', label: 'Importer un CSV' },
  { href: '/approvals', label: 'À valider' },
  { href: '/sequences', label: 'Séquences de relance' },
  { href: '/journal', label: "Journal d'envoi" },
  { href: '/settings', label: 'Paramètres' },
  { href: '/billing', label: 'Abonnement' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: me } = useSWR<{ user: { email: string } }>('/auth/me', fetcher);
  const { data: dashboard } = useSWR<Dashboard>('/dashboard', fetcher, { refreshInterval: 60_000 });
  const { data: billing } = useSWR<Billing>('/billing', fetcher);
  const billingEnabled = billing !== undefined && billing.access !== 'DISABLED';

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    router.push('/login');
  }

  return (
    <div className="min-h-screen md:flex">
      <aside className="border-b border-slate-200 bg-white md:fixed md:inset-y-0 md:w-60 md:border-r md:border-b-0">
        <div className="flex h-full flex-col">
          <div className="px-5 py-5">
            <Link href="/dashboard" className="text-lg font-semibold tracking-tight text-indigo-700">
              Relances
            </Link>
            <p className="text-xs text-slate-500">Factures impayées, relancées pour vous</p>
          </div>
          <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:overflow-visible">
            {NAV.filter((item) => item.href !== '/billing' || billingEnabled).map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const count = item.href === '/approvals' ? dashboard?.pendingApprovalCount : undefined;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-between gap-3 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap ${
                    active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                  {count ? <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">{count}</span> : null}
                </Link>
              );
            })}
          </nav>
          <div className="border-t border-slate-200 px-5 py-4">
            <p className="truncate text-xs text-slate-500">{me?.user.email}</p>
            <button onClick={logout} className="mt-1 text-sm font-medium text-slate-700 hover:text-slate-900">
              Se déconnecter
            </button>
          </div>
        </div>
      </aside>
      <main className="flex-1 px-4 py-8 md:ml-60 md:px-10">
        <div className="mx-auto max-w-6xl">
          {billing && pathname !== '/billing' && (
            <div className="mb-6 empty:hidden">
              <BillingBanner billing={billing} />
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
