import { REMINDER_STATUS_LABELS } from '@/lib/format';
import type { InvoiceItem, ReminderStatus } from '@/lib/types';
import { Badge } from './ui';

export function InvoiceStatusBadge({ invoice }: { invoice: Pick<InvoiceItem, 'status' | 'statusLabel'> }) {
  const tone = { PAID: 'green', STOPPED: 'slate', UP_TO_DATE: 'sky', OVERDUE: 'rose' } as const;
  return <Badge tone={tone[invoice.status.kind]}>{invoice.statusLabel}</Badge>;
}

const REMINDER_TONES: Record<ReminderStatus, 'slate' | 'green' | 'amber' | 'rose' | 'indigo' | 'sky'> = {
  PENDING_APPROVAL: 'amber',
  SCHEDULED: 'indigo',
  SENDING: 'indigo',
  SENT: 'sky',
  DELIVERED: 'green',
  BOUNCED: 'rose',
  COMPLAINED: 'rose',
  FAILED: 'rose',
  SKIPPED: 'slate',
  CANCELLED: 'slate',
};

export function ReminderStatusBadge({ status }: { status: ReminderStatus }) {
  return <Badge tone={REMINDER_TONES[status]}>{REMINDER_STATUS_LABELS[status]}</Badge>;
}
