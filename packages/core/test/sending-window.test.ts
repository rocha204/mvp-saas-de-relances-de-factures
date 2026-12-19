import { describe, expect, it } from 'vitest';
import { isWithinSendingWindow, nextSendingTime } from '../src/sending-window';
import { monthBounds, todayIn, zonedTimeToUtc } from '../src/dates';

// En hiver Paris = UTC+1, en été Paris = UTC+2.
describe('isWithinSendingWindow', () => {
  it('autorise un lundi à 10h', () => {
    expect(isWithinSendingWindow(new Date('2026-12-21T09:00:00Z'))).toBe(true);
  });

  it('refuse avant 8h et à partir de 20h', () => {
    expect(isWithinSendingWindow(new Date('2026-12-21T06:59:00Z'))).toBe(false); // 7h59
    expect(isWithinSendingWindow(new Date('2026-12-21T07:00:00Z'))).toBe(true); // 8h00
    expect(isWithinSendingWindow(new Date('2026-12-21T18:59:59Z'))).toBe(true); // 19h59
    expect(isWithinSendingWindow(new Date('2026-12-21T19:00:00Z'))).toBe(false); // 20h00
  });

  it('refuse le dimanche, même en journée', () => {
    expect(isWithinSendingWindow(new Date('2026-12-20T11:00:00Z'))).toBe(false);
  });

  it("autorise le samedi en journée", () => {
    expect(isWithinSendingWindow(new Date('2026-12-19T11:00:00Z'))).toBe(true);
  });

  it("tient compte de l'heure d'été", () => {
    expect(isWithinSendingWindow(new Date('2026-07-15T06:00:00Z'))).toBe(true); // 8h00 CEST
    expect(isWithinSendingWindow(new Date('2026-07-15T05:59:00Z'))).toBe(false); // 7h59 CEST
  });
});

describe('nextSendingTime', () => {
  it("renvoie l'instant tel quel s'il est autorisé", () => {
    const now = new Date('2026-12-21T09:00:00Z');
    expect(nextSendingTime(now)).toEqual(now);
  });

  it('reporte à 8h le jour même si on est avant 8h', () => {
    expect(nextSendingTime(new Date('2026-12-21T04:00:00Z')).toISOString()).toBe('2026-12-21T07:00:00.000Z');
  });

  it('reporte au lendemain 8h après 20h', () => {
    expect(nextSendingTime(new Date('2026-12-21T20:30:00Z')).toISOString()).toBe('2026-12-22T07:00:00.000Z');
  });

  it('saute le dimanche : samedi soir → lundi 8h', () => {
    expect(nextSendingTime(new Date('2026-12-19T21:00:00Z')).toISOString()).toBe('2026-12-21T07:00:00.000Z');
  });

  it('dimanche en journée → lundi 8h', () => {
    expect(nextSendingTime(new Date('2026-12-20T12:00:00Z')).toISOString()).toBe('2026-12-21T07:00:00.000Z');
  });

  it("gère le passage à l'heure d'été (dimanche 29 mars 2026)", () => {
    // Samedi 28/03 22h CET → lundi 30/03 8h CEST = 06:00 UTC
    expect(nextSendingTime(new Date('2026-03-28T21:00:00Z')).toISOString()).toBe('2026-03-30T06:00:00.000Z');
  });

  it("gère le passage à l'heure d'hiver (dimanche 25 octobre 2026)", () => {
    // Samedi 24/10 20h30 CEST → lundi 26/10 8h CET = 07:00 UTC
    expect(nextSendingTime(new Date('2026-10-24T18:30:00Z')).toISOString()).toBe('2026-10-26T07:00:00.000Z');
  });
});

describe('dates en heure de Paris', () => {
  it('calcule la date du jour à Paris, pas en UTC', () => {
    expect(todayIn(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(todayIn(new Date('2026-12-31T22:30:00Z'))).toBe('2026-12-31');
  });

  it('convertit une heure locale en UTC', () => {
    expect(zonedTimeToUtc('2026-07-01', 8, 0).toISOString()).toBe('2026-07-01T06:00:00.000Z');
    expect(zonedTimeToUtc('2026-12-01', 8, 0).toISOString()).toBe('2026-12-01T07:00:00.000Z');
  });

  it('calcule les bornes du mois en cours', () => {
    const { start, end } = monthBounds(new Date('2026-12-19T10:00:00Z'));
    expect(start.toISOString()).toBe('2026-11-30T23:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-31T23:00:00.000Z');
  });
});
