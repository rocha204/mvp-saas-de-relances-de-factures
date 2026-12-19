import { addDays, BUSINESS_TIMEZONE, getZonedParts, todayIn, weekdayOf, zonedTimeToUtc } from './dates';

/** Envois autorisés de 8h00 à 19h59 (heure de Paris), du lundi au samedi. */
export const SENDING_WINDOW = {
  startHour: 8,
  endHour: 20,
  closedWeekdays: [0] as readonly number[], // 0 = dimanche
};

export function isWithinSendingWindow(instant: Date, timeZone = BUSINESS_TIMEZONE): boolean {
  const p = getZonedParts(instant, timeZone);
  if (SENDING_WINDOW.closedWeekdays.includes(p.weekday)) return false;
  return p.hour >= SENDING_WINDOW.startHour && p.hour < SENDING_WINDOW.endHour;
}

/** Renvoie `instant` s'il est dans le créneau autorisé, sinon l'ouverture du prochain créneau. */
export function nextSendingTime(instant: Date, timeZone = BUSINESS_TIMEZONE): Date {
  if (isWithinSendingWindow(instant, timeZone)) return instant;
  const p = getZonedParts(instant, timeZone);
  const today = todayIn(instant, timeZone);
  let day = p.hour < SENDING_WINDOW.startHour ? today : addDays(today, 1);
  while (SENDING_WINDOW.closedWeekdays.includes(weekdayOf(day))) day = addDays(day, 1);
  return zonedTimeToUtc(day, SENDING_WINDOW.startHour, 0, timeZone);
}
