import { InvoiceList } from './InvoiceList';

const FILTERS = ['all', 'overdue', 'upcoming', 'paid', 'stopped'] as const;
type Filter = (typeof FILTERS)[number];

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const { filter } = await searchParams;
  const initial: Filter = FILTERS.includes(filter as Filter) ? (filter as Filter) : 'all';
  return <InvoiceList initialFilter={initial} />;
}
