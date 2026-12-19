import type { Hours } from './types.js';

const formats = new Map<string, Intl.DateTimeFormat>();

function formatFor(timeZone: string): Intl.DateTimeFormat {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formats.set(timeZone, format);
  }
  return format;
}

export const toMinutes = (time: string): number => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

/** The calendar date, weekday and time on a clock in that time zone. */
export function localNow(timeZone: string, at: Date): { date: string; day: number; minutes: number; time: string } {
  const parts = formatFor(timeZone).formatToParts(at);
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  const date = `${part('year')}-${part('month')}-${part('day')}`;
  const time = `${part('hour')}:${part('minute')}`;
  return { date, day: new Date(`${date}T00:00:00Z`).getUTCDay(), minutes: toMinutes(time), time };
}

/** The moment a clock in that time zone shows this time, `addDays` after this date. */
export function instantOf(timeZone: string, date: string, time: string, addDays = 0): Date {
  const wanted = Date.parse(`${date}T${time}:00Z`) + addDays * 86_400_000;
  let guess = wanted;
  // Twice, because the first correction can cross a clock change.
  for (let i = 0; i < 2; i++) {
    const shown = localNow(timeZone, new Date(guess));
    guess += wanted - Date.parse(`${shown.date}T${shown.time}:00Z`);
  }
  return new Date(guess);
}

export function isFree(hours: Hours | null, timeZone: string, at: Date): boolean {
  if (!hours) return true;
  const { day, minutes } = localNow(timeZone, at);
  const from = toMinutes(hours.from);
  const to = toMinutes(hours.to);
  if (from < to) return hours.days.includes(day) && minutes >= from && minutes < to;
  // Runs over midnight: the early morning belongs to the day before.
  return (hours.days.includes(day) && minutes >= from) || (hours.days.includes((day + 6) % 7) && minutes < to);
}

/** The next moment their hours start, or null if they have none. */
export function freeFrom(hours: Hours | null, timeZone: string, at: Date): Date | null {
  if (isFree(hours, timeZone, at)) return at;
  if (!hours) return at;
  const { date, day } = localNow(timeZone, at);
  for (let ahead = 0; ahead <= 7; ahead++) {
    if (!hours.days.includes((day + ahead) % 7)) continue;
    const start = instantOf(timeZone, date, hours.from, ahead);
    if (start > at) return start;
  }
  return null;
}

export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
