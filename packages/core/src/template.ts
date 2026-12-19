import { formatFrenchDate, type IsoDate } from './dates';
import { formatEuros } from './money';
import { includesLegalNotice } from './reminder-plan';

export interface SenderInfo {
  name: string;
  email: string;
  address: string;
  phone?: string | null;
  siret?: string | null;
  paymentInstructions?: string | null;
}

export interface ReminderContext {
  clientName: string;
  invoiceNumber: string;
  amountCents: number;
  issueDate: IsoDate;
  dueDate: IsoDate;
  daysLate: number;
  stopUrl: string;
  sender: SenderInfo;
}

export const TEMPLATE_VARIABLES = [
  'client_name',
  'invoice_number',
  'amount',
  'issue_date',
  'due_date',
  'days_late',
  'sender_name',
  'sender_email',
  'sender_phone',
  'sender_address',
  'sender_siret',
  'payment_instructions',
] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

const PLACEHOLDER_RE = /\{\{\s*([a-z_]+)\s*\}\}/g;

export const DEFAULT_LEGAL_NOTICE =
  "En application de l'article L441-10 du Code de commerce, tout retard de paiement rend exigibles, " +
  'de plein droit, des pénalités de retard calculées au taux directeur de la Banque centrale européenne ' +
  "majoré de 10 points, ainsi qu'une indemnité forfaitaire pour frais de recouvrement de 40 € " +
  '(article D441-5 du Code de commerce).';

const FIXED_INDEMNITY_SENTENCE =
  'Une indemnité forfaitaire pour frais de recouvrement de 40 € est due (article D441-5 du Code de commerce).';

export function findUnknownVariables(template: string): string[] {
  const unknown = new Set<string>();
  for (const m of template.matchAll(PLACEHOLDER_RE)) {
    const name = m[1] ?? '';
    if (!(TEMPLATE_VARIABLES as readonly string[]).includes(name)) unknown.add(name);
  }
  return [...unknown];
}

export function buildVariables(ctx: ReminderContext): Record<TemplateVariable, string> {
  return {
    client_name: ctx.clientName,
    invoice_number: ctx.invoiceNumber,
    amount: formatEuros(ctx.amountCents),
    issue_date: formatFrenchDate(ctx.issueDate),
    due_date: formatFrenchDate(ctx.dueDate),
    days_late: String(ctx.daysLate),
    sender_name: ctx.sender.name,
    sender_email: ctx.sender.email,
    sender_phone: ctx.sender.phone ?? '',
    sender_address: ctx.sender.address,
    sender_siret: ctx.sender.siret ?? '',
    payment_instructions: ctx.sender.paymentInstructions ?? '',
  };
}

export function renderTemplate(template: string, vars: Record<string, string>): string {
  const out = template.replace(PLACEHOLDER_RE, (whole, name: string) => vars[name] ?? whole);
  // Une variable vide (ex. pas d'instructions de paiement) ne doit pas laisser de grands trous.
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Le texte des pénalités est configurable, mais l'indemnité forfaitaire de 40 € est obligatoire :
 * si l'utilisateur l'a retirée de son texte, on rajoute une phrase fixe.
 */
export function buildLegalNotice(configuredText: string | null | undefined): string {
  const text = (configuredText ?? '').trim() || DEFAULT_LEGAL_NOTICE;
  const mentions40 = /\b40(?:[.,]00)?\s*(?:€|euros?\b)/i.test(text);
  return mentions40 ? text : `${text}\n${FIXED_INDEMNITY_SENTENCE}`;
}

export interface RenderInput {
  subjectTemplate: string;
  bodyTemplate: string;
  stepRank: number;
  legalNoticeText: string | null | undefined;
  context: ReminderContext;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function paragraphsToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 16px">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/**
 * Construit l'email final. Quel que soit le modèle saisi, on ajoute toujours :
 * le récapitulatif (numéro, montant, échéance), les coordonnées de l'émetteur,
 * les mentions légales à partir du 2e palier et le lien d'arrêt des relances.
 */
export function renderReminderEmail(input: RenderInput): RenderedEmail {
  const { context: ctx } = input;
  const vars = buildVariables(ctx);
  const subject = renderTemplate(input.subjectTemplate, vars).replace(/\s+/g, ' ');
  const body = renderTemplate(input.bodyTemplate, vars);

  const summaryLines = [
    `Facture n° ${ctx.invoiceNumber}`,
    `Montant TTC : ${vars.amount}`,
    `Date d'échéance : ${vars.due_date}`,
  ];
  const senderLines = [
    ctx.sender.name,
    ctx.sender.address,
    [ctx.sender.email, ctx.sender.phone].filter(Boolean).join(' · '),
    ctx.sender.siret ? `SIRET : ${ctx.sender.siret}` : '',
  ].filter((l) => l.trim().length > 0);
  const legal = includesLegalNotice(input.stepRank) ? buildLegalNotice(input.legalNoticeText) : null;
  const stopSentence =
    'Facture déjà réglée ou contestée ? Vous pouvez arrêter les relances pour cette facture :';

  const text = [
    body,
    '—',
    summaryLines.join('\n'),
    legal,
    senderLines.join('\n'),
    `${stopSentence} ${ctx.stopUrl}`,
  ]
    .filter((block): block is string => Boolean(block))
    .join('\n\n');

  const html = `<!doctype html><html lang="fr"><body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;margin:0;padding:24px">
<div style="max-width:600px;margin:0 auto">
${paragraphsToHtml(body)}
<table role="presentation" style="border-collapse:collapse;margin:24px 0;width:100%;background:#f3f4f6;border-radius:6px">
<tr><td style="padding:12px 16px">${summaryLines.map(escapeHtml).join('<br>')}</td></tr>
</table>
${legal ? `<p style="margin:0 0 16px;font-size:13px;color:#4b5563">${escapeHtml(legal).replace(/\n/g, '<br>')}</p>` : ''}
<p style="margin:0 0 16px;font-size:13px;color:#4b5563">${senderLines.map(escapeHtml).join('<br>')}</p>
<p style="margin:24px 0 0;font-size:12px;color:#6b7280">${escapeHtml(stopSentence)} <a href="${escapeHtml(ctx.stopUrl)}" style="color:#6b7280">arrêter les relances</a>.</p>
</div></body></html>`;

  return { subject, text, html };
}

const REQUIRED_SENDER_FIELDS: { key: keyof SenderInfo; label: string }[] = [
  { key: 'name', label: 'nom ou raison sociale' },
  { key: 'email', label: 'email de contact' },
  { key: 'address', label: 'adresse postale' },
];

/** Les coordonnées de l'émetteur sont obligatoires dans chaque email : sans elles, aucun envoi. */
export function missingSenderFields(sender: Partial<SenderInfo>): string[] {
  return REQUIRED_SENDER_FIELDS.filter(({ key }) => !String(sender[key] ?? '').trim()).map(({ label }) => label);
}
