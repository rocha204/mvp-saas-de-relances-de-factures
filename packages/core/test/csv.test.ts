import { describe, expect, it } from 'vitest';
import { decodeCsvBuffer, detectDelimiter, normalizeHeader, parseFrenchDate, parseInvoiceCsv, parsePaidFlag } from '../src/csv';

const FRENCH_EXCEL = `\uFEFFN° facture;Client;Email client;Montant TTC;Date d'émission;Date d'échéance;Payé
F-001;Atelier Dupont;Compta@Dupont.fr;1 234,56;01/11/2026;01/12/2026;non
F-002;"Boulangerie Martin; Fils";martin@example.fr;450;15/11/2026;15/12/2026;oui
`;

describe('parseInvoiceCsv', () => {
  it('lit un export Excel français (point-virgule, BOM, en-têtes accentués)', () => {
    const result = parseInvoiceCsv(FRENCH_EXCEL);
    expect(result.errors).toEqual([]);
    expect(result.delimiter).toBe(';');
    expect(result.rows).toEqual([
      {
        line: 2,
        number: 'F-001',
        clientName: 'Atelier Dupont',
        clientEmail: 'compta@dupont.fr',
        amountCents: 123456,
        issueDate: '2026-11-01',
        dueDate: '2026-12-01',
        paid: false,
      },
      {
        line: 3,
        number: 'F-002',
        clientName: 'Boulangerie Martin; Fils',
        clientEmail: 'martin@example.fr',
        amountCents: 45000,
        issueDate: '2026-11-15',
        dueDate: '2026-12-15',
        paid: true,
      },
    ]);
  });

  it('lit un CSV à virgules avec des dates ISO', () => {
    const csv = 'numero,client,email_client,montant_ttc,date_emission,date_echeance,paye\nA1,ACME,a@acme.io,"1,234.50",2026-10-01,2026-10-31,\n';
    const result = parseInvoiceCsv(csv);
    expect(result.errors).toEqual([]);
    expect(result.rows[0]).toMatchObject({ amountCents: 123450, dueDate: '2026-10-31', paid: false });
  });

  it('signale les colonnes manquantes', () => {
    const result = parseInvoiceCsv('numero;client;montant\nF1;A;10\n');
    expect(result.rows).toEqual([]);
    expect(result.missingColumns).toEqual(['clientEmail', 'issueDate', 'dueDate', 'paid']);
    expect(result.errors[0]?.message).toMatch(/Colonnes manquantes/);
  });

  it('garde les lignes valides et décrit les erreurs ligne par ligne', () => {
    const csv = `numero;client;email;montant;emission;echeance;paye
F1;A;a@a.fr;100;01/11/2026;01/12/2026;non
F2;B;pas-un-email;abc;31/02/2026;01/12/2026;peut-être
F3;C;c@c.fr;100;10/12/2026;01/12/2026;non
F1;D;d@d.fr;100;01/11/2026;01/12/2026;non
`;
    const result = parseInvoiceCsv(csv);
    expect(result.rows.map((r) => r.number)).toEqual(['F1']);
    const byLine = (line: number) => result.errors.filter((e) => e.line === line).map((e) => e.field);
    expect(byLine(3)).toEqual(['clientEmail', 'amount', 'issueDate', 'paid']);
    expect(byLine(4)).toEqual(['dueDate']);
    expect(byLine(5)).toEqual(['number']);
  });

  it('refuse un fichier vide', () => {
    expect(parseInvoiceCsv('').errors[0]?.message).toBe('Le fichier est vide.');
  });
});

describe('helpers CSV', () => {
  it('normalise les en-têtes', () => {
    expect(normalizeHeader('N° facture')).toBe('n_facture');
    expect(normalizeHeader("Date d'échéance")).toBe('date_d_echeance');
    expect(normalizeHeader(' Montant TTC ')).toBe('montant_ttc');
    expect(normalizeHeader('Payé')).toBe('paye');
  });

  it('détecte le séparateur', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',');
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
    expect(detectDelimiter('"a;b",c,d')).toBe(',');
  });

  it('lit les dates françaises et ISO, et refuse les dates impossibles', () => {
    expect(parseFrenchDate('1/2/2026')).toBe('2026-02-01');
    expect(parseFrenchDate('01.02.2026')).toBe('2026-02-01');
    expect(parseFrenchDate('2026-02-01')).toBe('2026-02-01');
    expect(parseFrenchDate('2026-02-01T00:00:00')).toBe('2026-02-01');
    expect(parseFrenchDate('31/04/2026')).toBeNull();
    expect(parseFrenchDate('01/02/26')).toBeNull();
  });

  it('lit le statut payé', () => {
    expect(parsePaidFlag('Oui')).toBe(true);
    expect(parsePaidFlag('payée')).toBe(true);
    expect(parsePaidFlag('NON')).toBe(false);
    expect(parsePaidFlag('')).toBe(false);
    expect(parsePaidFlag('Impayé')).toBe(false);
    expect(parsePaidFlag('bof')).toBeNull();
  });

  it('décode un fichier Windows-1252', () => {
    const latin1 = Uint8Array.from([0x53, 0x6f, 0x63, 0x69, 0xe9, 0x74, 0xe9]); // « Société »
    expect(decodeCsvBuffer(latin1)).toBe('Société');
    expect(decodeCsvBuffer(new TextEncoder().encode('Société'))).toBe('Société');
  });
});
