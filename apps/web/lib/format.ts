import type { ReminderStatus, StopReason } from './types';

const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const dateTime = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });

export const formatEuros = (cents: number) => euro.format(cents / 100);

/** Date calendaire « YYYY-MM-DD » → « JJ/MM/AAAA », sans conversion de fuseau. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function formatDateTime(value: string | null | undefined): string {
  return value ? dateTime.format(new Date(value)) : '—';
}

const longDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long' });

/** Jour d'un instant ISO, à l'heure de Paris : « 13 janvier 2027 ». */
export function formatInstantDate(value: string | null): string {
  return value ? longDate.format(new Date(value)) : '—';
}

export function daysLeft(until: string): string {
  const days = Math.ceil((new Date(until).getTime() - Date.now()) / 86_400_000);
  return days > 1 ? `${days} jours restants` : 'dernier jour';
}

export const REMINDER_STATUS_LABELS: Record<ReminderStatus, string> = {
  PENDING_APPROVAL: 'À valider',
  SCHEDULED: 'Programmée',
  SENDING: "En cours d'envoi",
  SENT: 'Envoyée',
  DELIVERED: 'Délivrée',
  BOUNCED: 'Rejetée',
  COMPLAINED: 'Signalée comme spam',
  FAILED: 'Échec',
  SKIPPED: 'Sautée',
  CANCELLED: 'Annulée',
};

export const STOP_REASON_LABELS: Record<StopReason, string> = {
  MANUAL: 'arrêtées manuellement',
  RECIPIENT: 'arrêtées par le destinataire',
  BOUNCED: 'adresse email en échec',
  COMPLAINED: 'email signalé comme spam',
};

export const EVENT_LABELS: Record<string, string> = {
  'email.sent': 'Acceptée par Resend',
  'email.delivered': 'Délivrée',
  'email.delivery_delayed': 'Délivrance retardée',
  'email.bounced': 'Rejetée par le serveur',
  'email.complained': 'Signalée comme spam',
  'email.opened': 'Ouverte',
  'email.clicked': 'Lien cliqué',
  'email.failed': 'Échec',
};
