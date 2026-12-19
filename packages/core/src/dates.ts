/**
 * Toute la logique métier raisonne en heure de Paris : un retard « de 1 jour »
 * commence à minuit heure française, pas à minuit UTC.
 */
export const BUSINESS_TIMEZONE = 'Europe/Paris';

/** Date calendaire sans heure, au format YYYY-MM-DD. */
export type IsoDate = string;

const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoDate(value: string): boolean {
  const m = ISO_DATE_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function isoToUtcMs(value: IsoDate): number {
  const m = ISO_DATE_RE.exec(value);
  if (!m || !isValidIsoDate(value)) throw new Error(`Date invalide : ${value}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Nombre de jours calendaires de `from` à `to` (négatif si `to` est avant `from`). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((isoToUtcMs(to) - isoToUtcMs(from)) / DAY_MS);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return new Date(isoToUtcMs(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = dimanche … 6 = samedi. */
export function weekdayOf(date: IsoDate): number {
  return new Date(isoToUtcMs(date)).getUTCDay();
}

/** Les colonnes Prisma `@db.Date` sont lues comme des Date à minuit UTC. */
export function dbDateToIso(d: Date): IsoDate {
  return d.toISOString().slice(0, 10);
}

export function isoToDbDate(iso: IsoDate): Date {
  return new Date(isoToUtcMs(iso));
}

export function formatFrenchDate(iso: IsoDate): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = dimanche … 6 = samedi */
  weekday: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function getZonedParts(instant: Date, timeZone = BUSINESS_TIMEZONE): ZonedParts {
  const parts: Record<string, string> = {};
  for (const p of formatterFor(timeZone).formatToParts(instant)) parts[p.type] = p.value;
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  return {
    year,
    month,
    day,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

/** Date du jour (calendrier local) pour un instant donné. */
export function todayIn(instant: Date, timeZone = BUSINESS_TIMEZONE): IsoDate {
  const p = getZonedParts(instant, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function offsetMs(instant: Date, timeZone: string): number {
  const p = getZonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Convertit une heure locale (ex. 08:00 à Paris) en instant UTC, changements d'heure compris. */
export function zonedTimeToUtc(date: IsoDate, hour: number, minute: number, timeZone = BUSINESS_TIMEZONE): Date {
  const naive = isoToUtcMs(date) + hour * 3_600_000 + minute * 60_000;
  const firstGuess = naive - offsetMs(new Date(naive), timeZone);
  const secondOffset = offsetMs(new Date(firstGuess), timeZone);
  return new Date(naive - secondOffset);
}

/** Bornes [début, fin[ du mois calendaire local contenant `instant`, en instants UTC. */
export function monthBounds(instant: Date, timeZone = BUSINESS_TIMEZONE): { start: Date; end: Date } {
  const p = getZonedParts(instant, timeZone);
  const first = `${p.year}-${String(p.month).padStart(2, '0')}-01`;
  const nextYear = p.month === 12 ? p.year + 1 : p.year;
  const nextMonth = p.month === 12 ? 1 : p.month + 1;
  const nextFirst = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
  return { start: zonedTimeToUtc(first, 0, 0, timeZone), end: zonedTimeToUtc(nextFirst, 0, 0, timeZone) };
}
