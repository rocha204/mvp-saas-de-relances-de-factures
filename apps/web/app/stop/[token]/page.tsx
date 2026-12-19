import { StopForm } from './StopForm';

export const metadata = { title: 'Arrêter les relances' };

export default async function StopPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <StopForm token={token} />;
}
