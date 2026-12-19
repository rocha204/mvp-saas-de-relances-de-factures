import { daysBetween, type IsoDate } from './dates';

export type InvoiceStatus =
  | { kind: 'PAID' }
  | { kind: 'STOPPED' }
  | { kind: 'UP_TO_DATE'; daysUntilDue: number }
  | { kind: 'OVERDUE'; daysLate: number };

export interface InvoiceStatusInput {
  dueDate: IsoDate;
  paid: boolean;
  stopped: boolean;
}

export function computeInvoiceStatus(input: InvoiceStatusInput, today: IsoDate): InvoiceStatus {
  // « Payée » l'emporte sur « arrêtée » : une facture arrêtée puis réglée compte comme encaissée.
  if (input.paid) return { kind: 'PAID' };
  if (input.stopped) return { kind: 'STOPPED' };
  const diff = daysBetween(input.dueDate, today);
  // Le jour de l'échéance, la facture est encore à jour : le retard commence le lendemain (J+1).
  if (diff <= 0) return { kind: 'UP_TO_DATE', daysUntilDue: Math.abs(diff) };
  return { kind: 'OVERDUE', daysLate: diff };
}

export function describeStatus(status: InvoiceStatus): string {
  switch (status.kind) {
    case 'PAID':
      return 'Payée';
    case 'STOPPED':
      return 'Relances arrêtées';
    case 'UP_TO_DATE':
      return 'À jour';
    case 'OVERDUE':
      return status.daysLate === 1 ? 'En retard de 1 jour' : `En retard de ${status.daysLate} jours`;
  }
}
