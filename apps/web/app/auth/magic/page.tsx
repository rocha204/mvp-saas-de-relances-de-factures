import { MagicConfirm } from './MagicConfirm';

export default async function MagicLinkPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <MagicConfirm token={token ?? ''} />;
}
