// Membership terms. A member's status is never stored: it is worked out from
// their terms and freezes for a given day, so it can't drift out of date.

import { addDays, daysBetween } from '@demo/engine-membership';
import { termEndDate } from './time.ts';
import type {
  Charge, DateKey, Freeze, GymSettings, Member, MembershipStatus, Plan, Term,
} from './types.ts';

const freezeLength = (f: Freeze) => daysBetween(f.from, f.to) + 1;

export interface EffectiveTerm {
  term: Term;
  start: DateKey;
  end: DateKey; // includes freezes on this term and on earlier terms of the chain
}

/**
 * Terms with freezes applied, oldest first. Terms that follow each other
 * without a gap form a chain; a freeze pushes back its own term and every
 * later term of the same chain. A lapse (a gap) starts a new chain.
 */
export function effectiveTerms(memberId: string, terms: Term[], freezes: Freeze[]): EffectiveTerm[] {
  const mine = terms.filter(t => t.memberId === memberId).sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const frozen = new Map<string, number>();
  for (const f of freezes) if (f.memberId === memberId) frozen.set(f.termId, (frozen.get(f.termId) ?? 0) + freezeLength(f));
  const out: EffectiveTerm[] = [];
  let shift = 0;
  let prevEnd: DateKey | undefined; // original end of the previous term
  for (const term of mine) {
    if (prevEnd && term.startsOn > addDays(prevEnd, 1)) shift = 0; // a gap: new chain
    const start = addDays(term.startsOn, shift);
    shift += frozen.get(term.id) ?? 0;
    out.push({ term, start, end: addDays(term.endsOn, shift) });
    prevEnd = term.endsOn;
  }
  return out;
}

export function membershipStatus(
  memberId: string, today: DateKey, terms: Term[], freezes: Freeze[], settings: GymSettings,
): MembershipStatus {
  const eff = effectiveTerms(memberId, terms, freezes);
  if (!eff.length) return { state: 'none', daysLeft: 0 };

  // the chain that contains today, or the last one that started before today
  const current = eff.filter(e => e.start <= today).at(-1);
  if (!current) {
    const first = eff[0]!;
    return { state: 'upcoming', planId: first.term.planId, startsOn: first.start, expiresOn: first.end, daysLeft: daysBetween(today, first.end) };
  }
  // follow the chain forward from the current term to find the real expiry
  let idx = eff.indexOf(current);
  let expiresOn = current.end;
  while (eff[idx + 1] && eff[idx + 1]!.start <= addDays(expiresOn, 1)) expiresOn = eff[++idx]!.end;
  let startsOn = current.start;
  for (let i = eff.indexOf(current); i > 0 && eff[i - 1]!.end >= addDays(eff[i]!.start, -1); i--) startsOn = eff[i - 1]!.start;

  const base = { planId: current.term.planId, startsOn, expiresOn, daysLeft: daysBetween(today, expiresOn) };
  const freeze = freezes.find(f => f.memberId === memberId && f.from <= today && today <= f.to);
  if (freeze) return { ...base, state: 'frozen', frozenUntil: freeze.to };
  if (today <= expiresOn) return { ...base, state: base.daysLeft < settings.expiringDays ? 'expiring' : 'active' };
  return { ...base, state: -base.daysLeft <= settings.graceDays ? 'grace' : 'expired' };
}

/** Members who may use the gym (status active, expiring or grace). */
export const isCurrent = (s: MembershipStatus) => s.state === 'active' || s.state === 'expiring' || s.state === 'grace';

/**
 * First day of the next term: the day after expiry if the member renews
 * early or within the grace period (no free days, no lost days), otherwise today.
 */
export function renewalStart(status: MembershipStatus, today: DateKey, settings: GymSettings): DateKey {
  if (!status.expiresOn || status.state === 'none') return today;
  if (status.state === 'upcoming' || today <= status.expiresOn) return addDays(status.expiresOn, 1);
  return daysBetween(status.expiresOn, today) <= settings.graceDays ? addDays(status.expiresOn, 1) : today;
}

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (d: DateKey) => `${Number(d.slice(8))} ${MONTH[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/**
 * Creates the next term for a member and its charge(s). The joining fee is
 * added on the member's first ever term only.
 */
export function renew(
  { member, plan, today, terms, freezes, settings, newId, startOn }: {
    member: Member; plan: Plan; today: DateKey; terms: Term[]; freezes: Freeze[];
    settings: GymSettings; newId: () => string; startOn?: DateKey;
  },
): { term: Term; charges: Charge[] } {
  const status = membershipStatus(member.id, today, terms, freezes, settings);
  const startsOn = startOn ?? renewalStart(status, today, settings);
  const termId = newId();
  const chargeId = newId();
  const endsOn = termEndDate(startsOn, plan.months);
  const term: Term = { id: termId, memberId: member.id, planId: plan.id, startsOn, endsOn, chargeId };
  const charges: Charge[] = [{
    id: chargeId, memberId: member.id, kind: 'term', refId: termId, amount: plan.price, dueOn: startsOn < today ? today : startsOn,
    label: `${plan.name} (${shortDate(startsOn)} - ${shortDate(endsOn)})`,
  }];
  const first = !terms.some(t => t.memberId === member.id);
  if (first && plan.joiningFee > 0) {
    charges.push({ id: newId(), memberId: member.id, kind: 'joining', refId: plan.id, amount: plan.joiningFee, dueOn: today, label: 'Joining fee' });
  }
  return { term, charges };
}

/** Freeze days already used in the 365 days before `on`. */
export function freezeDaysUsed(memberId: string, on: DateKey, freezes: Freeze[]): number {
  const since = addDays(on, -365);
  return freezes
    .filter(f => f.memberId === memberId && f.to >= since && f.from <= on)
    .reduce((sum, f) => sum + freezeLength(f), 0);
}

export type FreezeCheck = { ok: true; freeze: Freeze } | { ok: false; reason: string };

/** Validates and builds a freeze (travel, injury). The expiry moves forward automatically. */
export function requestFreeze(
  { memberId, from, days, reason, today, plans, terms, freezes, settings, newId }: {
    memberId: string; from: DateKey; days: number; reason: string; today: DateKey;
    plans: Plan[]; terms: Term[]; freezes: Freeze[]; settings: GymSettings; newId: () => string;
  },
): FreezeCheck {
  if (from < today) return { ok: false, reason: 'A freeze can only start today or later.' };
  if (days < settings.minFreezeDays) return { ok: false, reason: `The shortest freeze is ${settings.minFreezeDays} days.` };
  const eff = effectiveTerms(memberId, terms, freezes).find(e => e.start <= from && from <= e.end);
  if (!eff) return { ok: false, reason: 'There is no paid membership on that date.' };
  const plan = plans.find(p => p.id === eff.term.planId);
  const allowance = plan?.freezeDaysPerYear ?? 0;
  if (allowance === 0) return { ok: false, reason: `The ${plan?.name ?? 'current'} plan can't be frozen.` };
  const used = freezeDaysUsed(memberId, from, freezes);
  if (used + days > allowance) return { ok: false, reason: `Only ${Math.max(allowance - used, 0)} freeze days left this year.` };
  const to = addDays(from, days - 1);
  const overlap = freezes.some(f => f.memberId === memberId && f.from <= to && from <= f.to);
  if (overlap) return { ok: false, reason: 'This overlaps an existing freeze.' };
  return { ok: true, freeze: { id: newId(), memberId, termId: eff.term.id, from, to, reason } };
}
