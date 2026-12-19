import { daysBetween, type IsoDate } from './dates';
import type { InvoiceStatus } from './status';

export type ReminderState =
  | 'PENDING_APPROVAL'
  | 'SCHEDULED'
  | 'SENDING'
  | 'SENT'
  | 'DELIVERED'
  | 'BOUNCED'
  | 'COMPLAINED'
  | 'FAILED'
  | 'SKIPPED'
  | 'CANCELLED';

/** Relances pas encore envoyées mais engagées : tant qu'il y en a une, on n'en crée pas d'autre. */
export const IN_FLIGHT_STATES: readonly ReminderState[] = ['PENDING_APPROVAL', 'SCHEDULED', 'SENDING'];

/** Relances acceptées par le prestataire d'envoi (quel que soit le résultat de délivrance). */
export const SENT_STATES: readonly ReminderState[] = ['SENT', 'DELIVERED', 'BOUNCED', 'COMPLAINED'];

/** Délai minimal entre deux relances d'une même facture (règle ajoutée, voir docs/03). */
export const DEFAULT_MIN_DAYS_BETWEEN_REMINDERS = 3;

export interface StepConfig {
  id: string;
  rank: number;
  offsetDays: number;
  active: boolean;
}

export interface ExistingReminder {
  stepRank: number;
  status: ReminderState;
  /** Jour d'envoi (heure de Paris) si la relance est partie. */
  sentOn: IsoDate | null;
}

export interface PlanInput {
  status: InvoiceStatus;
  steps: StepConfig[];
  existing: ExistingReminder[];
  /** La première relance de ce client a déjà été validée manuellement. */
  clientApproved: boolean;
  /** Une relance de ce client (sur n'importe quelle facture) attend déjà une validation. */
  clientHasPendingApproval: boolean;
  today: IsoDate;
  minDaysBetweenReminders?: number;
}

export type NoActionReason =
  | 'PAID'
  | 'STOPPED'
  | 'NOT_OVERDUE'
  | 'IN_FLIGHT'
  | 'NO_STEP_DUE'
  | 'TOO_SOON'
  | 'AWAITING_CLIENT_APPROVAL';

export type PlanDecision =
  | { action: 'NONE'; reason: NoActionReason }
  | { action: 'CREATE'; step: StepConfig; skippedSteps: StepConfig[]; requiresApproval: boolean };

/**
 * Choisit la relance à créer aujourd'hui pour une facture.
 * Fonction pure : aucune écriture, toutes les données sont passées en entrée.
 */
export function planNextReminder(input: PlanInput): PlanDecision {
  const { status } = input;
  if (status.kind === 'PAID') return { action: 'NONE', reason: 'PAID' };
  if (status.kind === 'STOPPED') return { action: 'NONE', reason: 'STOPPED' };
  if (status.kind === 'UP_TO_DATE') return { action: 'NONE', reason: 'NOT_OVERDUE' };

  if (input.existing.some((r) => IN_FLIGHT_STATES.includes(r.status))) {
    return { action: 'NONE', reason: 'IN_FLIGHT' };
  }

  // Un palier ayant déjà une ligne (envoyée, échouée, sautée ou annulée) n'est jamais recréé,
  // et on ne revient jamais à un palier inférieur au plus haut déjà traité.
  const handledRanks = new Set(input.existing.map((r) => r.stepRank));
  const maxHandledRank = input.existing.reduce((max, r) => Math.max(max, r.stepRank), 0);

  const candidates = input.steps
    .filter((s) => s.active && s.offsetDays <= status.daysLate && s.rank > maxHandledRank && !handledRanks.has(s.rank))
    .sort((a, b) => a.rank - b.rank);

  const target = candidates.at(-1);
  if (!target) return { action: 'NONE', reason: 'NO_STEP_DUE' };

  const minGap = input.minDaysBetweenReminders ?? DEFAULT_MIN_DAYS_BETWEEN_REMINDERS;
  const lastSentOn = input.existing
    .filter((r) => SENT_STATES.includes(r.status) && r.sentOn)
    .map((r) => r.sentOn as IsoDate)
    .sort()
    .at(-1);
  if (lastSentOn && daysBetween(lastSentOn, input.today) < minGap) {
    return { action: 'NONE', reason: 'TOO_SOON' };
  }

  const requiresApproval = !input.clientApproved;
  // Une seule relance en attente de validation par client : tant qu'elle n'est pas validée,
  // rien d'autre ne part vers ce client.
  if (requiresApproval && input.clientHasPendingApproval) {
    return { action: 'NONE', reason: 'AWAITING_CLIENT_APPROVAL' };
  }

  // Rattrapage : seul le palier le plus élevé atteint est envoyé, les précédents sont « sautés »
  // pour ne pas envoyer plusieurs relances le même jour.
  return { action: 'CREATE', step: target, skippedSteps: candidates.slice(0, -1), requiresApproval };
}

/** Les mentions de pénalités et l'indemnité de 40 € sont ajoutées à partir du 2e palier. */
export function includesLegalNotice(stepRank: number): boolean {
  return stepRank >= 2;
}

/** Vérifie qu'une séquence est cohérente : rangs 1..n et délais strictement croissants. */
export function validateSteps(steps: Pick<StepConfig, 'rank' | 'offsetDays'>[]): string[] {
  const errors: string[] = [];
  const sorted = [...steps].sort((a, b) => a.rank - b.rank);
  sorted.forEach((s, i) => {
    if (s.rank !== i + 1) errors.push(`Les paliers doivent être numérotés de 1 à ${sorted.length}.`);
    if (!Number.isInteger(s.offsetDays) || s.offsetDays < 1 || s.offsetDays > 365) {
      errors.push(`Palier ${s.rank} : le délai doit être un nombre entier de jours entre 1 et 365.`);
    }
    const prev = sorted[i - 1];
    if (prev && s.offsetDays <= prev.offsetDays) {
      errors.push(`Palier ${s.rank} : le délai (J+${s.offsetDays}) doit être supérieur à celui du palier ${prev.rank} (J+${prev.offsetDays}).`);
    }
  });
  return [...new Set(errors)];
}
