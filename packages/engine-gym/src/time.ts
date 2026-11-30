import { addDays, weekday } from '@demo/engine-membership';
import type { DateKey, Stamp, TimeWindow } from './types.ts';

const pad = (n: number) => String(n).padStart(2, '0');

export const minutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return h * 60 + m;
};

export const splitStamp = (at: Stamp): { date: DateKey; time: string } => ({ date: at.slice(0, 10), time: at.slice(11, 16) });

/** Adds calendar months to a date, clamping to the end of shorter months (Jan 31 + 1 = Feb 28). */
export function addMonthsToDate(date: DateKey, n: number): DateKey {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const idx = y * 12 + (m - 1) + n;
  const ty = Math.floor(idx / 12);
  const tm = (idx % 12) + 1;
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return `${ty}-${pad(tm)}-${pad(Math.min(d, last))}`;
}

/**
 * Last day of a term that starts on `startsOn` and lasts `months`: Jan 15 + 1 month -> Feb 14.
 * When the same day doesn't exist in the target month (Nov 29 + 3 -> no Feb 29), the term runs to
 * the end of that month instead of losing a day.
 */
export function termEndDate(startsOn: DateKey, months: number): DateKey {
  const same = addMonthsToDate(startsOn, months);
  return same.slice(8) < startsOn.slice(8) ? same : addDays(same, -1);
}

export const inWindow = (w: TimeWindow, date: DateKey, time: string): boolean =>
  w.days.includes(weekday(date)) && minutes(time) >= minutes(w.start) && minutes(time) < minutes(w.end);

export const inAnyWindow = (ws: TimeWindow[], date: DateKey, time: string): boolean => ws.some(w => inWindow(w, date, time));

/** The window (if any) that contains the time, so messages can say when it ends. */
export const windowAt = (ws: TimeWindow[], date: DateKey, time: string): TimeWindow | undefined =>
  ws.find(w => inWindow(w, date, time));

/** "9:30 am", "4:00 pm" */
export function clock(hhmm: string): string {
  const t = minutes(hhmm);
  const h = Math.floor(t / 60) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(t % 60)} ${h < 12 ? 'am' : 'pm'}`;
}

/** Next opening time later today or on a following day. */
export function nextOpening(open: TimeWindow[], date: DateKey, time: string): { date: DateKey; start: string } | undefined {
  for (let i = 0; i < 8; i++) {
    const d = addDays(date, i);
    const starts = open
      .filter(w => w.days.includes(weekday(d)))
      .map(w => w.start)
      .filter(s => i > 0 || minutes(s) > minutes(time))
      .sort((a, b) => minutes(a) - minutes(b));
    if (starts[0]) return { date: d, start: starts[0] };
  }
  return undefined;
}
