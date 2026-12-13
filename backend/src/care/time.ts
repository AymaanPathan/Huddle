const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

export function localTime(timeZone: string, at: Date): { minutes: number; isWeekend: boolean; text: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  const text = `${part('hour')}:${part('minute')}`;
  return { minutes: toMinutes(text), isWeekend: !WEEKDAYS.includes(part('weekday')), text };
}

/** True if the local time is inside from–to. Handles ranges over midnight (23:00–07:00). */
export function isWithin(range: { from: string; to: string }, timeZone: string, at: Date): boolean {
  const now = localTime(timeZone, at).minutes;
  const from = toMinutes(range.from);
  const to = toMinutes(range.to);
  return from <= to ? now >= from && now < to : now >= from || now < to;
}

function toMinutes(time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return hours * 60 + minutes;
}
