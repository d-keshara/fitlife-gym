// Calendar helpers. Everything is plain "YYYY-MM" / "YYYY-MM-DD" strings in
// Sri Lankan wall time, so comparisons are simple string compares.

import type { DateKey, Period, Stamp } from './types.ts';

const pad = (n: number) => String(n).padStart(2, '0');

export const TIME_ZONE = 'Asia/Colombo';

/** Current Colombo date and time, whatever the device's own time zone is. */
export function colomboNow(now = new Date()): { date: DateKey; time: string; stamp: Stamp } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now).map(p => [p.type, p.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${parts.hour}:${parts.minute}`;
  return { date, time, stamp: `${date}T${time}` };
}

export const periodOf = (date: DateKey): Period => date.slice(0, 7);

export function addMonths(period: Period, n: number): Period {
  const [y, m] = period.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
}

/** Inclusive list of periods from `from` to `to`. */
export function periodRange(from: Period, to: Period): Period[] {
  const out: Period[] = [];
  for (let p = from; p <= to; p = addMonths(p, 1)) out.push(p);
  return out;
}

export function daysInMonth(period: Period): number {
  const [y, m] = period.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function dueDateFor(period: Period, dueDay: number): DateKey {
  return `${period}-${pad(Math.min(dueDay, daysInMonth(period)))}`;
}

export function addDays(date: DateKey, n: number): DateKey {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: DateKey, to: DateKey): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export const weekday = (date: DateKey): number => new Date(`${date}T00:00:00Z`).getUTCDay();

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function monthLabel(period: Period, style: 'long' | 'short' = 'long'): string {
  const name = MONTHS[Number(period.slice(5, 7)) - 1] ?? period;
  return style === 'long' ? name : name.slice(0, 3);
}
