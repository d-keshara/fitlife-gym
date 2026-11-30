// Bits both public pages share: the live "open now" strip and small helpers.

import { colomboNow, weekday } from '@demo/engine-membership';
import { clock, minutes, nextOpening, windowAt, type TimeWindow } from '@demo/engine-gym';
import type { GymDoc } from '@demo/data';

export const $ = (id: string) => document.getElementById(id)!;
export const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAY3 = DAY.map(d => d.slice(0, 3));

/** "9 am", "9:30 am": shorter than the engine's clock() for public copy. */
export const short = (hhmm: string) => clock(hhmm).replace(':00', '');
export const range = (w: TimeWindow) => `${short(w.start)} – ${short(w.end)}`;
export const initials = (n: string) => n.split(' ').map(w => w[0]).slice(0, 2).join('');
export const lkr = (cents: number) => Math.round(cents / 100).toLocaleString('en-LK');

/** Fills the dark top strip: open or closed, when it closes or opens, and whether ladies-only hours are on. */
export function openStrip(doc: GymDoc) {
  const { date, time } = colomboNow();
  const s = doc.settings;
  const open = windowAt(s.open, date, time);
  const ladies = windowAt(s.ladiesOnly, date, time);
  const dot = $('open-now');
  dot.classList.toggle('shut', !open);
  dot.lastChild!.textContent = open ? 'Open now' : 'Closed now';
  if (open) {
    $('open-next').innerHTML = `Closes <b>${short(open.end)}</b>`;
  } else {
    const next = nextOpening(s.open, date, time);
    const when = !next ? '' : next.date === date ? 'today' : weekday(next.date) === (weekday(date) + 1) % 7 ? 'tomorrow' : DAY[weekday(next.date)];
    $('open-next').innerHTML = next ? `Opens <b>${when} ${short(next.start)}</b>` : '';
  }
  const line = document.getElementById('ladies-line');
  if (line) {
    const today = s.ladiesOnly.filter(w => w.days.includes(weekday(date)));
    line.innerHTML = ladies
      ? `<b>Ladies-only now</b> until ${short(ladies.end)}`
      : today.length
        ? `Ladies-only today ${today.map(w => `<b>${range(w)}</b>`).join(' and ')}`
        : 'No ladies-only hours today';
  }
  return { date, time, open, minutesNow: minutes(time) };
}
