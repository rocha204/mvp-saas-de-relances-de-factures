import { describe, expect, it } from 'vitest';
import {
  includesLegalNotice,
  planNextReminder,
  validateSteps,
  type ExistingReminder,
  type PlanInput,
  type StepConfig,
} from '../src/reminder-plan';
import { addDays } from '../src/dates';

const DUE = '2026-12-01';
const steps: StepConfig[] = [
  { id: 's1', rank: 1, offsetDays: 1, active: true },
  { id: 's2', rank: 2, offsetDays: 7, active: true },
  { id: 's3', rank: 3, offsetDays: 15, active: true },
];

function input(daysLate: number, overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    status: daysLate > 0 ? { kind: 'OVERDUE', daysLate } : { kind: 'UP_TO_DATE', daysUntilDue: -daysLate },
    steps,
    existing: [],
    clientApproved: true,
    clientHasPendingApproval: false,
    today: addDays(DUE, daysLate),
    ...overrides,
  };
}

const sent = (rank: number, onDaysLate: number): ExistingReminder => ({
  stepRank: rank,
  status: 'SENT',
  sentOn: addDays(DUE, onDaysLate),
});

describe('planNextReminder : cas simples', () => {
  it("ne fait rien tant que la facture n'est pas en retard", () => {
    expect(planNextReminder(input(0))).toEqual({ action: 'NONE', reason: 'NOT_OVERDUE' });
  });

  it('crée la relance J+1 le lendemain de l’échéance', () => {
    const decision = planNextReminder(input(1));
    expect(decision).toMatchObject({ action: 'CREATE', step: { rank: 1 }, skippedSteps: [], requiresApproval: false });
  });

  it('attend le palier suivant entre deux paliers', () => {
    expect(planNextReminder(input(6, { existing: [sent(1, 1)] }))).toEqual({ action: 'NONE', reason: 'NO_STEP_DUE' });
  });

  it('crée la relance J+7 une fois la J+1 envoyée', () => {
    expect(planNextReminder(input(7, { existing: [sent(1, 1)] }))).toMatchObject({ action: 'CREATE', step: { rank: 2 } });
  });
});

describe('planNextReminder : règles métier', () => {
  it('ne relance jamais une facture payée', () => {
    expect(planNextReminder(input(20, { status: { kind: 'PAID' } }))).toEqual({ action: 'NONE', reason: 'PAID' });
  });

  it('ne relance jamais une facture arrêtée', () => {
    expect(planNextReminder(input(20, { status: { kind: 'STOPPED' } }))).toEqual({ action: 'NONE', reason: 'STOPPED' });
  });

  it('ne renvoie jamais un palier déjà envoyé', () => {
    const existing = [sent(1, 1), sent(2, 7), sent(3, 15)];
    expect(planNextReminder(input(60, { existing }))).toEqual({ action: 'NONE', reason: 'NO_STEP_DUE' });
  });

  it("ne recrée pas un palier en échec définitif", () => {
    const existing: ExistingReminder[] = [sent(1, 1), { stepRank: 2, status: 'FAILED', sentOn: null }];
    expect(planNextReminder(input(10, { existing }))).toEqual({ action: 'NONE', reason: 'NO_STEP_DUE' });
  });

  it("ne crée rien tant qu'une relance est en attente d'envoi ou de validation", () => {
    for (const status of ['PENDING_APPROVAL', 'SCHEDULED', 'SENDING'] as const) {
      const existing: ExistingReminder[] = [{ stepRank: 1, status, sentOn: null }];
      expect(planNextReminder(input(9, { existing }))).toEqual({ action: 'NONE', reason: 'IN_FLIGHT' });
    }
  });

  it('ne revient jamais à un palier inférieur au plus haut déjà traité', () => {
    const existing = [sent(3, 15)];
    expect(planNextReminder(input(40, { existing }))).toEqual({ action: 'NONE', reason: 'NO_STEP_DUE' });
  });
});

describe('planNextReminder : rattrapage', () => {
  it('envoie seulement le palier le plus élevé atteint et saute les précédents', () => {
    const decision = planNextReminder(input(20));
    expect(decision).toMatchObject({ action: 'CREATE', step: { rank: 3 } });
    if (decision.action === 'CREATE') expect(decision.skippedSteps.map((s) => s.rank)).toEqual([1, 2]);
  });

  it('saute uniquement les paliers intermédiaires non traités', () => {
    const decision = planNextReminder(input(20, { existing: [sent(1, 1)] }));
    expect(decision).toMatchObject({ action: 'CREATE', step: { rank: 3 } });
    if (decision.action === 'CREATE') expect(decision.skippedSteps.map((s) => s.rank)).toEqual([2]);
  });

  it('respecte un délai minimal entre deux relances de la même facture', () => {
    // 1re relance validée tardivement et envoyée à J+11 : pas de 2e relance dès J+12.
    expect(planNextReminder(input(12, { existing: [sent(1, 11)] }))).toEqual({ action: 'NONE', reason: 'TOO_SOON' });
    expect(planNextReminder(input(14, { existing: [sent(1, 11)] }))).toMatchObject({ action: 'CREATE', step: { rank: 2 } });
  });

  it('ignore les paliers désactivés sans les marquer comme sautés', () => {
    const withInactive = steps.map((s) => (s.rank === 2 ? { ...s, active: false } : s));
    expect(planNextReminder(input(8, { steps: withInactive, existing: [sent(1, 1)] }))).toEqual({
      action: 'NONE',
      reason: 'NO_STEP_DUE',
    });
    const decision = planNextReminder(input(15, { steps: withInactive, existing: [sent(1, 1)] }));
    expect(decision).toMatchObject({ action: 'CREATE', step: { rank: 3 }, skippedSteps: [] });
  });
});

describe('planNextReminder : validation manuelle', () => {
  it("exige une validation pour la première relance d'un client", () => {
    expect(planNextReminder(input(1, { clientApproved: false }))).toMatchObject({
      action: 'CREATE',
      requiresApproval: true,
    });
  });

  it("n'empile pas une 2e demande de validation pour le même client", () => {
    expect(planNextReminder(input(1, { clientApproved: false, clientHasPendingApproval: true }))).toEqual({
      action: 'NONE',
      reason: 'AWAITING_CLIENT_APPROVAL',
    });
  });

  it('envoie automatiquement une fois le client validé', () => {
    expect(planNextReminder(input(7, { existing: [sent(1, 1)], clientApproved: true }))).toMatchObject({
      action: 'CREATE',
      requiresApproval: false,
    });
  });
});

describe('includesLegalNotice', () => {
  it('ajoute les mentions légales à partir du 2e palier', () => {
    expect(includesLegalNotice(1)).toBe(false);
    expect(includesLegalNotice(2)).toBe(true);
    expect(includesLegalNotice(3)).toBe(true);
  });
});

describe('validateSteps', () => {
  it('accepte la séquence par défaut', () => {
    expect(validateSteps(steps)).toEqual([]);
  });

  it('refuse des délais non croissants', () => {
    expect(validateSteps([
      { rank: 1, offsetDays: 7 },
      { rank: 2, offsetDays: 7 },
    ])).toHaveLength(1);
  });

  it('refuse des rangs non consécutifs', () => {
    expect(validateSteps([
      { rank: 1, offsetDays: 1 },
      { rank: 3, offsetDays: 7 },
    ])[0]).toMatch(/numérotés de 1 à 2/);
  });
});
