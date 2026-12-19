import { parse } from 'csv-parse/sync';
import { daysBetween, isValidIsoDate, type IsoDate } from './dates';
import { parseAmountToCents } from './money';

export const MAX_CSV_ROWS = 5000;

export type CsvField = 'number' | 'clientName' | 'clientEmail' | 'amount' | 'issueDate' | 'dueDate' | 'paid';

/**
 * Hypothèse sur le format : une ligne d'en-tête est obligatoire. Les noms de colonnes sont
 * comparés sans accents, casse ni ponctuation, avec quelques alias courants.
 */
const HEADER_ALIASES: Record<CsvField, string[]> = {
  number: ['numero', 'numero_facture', 'n_facture', 'no_facture', 'num_facture', 'facture', 'invoice_number', 'number'],
  clientName: ['client', 'nom_client', 'client_nom', 'raison_sociale', 'client_name'],
  clientEmail: ['email_client', 'email', 'e_mail', 'mail', 'courriel', 'mail_client', 'client_email'],
  amount: ['montant_ttc', 'montant', 'total_ttc', 'ttc', 'amount'],
  issueDate: ['date_emission', 'date_d_emission', 'emission', 'date_facture', 'issue_date'],
  dueDate: ['date_echeance', 'date_d_echeance', 'echeance', 'due_date'],
  paid: ['paye', 'payee', 'statut_paye', 'statut_payee', 'reglee', 'regle', 'paid'],
};

export const FIELD_LABELS: Record<CsvField, string> = {
  number: 'numéro',
  clientName: 'client',
  clientEmail: 'email client',
  amount: 'montant TTC',
  issueDate: "date d'émission",
  dueDate: "date d'échéance",
  paid: 'payé (oui/non)',
};

export interface CsvInvoiceRow {
  line: number;
  number: string;
  clientName: string;
  clientEmail: string;
  amountCents: number;
  issueDate: IsoDate;
  dueDate: IsoDate;
  paid: boolean;
}

export interface CsvRowError {
  line: number;
  field?: CsvField;
  message: string;
}

export interface CsvParseResult {
  rows: CsvInvoiceRow[];
  errors: CsvRowError[];
  missingColumns: CsvField[];
  delimiter: ';' | ',' | '\t';
}

/**
 * Hypothèse sur l'encodage : UTF-8 (avec ou sans BOM). Excel sous Windows exporte souvent
 * en Windows-1252 : si le fichier n'est pas de l'UTF-8 valide, on le relit dans cet encodage.
 */
export function decodeCsvBuffer(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export function normalizeHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[°º]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function detectDelimiter(content: string): ';' | ',' | '\t' {
  const firstLine = content.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';
  const counts = { ';': 0, ',': 0, '\t': 0 } as Record<';' | ',' | '\t', number>;
  let inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch in counts) counts[ch as ';' | ',' | '\t'] += 1;
  }
  // Les exports Excel français utilisent « ; » ; à égalité on privilégie donc le point-virgule.
  if (counts[';'] >= counts[','] && counts[';'] >= counts['\t'] && counts[';'] > 0) return ';';
  return counts['\t'] > counts[','] ? '\t' : ',';
}

/** Accepte JJ/MM/AAAA (ou avec « - » / « . ») et AAAA-MM-JJ. Renvoie null si invalide. */
export function parseFrenchDate(raw: string): IsoDate | null {
  const value = raw.trim();
  let iso: string | null = null;
  const fr = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  if (fr) iso = `${fr[3]}-${fr[2]!.padStart(2, '0')}-${fr[1]!.padStart(2, '0')}`;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(value);
  if (isoMatch) iso = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  return iso && isValidIsoDate(iso) ? iso : null;
}

/** Hypothèse : une cellule « payé » vide signifie « non payé ». */
export function parsePaidFlag(raw: string): boolean | null {
  const v = normalizeHeader(raw);
  if (['', 'non', 'n', 'no', 'false', 'faux', '0', 'impaye', 'impayee', 'non_paye', 'non_payee', 'a_payer'].includes(v)) {
    return false;
  }
  if (['oui', 'o', 'yes', 'y', 'true', 'vrai', '1', 'x', 'paye', 'payee', 'regle', 'reglee'].includes(v)) return true;
  return null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseInvoiceCsv(content: string): CsvParseResult {
  const delimiter = detectDelimiter(content);
  const errors: CsvRowError[] = [];
  let records: { info: { lines: number }; record: string[] }[];
  try {
    records = parse(content, {
      delimiter,
      bom: true,
      info: true,
      trim: true,
      skip_empty_lines: true,
      relax_column_count: true,
      relax_quotes: true,
    }) as unknown as { info: { lines: number }; record: string[] }[];
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { rows: [], errors: [{ line: 0, message: `Fichier CSV illisible : ${message}` }], missingColumns: [], delimiter };
  }

  const [header, ...dataRecords] = records;
  if (!header) {
    return { rows: [], errors: [{ line: 0, message: 'Le fichier est vide.' }], missingColumns: [], delimiter };
  }

  const columnIndex = {} as Record<CsvField, number>;
  const normalized = header.record.map(normalizeHeader);
  const missingColumns: CsvField[] = [];
  for (const field of Object.keys(HEADER_ALIASES) as CsvField[]) {
    const idx = normalized.findIndex((h) => HEADER_ALIASES[field].includes(h));
    if (idx === -1) missingColumns.push(field);
    else columnIndex[field] = idx;
  }
  if (missingColumns.length > 0) {
    return {
      rows: [],
      errors: [
        {
          line: header.info.lines,
          message: `Colonnes manquantes : ${missingColumns.map((f) => FIELD_LABELS[f]).join(', ')}.`,
        },
      ],
      missingColumns,
      delimiter,
    };
  }

  if (dataRecords.length > MAX_CSV_ROWS) {
    return {
      rows: [],
      errors: [{ line: 0, message: `Le fichier dépasse ${MAX_CSV_ROWS} lignes : découpez-le en plusieurs imports.` }],
      missingColumns: [],
      delimiter,
    };
  }

  const rows: CsvInvoiceRow[] = [];
  const seenNumbers = new Map<string, number>();

  for (const { info, record } of dataRecords) {
    const line = info.lines;
    const cell = (field: CsvField) => (record[columnIndex[field]] ?? '').trim();
    const rowErrors: CsvRowError[] = [];
    const fail = (field: CsvField, message: string) => rowErrors.push({ line, field, message });

    const number = cell('number');
    if (!number) fail('number', 'Numéro de facture manquant.');
    else if (number.length > 64) fail('number', 'Numéro de facture trop long (64 caractères max).');

    const clientName = cell('clientName');
    if (!clientName) fail('clientName', 'Nom du client manquant.');

    const clientEmail = cell('clientEmail').toLowerCase();
    if (!EMAIL_RE.test(clientEmail)) fail('clientEmail', `Email client invalide : « ${cell('clientEmail')} ».`);

    const amountCents = parseAmountToCents(cell('amount'));
    if (amountCents === null) fail('amount', `Montant invalide : « ${cell('amount')} » (attendu par ex. 1 234,56).`);

    const issueDate = parseFrenchDate(cell('issueDate'));
    if (!issueDate) fail('issueDate', `Date d'émission invalide : « ${cell('issueDate')} » (attendu JJ/MM/AAAA).`);

    const dueDate = parseFrenchDate(cell('dueDate'));
    if (!dueDate) fail('dueDate', `Date d'échéance invalide : « ${cell('dueDate')} » (attendu JJ/MM/AAAA).`);

    if (issueDate && dueDate && daysBetween(issueDate, dueDate) < 0) {
      fail('dueDate', "La date d'échéance est antérieure à la date d'émission.");
    }

    const paid = parsePaidFlag(cell('paid'));
    if (paid === null) fail('paid', `Valeur « payé » non reconnue : « ${cell('paid')} » (attendu oui ou non).`);

    if (number) {
      const firstLine = seenNumbers.get(number);
      if (firstLine !== undefined) fail('number', `Numéro ${number} déjà présent ligne ${firstLine}.`);
      else seenNumbers.set(number, line);
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      continue;
    }
    rows.push({
      line,
      number,
      clientName,
      clientEmail,
      amountCents: amountCents as number,
      issueDate: issueDate as IsoDate,
      dueDate: dueDate as IsoDate,
      paid: paid as boolean,
    });
  }

  return { rows, errors, missingColumns: [], delimiter };
}
