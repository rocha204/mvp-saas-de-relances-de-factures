const euroFormatter = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

export function formatEuros(cents: number): string {
  return euroFormatter.format(cents / 100);
}

/**
 * Convertit un montant saisi « à la française » en centimes, sans passer par un flottant.
 * Formats acceptés : « 1234,56 », « 1 234,56 € », « 1.234,56 », « 1234.56 », « 1,234.56 ».
 * Hypothèse : avec un seul séparateur, la virgule comme le point sont des séparateurs décimaux ;
 * « 1.234 » ou « 1,234 » (3 chiffres après un séparateur unique) est refusé car ambigu.
 * Renvoie null si le montant est illisible, nul ou négatif.
 */
export function parseAmountToCents(raw: string): number | null {
  const cleaned = raw.replace(/[\s\u00a0\u202f€]/g, '').replace(/EUR$/i, '');
  if (!/^\d[\d.,]*$/.test(cleaned)) return null;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let integerPart: string;
  let decimalPart = '';

  if (lastComma >= 0 && lastDot >= 0) {
    // Les deux séparateurs sont présents : le dernier est le séparateur décimal.
    const decimalSep = lastComma > lastDot ? ',' : '.';
    const thousandSep = decimalSep === ',' ? '.' : ',';
    const idx = cleaned.lastIndexOf(decimalSep);
    const int = cleaned.slice(0, idx);
    decimalPart = cleaned.slice(idx + 1);
    if (int.includes(decimalSep)) return null;
    const groups = int.split(thousandSep);
    const head = groups[0] ?? '';
    if (head.length < 1 || head.length > 3 || groups.slice(1).some((g) => g.length !== 3)) return null;
    integerPart = groups.join('');
  } else {
    const sep = lastComma >= 0 ? ',' : lastDot >= 0 ? '.' : null;
    if (sep === null) {
      integerPart = cleaned;
    } else {
      const pieces = cleaned.split(sep);
      if (pieces.length === 2) {
        integerPart = pieces[0] ?? '';
        decimalPart = pieces[1] ?? '';
      } else {
        // Plusieurs occurrences du même séparateur : ce sont des séparateurs de milliers.
        if (!pieces.slice(1).every((p) => p.length === 3)) return null;
        integerPart = pieces.join('');
      }
    }
  }

  if (!/^\d+$/.test(integerPart) || !/^\d{0,2}$/.test(decimalPart)) return null;
  const cents = Number(integerPart) * 100 + Number(decimalPart.padEnd(2, '0') || '0');
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents;
}
