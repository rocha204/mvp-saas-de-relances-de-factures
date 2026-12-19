import { describe, expect, it } from 'vitest';
import { formatEuros, parseAmountToCents } from '../src/money';

describe('parseAmountToCents', () => {
  it.each([
    ['1234,56', 123456],
    ['1 234,56 €', 123456],
    ['1\u202f234,56\u00a0€', 123456],
    ['1.234,56', 123456],
    ['1,234.56', 123456],
    ['1234.5', 123450],
    ['1234', 123400],
    ['1.234.567,89', 123456789],
    ['1 234 567', 123456700],
    ['0,99', 99],
    ['1500 EUR', 150000],
  ])('lit « %s » comme %i centimes', (raw, cents) => {
    expect(parseAmountToCents(raw)).toBe(cents);
  });

  it.each(['', 'abc', '-12', '0', '0,00', '12,345', '1.234', '12,3,4', '1,2.3,4', '12.345,6.7'])('refuse « %s »', (raw) => {
    expect(parseAmountToCents(raw)).toBeNull();
  });
});

describe('formatEuros', () => {
  it('formate à la française', () => {
    expect(formatEuros(123456).replace(/\s/g, ' ')).toBe('1 234,56 €');
  });
});
