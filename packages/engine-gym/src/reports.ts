// Numbers for the dashboard and reports. Everything is computed from the raw
// rows for a given day, so the demo's daily reset and live edits stay correct.

import { addDays, addMonths, daysInMonth, periodOf, type Period } from '@demo/engine-membership';
import { chargeBalances } from './ledger.ts';
import { isCurrent, membershipStatus } from './terms.ts';
import type {
  Cents, Charge, ChargeKind, CheckIn, DateKey, Freeze, GymPayment, GymSettings, Member, MembershipStatus, Term,
} from './types.ts';

export interface GymData {
  members: Member[];
  terms: Term[];
  freezes: Freeze[];
  charges: Charge[];
  payments: GymPayment[];
  checkins: CheckIn[];
}

export function statuses(data: GymData, today: DateKey, settings: GymSettings): Map<string, MembershipStatus> {
  return new Map(data.members.map(m => [m.id, membershipStatus(m.id, today, data.terms, data.freezes, settings)]));
}

/** Members to remind: expiring soon, in grace, or expired within the last `lapsedDays`. */
export function renewalTargets(
  data: GymData, today: DateKey, settings: GymSettings, lapsedDays = 30,
): { member: Member; status: MembershipStatus }[] {
  const st = statuses(data, today, settings);
  return data.members
    .filter(m => m.status === 'active')
    .map(member => ({ member, status: st.get(member.id)! }))
    .filter(({ status: s }) => s.state === 'expiring' || s.state === 'grace' || (s.state === 'expired' && -s.daysLeft <= lapsedDays))
    .sort((a, b) => a.status.daysLeft - b.status.daysLeft);
}

export function dashboardKpis(data: GymData, today: DateKey, settings: GymSettings) {
  const st = statuses(data, today, settings);
  const active = data.members.filter(m => m.status === 'active' && isCurrent(st.get(m.id)!)).length;
  const frozen = [...st.values()].filter(s => s.state === 'frozen').length;

  const period = periodOf(today);
  const bal = chargeBalances(data.charges.filter(c => periodOf(c.dueOn) === period && c.dueOn <= today), data.payments, today);
  const due = [...bal.values()];
  const paidPct = due.length ? Math.round(due.filter(b => b.status === 'paid').length / due.length * 100) : 100;

  const renewalsDue = renewalTargets(data, today, settings, 0).length;
  const checkinsToday = data.checkins.filter(c => c.at.startsWith(today) && c.result !== 'denied').length;
  return { active, frozen, paidPct, renewalsDue, checkinsToday };
}

/** Current members at the end of each of the last `months` months (the last point is today). */
export function memberGrowth(data: GymData, today: DateKey, settings: GymSettings, months = 6): { period: Period; members: number }[] {
  const out: { period: Period; members: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const period = addMonths(periodOf(today), -i);
    const day = i === 0 ? today : `${period}-${String(daysInMonth(period)).padStart(2, '0')}`;
    const count = data.members.filter(m => m.joinedOn <= day && m.status !== 'pending'
      && isCurrent(membershipStatus(m.id, day, data.terms, data.freezes, settings))).length;
    out.push({ period, members: count });
  }
  return out;
}

/** Charges due this month split into paid / due, and how much of the paid money came online. */
export function paymentsSplit(data: GymData, today: DateKey) {
  const period = periodOf(today);
  const bal = [...chargeBalances(data.charges.filter(c => periodOf(c.dueOn) === period), data.payments, today).values()];
  const total = bal.reduce((s, b) => s + b.charge.amount, 0);
  const paid = bal.reduce((s, b) => s + b.paid, 0);
  const online = data.payments
    .filter(p => !p.voidedAt && p.at.startsWith(period) && (p.method === 'online' || p.method === 'lankaqr'))
    .reduce((s, p) => s + p.amount, 0);
  const collected = data.payments.filter(p => !p.voidedAt && p.at.startsWith(period)).reduce((s, p) => s + p.amount, 0);
  return { total, paid, due: total - paid, onlinePct: collected ? Math.round(online / collected * 100) : 0 };
}

/** Check-ins per hour of the day (index 0-23), for a single day or averaged over a date range. */
export function checkinsByHour(checkins: CheckIn[], from: DateKey, to: DateKey = from): number[] {
  const hours = Array<number>(24).fill(0);
  let days = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) days++;
  for (const c of checkins) {
    const date = c.at.slice(0, 10);
    if (c.result === 'denied' || date < from || date > to) continue;
    hours[Number(c.at.slice(11, 13))]! += 1;
  }
  return days > 1 ? hours.map(h => Math.round(h / days * 10) / 10) : hours;
}

/** Money collected per month by charge kind (plans, joining fees, PT). */
export function incomeByMonth(data: GymData, today: DateKey, months = 6): { period: Period; byKind: Record<ChargeKind, Cents>; total: Cents }[] {
  const kindOf = new Map(data.charges.map(c => [c.id, c.kind]));
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const period = addMonths(periodOf(today), -i);
    const byKind: Record<ChargeKind, Cents> = { term: 0, joining: 0, pt: 0 };
    for (const p of data.payments) {
      if (p.voidedAt || !p.at.startsWith(period)) continue;
      for (const a of p.allocations) byKind[kindOf.get(a.chargeId) ?? 'term'] += a.amount;
    }
    out.push({ period, byKind, total: byKind.term + byKind.joining + byKind.pt });
  }
  return out;
}

/**
 * Retention for terms that ended in a month: renewed (a next term starts
 * within the grace period) vs lapsed. Terms ending later than `today` are ignored.
 */
export function retention(data: GymData, period: Period, today: DateKey, settings: GymSettings) {
  let renewed = 0;
  let lapsed = 0;
  for (const t of data.terms) {
    if (periodOf(t.endsOn) !== period || addDays(t.endsOn, settings.graceDays) > today) continue;
    const next = data.terms.some(n => n.memberId === t.memberId && n.startsOn > t.endsOn
      && n.startsOn <= addDays(t.endsOn, settings.graceDays + 1));
    if (next) renewed++; else lapsed++;
  }
  const total = renewed + lapsed;
  return { renewed, lapsed, rate: total ? Math.round(renewed / total * 100) : 0 };
}

/** Plan mix among current members. */
export function planMix(data: GymData, today: DateKey, settings: GymSettings): Map<string, number> {
  const mix = new Map<string, number>();
  for (const [id, s] of statuses(data, today, settings)) {
    const m = data.members.find(x => x.id === id);
    if (!m || m.status !== 'active' || !isCurrent(s) || !s.planId) continue;
    mix.set(s.planId, (mix.get(s.planId) ?? 0) + 1);
  }
  return mix;
}
