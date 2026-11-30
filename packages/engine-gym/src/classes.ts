// Group classes (Zumba, yoga, CrossFit): weekly slots, booking rules,
// cancellations and the no-show block.

import { addDays, daysBetween, weekday } from '@demo/engine-membership';
import { inAnyWindow, minutes, splitStamp } from './time.ts';
import type {
  ClassBooking, ClassSlot, DateKey, GymClass, GymSettings, Member, MembershipStatus, Plan, Stamp,
} from './types.ts';

export const slotOn = (cls: GymClass, date: DateKey): ClassSlot | undefined => cls.slots.find(s => s.day === weekday(date));

/** Dates the class runs on, from `from` for `days` days. */
export function classDates(cls: GymClass, from: DateKey, days: number): DateKey[] {
  const out: DateKey[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    if (slotOn(cls, d)) out.push(d);
  }
  return out;
}

export const activeBookings = (classId: string, date: DateKey, bookings: ClassBooking[]) =>
  bookings.filter(b => b.classId === classId && b.date === date && b.status !== 'cancelled');

/** Date until which the member can't book because of repeated no-shows, if any. */
export function noShowBlock(memberId: string, today: DateKey, bookings: ClassBooking[], settings: GymSettings): DateKey | undefined {
  const since = addDays(today, -settings.noShowWindowDays);
  const misses = bookings
    .filter(b => b.memberId === memberId && b.status === 'noshow' && b.date >= since && b.date <= today)
    .map(b => b.date)
    .sort();
  if (misses.length < settings.noShowLimit) return undefined;
  const until = addDays(misses.at(-1)!, settings.noShowBlockDays);
  return until >= today ? until : undefined;
}

const minutesUntil = (now: Stamp, date: DateKey, start: string) => {
  const { date: d, time } = splitStamp(now);
  return daysBetween(d, date) * 1440 + minutes(start) - minutes(time);
};

export type BookCheck = { ok: true } | { ok: false; reason: string };

export function canBookClass(
  { cls, date, member, status, plan, bookings, now, settings }: {
    cls: GymClass; date: DateKey; member: Member; status: MembershipStatus; plan?: Plan;
    bookings: ClassBooking[]; now: Stamp; settings: GymSettings;
  },
): BookCheck {
  const slot = slotOn(cls, date);
  if (!slot) return { ok: false, reason: `${cls.name} doesn't run on that day.` };
  const until = minutesUntil(now, date, slot.start);
  if (until <= 0) return { ok: false, reason: 'This class has already started.' };
  if (daysBetween(now.slice(0, 10), date) > settings.bookAheadDays) {
    return { ok: false, reason: `Bookings open ${settings.bookAheadDays} days before the class.` };
  }
  if (!(status.state === 'active' || status.state === 'expiring')) return { ok: false, reason: 'An active membership is needed to book.' };
  if (status.expiresOn && date > status.expiresOn) return { ok: false, reason: 'Your membership ends before this class. Renew to book.' };
  if (cls.access === 'ladies' && member.gender !== 'f') return { ok: false, reason: 'This is a ladies-only class.' };
  if (plan?.access === 'offpeak' && !(cls.access === 'daytime' && inAnyWindow(settings.offPeak, date, slot.start))) {
    return { ok: false, reason: 'Off-peak members can book daytime classes only.' };
  }
  const blocked = noShowBlock(member.id, now.slice(0, 10), bookings, settings);
  if (blocked) return { ok: false, reason: `Booking paused until ${blocked} after ${settings.noShowLimit} missed classes.` };
  const taken = activeBookings(cls.id, date, bookings);
  if (taken.some(b => b.memberId === member.id)) return { ok: false, reason: 'You are already booked.' };
  if (taken.length >= cls.capacity) return { ok: false, reason: 'Class is full.' };
  return { ok: true };
}

/** Members can cancel until the cut-off; later it stays booked (and counts as a no-show if they don't come). */
export function canCancel(booking: ClassBooking, cls: GymClass, now: Stamp, settings: GymSettings): BookCheck {
  if (booking.status !== 'booked') return { ok: false, reason: 'This booking is not active.' };
  const slot = slotOn(cls, booking.date);
  if (!slot) return { ok: true };
  if (minutesUntil(now, booking.date, slot.start) < settings.cancelCutoffMin) {
    return { ok: false, reason: `Cancel at least ${settings.cancelCutoffMin / 60} hours before the class.` };
  }
  return { ok: true };
}
