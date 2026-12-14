import { hourOfDay } from '../lib/time';

// Muted colours of the sky through a day, by local hour.
const SKY: [hour: number, color: string][] = [
  [0, '#1f323e'],
  [4.5, '#223643'],
  [6, '#5b5566'],
  [7, '#a9836f'],
  [8.5, '#7a9ca6'],
  [12, '#8fb3bb'],
  [16, '#7d9fa8'],
  [17.8, '#b98a63'],
  [19, '#6a5566'],
  [20.5, '#283c49'],
  [24, '#1f323e'],
];

function mix(a: string, b: string, t: number): string {
  const channel = (hex: string, i: number): number => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const rgb = [0, 1, 2].map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t));
  return `rgb(${rgb.join(' ')})`;
}

function skyAt(hour: number): string {
  const index = SKY.findIndex(([h]) => h > hour);
  const next = SKY[index];
  const last = SKY[index - 1];
  if (!next || !last) return '#1f323e';
  return mix(last[1], next[1], (hour - last[0]) / (next[0] - last[0]));
}

/** How many hours ahead of the parent's clock this time zone is. */
export function hoursAhead(timeZone: string, parentZone: string, at: Date): number {
  const difference = hourOfDay(at, timeZone) - hourOfDay(at, parentZone);
  return ((difference + 36) % 24) - 12;
}

/** The sky over one person, drawn along the parent's day from midnight to midnight. */
export function skyGradient(ahead: number): string {
  const stops = Array.from({ length: 49 }, (_, i) => {
    const hour = i / 2;
    return `${skyAt((hour + ahead + 48) % 24)} ${(hour / 24) * 100}%`;
  });
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}
