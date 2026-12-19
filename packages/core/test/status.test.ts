import { describe, expect, it } from 'vitest';
import { computeInvoiceStatus, describeStatus } from '../src/status';

const base = { paid: false, stopped: false };

describe('computeInvoiceStatus', () => {
  it("considère une facture à jour le jour même de l'échéance", () => {
    expect(computeInvoiceStatus({ ...base, dueDate: '2026-12-19' }, '2026-12-19')).toEqual({
      kind: 'UP_TO_DATE',
      daysUntilDue: 0,
    });
  });

  it("compte les jours restants avant l'échéance", () => {
    expect(computeInvoiceStatus({ ...base, dueDate: '2026-12-31' }, '2026-12-19')).toEqual({
      kind: 'UP_TO_DATE',
      daysUntilDue: 12,
    });
  });

  it('passe en retard de 1 jour le lendemain de la date limite', () => {
    expect(computeInvoiceStatus({ ...base, dueDate: '2026-12-18' }, '2026-12-19')).toEqual({ kind: 'OVERDUE', daysLate: 1 });
  });

  it("calcule le retard à cheval sur deux années", () => {
    expect(computeInvoiceStatus({ ...base, dueDate: '2026-12-31' }, '2027-01-15')).toEqual({ kind: 'OVERDUE', daysLate: 15 });
  });

  it('gère les années bissextiles', () => {
    expect(computeInvoiceStatus({ ...base, dueDate: '2028-02-28' }, '2028-03-01')).toEqual({ kind: 'OVERDUE', daysLate: 2 });
  });

  it('donne la priorité au statut payé, même en retard ou arrêtée', () => {
    expect(computeInvoiceStatus({ dueDate: '2026-01-01', paid: true, stopped: true }, '2026-12-19')).toEqual({ kind: 'PAID' });
  });

  it('marque une facture arrêtée non payée comme arrêtée', () => {
    expect(computeInvoiceStatus({ dueDate: '2026-01-01', paid: false, stopped: true }, '2026-12-19')).toEqual({
      kind: 'STOPPED',
    });
  });
});

describe('describeStatus', () => {
  it('formule les libellés affichés', () => {
    expect(describeStatus({ kind: 'OVERDUE', daysLate: 1 })).toBe('En retard de 1 jour');
    expect(describeStatus({ kind: 'OVERDUE', daysLate: 12 })).toBe('En retard de 12 jours');
    expect(describeStatus({ kind: 'UP_TO_DATE', daysUntilDue: 3 })).toBe('À jour');
    expect(describeStatus({ kind: 'PAID' })).toBe('Payée');
  });
});
