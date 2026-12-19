import {
  daysBetween,
  dbDateToIso,
  renderReminderEmail,
  todayIn,
  type RenderedEmail,
  type SenderInfo,
} from '@relances/core';
import type { Client, Invoice, Reminder, ReminderStep, Settings } from '@relances/db';

export function stopPageUrl(appUrl: string, stopToken: string): string {
  return `${appUrl}/stop/${stopToken}`;
}

/** Cible de l'en-tête List-Unsubscribe-Post (désinscription en un clic, RFC 8058). */
export function oneClickStopUrl(appUrl: string, stopToken: string): string {
  return `${appUrl}/api/public/stop/${stopToken}`;
}

export function senderFromSettings(settings: Settings): SenderInfo {
  return {
    name: settings.senderName,
    email: settings.senderEmail,
    address: settings.senderAddress,
    phone: settings.senderPhone,
    siret: settings.senderSiret,
    paymentInstructions: settings.paymentInstructions,
  };
}

export interface RenderableReminder {
  reminder: Pick<Reminder, 'stepRank' | 'subjectOverride' | 'bodyOverride'>;
  step: Pick<ReminderStep, 'subject' | 'body'>;
  invoice: Pick<Invoice, 'number' | 'amountCents' | 'issueDate' | 'dueDate' | 'stopToken'>;
  client: Pick<Client, 'name'>;
  settings: Settings;
  appUrl: string;
  now: Date;
}

export function renderForReminder(input: RenderableReminder): RenderedEmail {
  const dueDate = dbDateToIso(input.invoice.dueDate);
  return renderReminderEmail({
    subjectTemplate: input.reminder.subjectOverride ?? input.step.subject,
    bodyTemplate: input.reminder.bodyOverride ?? input.step.body,
    stepRank: input.reminder.stepRank,
    legalNoticeText: input.settings.legalNoticeText,
    context: {
      clientName: input.client.name,
      invoiceNumber: input.invoice.number,
      amountCents: input.invoice.amountCents,
      issueDate: dbDateToIso(input.invoice.issueDate),
      dueDate,
      daysLate: Math.max(0, daysBetween(dueDate, todayIn(input.now))),
      stopUrl: stopPageUrl(input.appUrl, input.invoice.stopToken),
      sender: senderFromSettings(input.settings),
    },
  });
}
