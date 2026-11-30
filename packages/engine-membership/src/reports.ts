// Numbers for the owner dashboard: collection per month and class, arrears
// ageing and the teacher payout split.

import { daysBetween } from './period.ts';
import type { Cents, DateKey, FeeBalance, Klass, Payment, Period, Fee } from './types.ts';

export interface Collection {
  expected: Cents;
  collected: Cents;
  outstanding: Cents;
  pct: number; // 0-100, of money
  paidCount: number;
  unpaidCount: number; // anything not fully paid
}

const empty = (): Collection => ({ expected: 0, collected: 0, outstanding: 0, pct: 0, paidCount: 0, unpaidCount: 0 });

function add(c: Collection, b: FeeBalance) {
  c.expected += b.fee.amount;
  c.collected += b.paid;
  c.outstanding += b.balance;
  if (b.status === 'paid') c.paidCount++;
  else c.unpaidCount++;
}

const finish = (c: Collection) => ({ ...c, pct: c.expected ? Math.round((c.collected / c.expected) * 100) : 0 });

export function collection(period: Period, all: Iterable<FeeBalance>, classId?: string): Collection {
  const c = empty();
  for (const b of all) {
    if (b.fee.period !== period || (classId && b.fee.classId !== classId)) continue;
    add(c, b);
  }
  return finish(c);
}

export function collectionByClass(period: Period, all: Iterable<FeeBalance>): Map<string, Collection> {
  const out = new Map<string, Collection>();
  for (const b of all) {
    if (b.fee.period !== period) continue;
    let c = out.get(b.fee.classId);
    if (!c) out.set(b.fee.classId, (c = empty()));
    add(c, b);
  }
  for (const [k, c] of out) out.set(k, finish(c));
  return out;
}

export interface Ageing {
  current: Cents; // not yet overdue
  d1to30: Cents;
  d31to60: Cents;
  d60plus: Cents;
}

export function arrearsAgeing(all: Iterable<FeeBalance>, today: DateKey): Ageing {
  const a: Ageing = { current: 0, d1to30: 0, d31to60: 0, d60plus: 0 };
  for (const b of all) {
    if (!b.balance) continue;
    const late = daysBetween(b.fee.dueOn, today);
    if (late <= 0) a.current += b.balance;
    else if (late <= 30) a.d1to30 += b.balance;
    else if (late <= 60) a.d31to60 += b.balance;
    else a.d60plus += b.balance;
  }
  return a;
}

export interface Payout {
  teacherId: string;
  collected: Cents;
  teacherShare: Cents;
  instituteShare: Cents;
}

/**
 * Splits money actually received in `period` (by payment date) between each
 * class's teacher and the institute, using the class's share percentage.
 */
export function teacherPayouts(
  period: Period, payments: Payment[], fees: Fee[], classes: Klass[],
): Map<string, Payout> {
  const feeById = new Map(fees.map(f => [f.id, f]));
  const classById = new Map(classes.map(c => [c.id, c]));
  const out = new Map<string, Payout>();
  for (const p of payments) {
    if (p.voidedAt || !p.at.startsWith(period)) continue;
    for (const a of p.allocations) {
      const klass = classById.get(feeById.get(a.feeId)?.classId ?? '');
      if (!klass) continue;
      let row = out.get(klass.teacherId);
      if (!row) out.set(klass.teacherId, (row = { teacherId: klass.teacherId, collected: 0, teacherShare: 0, instituteShare: 0 }));
      const share = Math.round((a.amount * klass.teacherSharePct) / 100);
      row.collected += a.amount;
      row.teacherShare += share;
      row.instituteShare += a.amount - share;
    }
  }
  return out;
}

/** Money received per day of a period, for the income chart. */
export function dailyIncome(period: Period, payments: Payment[]): Map<DateKey, Cents> {
  const out = new Map<DateKey, Cents>();
  for (const p of payments) {
    if (p.voidedAt || !p.at.startsWith(period)) continue;
    const day = p.at.slice(0, 10);
    out.set(day, (out.get(day) ?? 0) + p.amount);
  }
  return out;
}
