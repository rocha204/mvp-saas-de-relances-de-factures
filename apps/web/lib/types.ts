export type InvoiceStatus =
  | { kind: 'PAID' }
  | { kind: 'STOPPED' }
  | { kind: 'UP_TO_DATE'; daysUntilDue: number }
  | { kind: 'OVERDUE'; daysLate: number };

export type ReminderStatus =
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

export type StopReason = 'MANUAL' | 'RECIPIENT' | 'BOUNCED' | 'COMPLAINED';

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface InvoiceItem {
  id: string;
  number: string;
  client: { id: string; name: string; email: string };
  amountCents: number;
  issueDate: string;
  dueDate: string;
  paidAt: string | null;
  stoppedAt: string | null;
  stopReason: StopReason | null;
  stopNote: string | null;
  status: InvoiceStatus;
  statusLabel: string;
  lastReminder: { stepRank: number; status: ReminderStatus; sentAt: string | null; scheduledFor: string } | null;
}

export interface InvoiceDetail {
  invoice: InvoiceItem;
  reminders: {
    id: string;
    stepRank: number;
    offsetDays: number;
    status: ReminderStatus;
    toEmail: string;
    scheduledFor: string;
    approvedAt: string | null;
    sentAt: string | null;
    attempts: number;
    lastError: string | null;
    sentSubject: string | null;
    events: { type: string; occurredAt: string }[];
  }[];
}

export interface Dashboard {
  outstanding: { amountCents: number; count: number };
  overdue: { amountCents: number; count: number };
  recoveredThisMonth: { amountCents: number; count: number };
  pendingApprovalCount: number;
  scheduledCount: number;
  missingSenderFields: string[];
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export interface PendingReminder {
  id: string;
  stepRank: number;
  offsetDays: number;
  toEmail: string;
  createdAt: string;
  invoice: { id: string; number: string; amountCents: number; dueDate: string };
  client: { id: string; name: string; email: string };
  template: { subject: string; body: string };
  preview: RenderedEmail;
}

export interface Step {
  id: string;
  rank: number;
  offsetDays: number;
  subject: string;
  body: string;
  active: boolean;
}

export interface Settings {
  senderName: string;
  senderEmail: string;
  senderAddress: string;
  senderPhone: string | null;
  senderSiret: string | null;
  paymentInstructions: string | null;
  legalNoticeText: string;
}

export interface SettingsResponse {
  settings: Settings;
  missingFields: string[];
  defaultLegalNotice: string;
}

export interface LogItem {
  id: string;
  invoice: { id: string; number: string };
  clientName: string;
  toEmail: string;
  stepRank: number;
  offsetDays: number;
  status: ReminderStatus;
  requiresApproval: boolean;
  approvedAt: string | null;
  scheduledFor: string;
  sentAt: string | null;
  attempts: number;
  lastError: string | null;
  updatedAt: string;
  events: { type: string; occurredAt: string }[];
}

export interface LogDetail {
  id: string;
  invoiceNumber: string;
  status: ReminderStatus;
  toEmail: string;
  sentAt: string | null;
  sentSubject: string | null;
  sentText: string | null;
  providerMessageId: string | null;
  lastError: string | null;
  events: { type: string; occurredAt: string }[];
}

export interface CsvRowError {
  line: number;
  field?: string;
  message: string;
}

export interface CsvRow {
  line: number;
  number: string;
  clientName: string;
  clientEmail: string;
  amountCents: number;
  issueDate: string;
  dueDate: string;
  paid: boolean;
}

export interface ImportPreview {
  dryRun: true;
  filename: string;
  delimiter: string;
  validRows: number;
  toCreate: number;
  toUpdate: number;
  errors: CsvRowError[];
  preview: CsvRow[];
}

export interface ImportResult {
  dryRun: false;
  importId: string;
  created: number;
  updated: number;
  markedPaid: number;
  errors: CsvRowError[];
}

export interface PlanSummary {
  scheduled: number;
  awaitingApproval: number;
  skipped: number;
  ignoredReason?: 'SENDER_PROFILE_INCOMPLETE' | 'SUBSCRIPTION_INACTIVE';
}

export interface Billing {
  access: 'DISABLED' | 'SUBSCRIBED' | 'TRIAL' | 'INACTIVE';
  priceCents: number;
  trialEndsAt: string;
  subscription: { status: string; periodEnd: string | null; cancelAt: string | null } | null;
  testMode: boolean;
}

export interface Offer {
  billingEnabled: boolean;
  priceCents: number;
  trialDays: number;
}
