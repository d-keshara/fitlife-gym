// Monthly fees and the payment ledger. A fee's status is never stored: it is
// worked out from the fee and the (non-voided) payments allocated to it.

import { dueDateFor } from './period.ts';
import { roundUp } from './money.ts';
import type {
  Allocation, Cents, DateKey, Enrollment, Fee, FeeBalance, Klass, Payment, Period, Settings,
} from './types.ts';

export const feeKey = (studentId: string, classId: string, period: Period) =>
  `${studentId}:${classId}:${period}`;

export function feeAmount(klass: Klass, enrollment: Enrollment, settings: Settings): Cents {
  if (enrollment.concession === 'free') return 0;
  if (enrollment.concession === 'half') return roundUp(klass.monthlyFee / 2, settings.halfCardRounding);
  return klass.monthlyFee;
}

export const isEnrolledIn = (e: Enrollment, period: Period) =>
  e.fromPeriod <= period && (!e.toPeriod || period <= e.toPeriod);

/**
 * Fees to create for `period`. Idempotent: enrollments that already have a fee
 * for the month, free cards and inactive classes are skipped.
 */
export function generateFees(
  period: Period,
  { enrollments, classes, fees, settings, newId }: {
    enrollments: Enrollment[];
    classes: Klass[];
    fees: Fee[];
    settings: Settings;
    newId: () => string;
  },
): Fee[] {
  const existing = new Set(fees.map(f => feeKey(f.studentId, f.classId, f.period)));
  const byId = new Map(classes.map(c => [c.id, c]));
  const out: Fee[] = [];
  for (const e of enrollments) {
    const klass = byId.get(e.classId);
    if (!klass?.active || !isEnrolledIn(e, period)) continue;
    const key = feeKey(e.studentId, e.classId, period);
    const amount = feeAmount(klass, e, settings);
    if (existing.has(key) || amount === 0) continue;
    existing.add(key);
    out.push({
      id: newId(), studentId: e.studentId, classId: e.classId, enrollmentId: e.id,
      period, amount, dueOn: dueDateFor(period, settings.dueDay),
    });
  }
  return out;
}

export function paidByFee(payments: Payment[]): Map<string, Cents> {
  const paid = new Map<string, Cents>();
  for (const p of payments) {
    if (p.voidedAt) continue;
    for (const a of p.allocations) paid.set(a.feeId, (paid.get(a.feeId) ?? 0) + a.amount);
  }
  return paid;
}

export function balances(fees: Fee[], payments: Payment[], today: DateKey): Map<string, FeeBalance> {
  const paid = paidByFee(payments);
  const out = new Map<string, FeeBalance>();
  for (const fee of fees) {
    const p = Math.min(paid.get(fee.id) ?? 0, fee.amount);
    const balance = fee.amount - p;
    const status = balance === 0 ? 'paid' : p > 0 ? 'part' : today > fee.dueOn ? 'overdue' : 'due';
    out.set(fee.id, { fee, paid: p, balance, status });
  }
  return out;
}

/**
 * Spreads `amount` over open fees, oldest month first (FIFO), the way a
 * cashier clears arrears before the current month. Returns the allocations
 * and any amount left over (an overpayment the caller must handle).
 */
export function allocate(amount: Cents, open: FeeBalance[]): { allocations: Allocation[]; left: Cents } {
  const sorted = [...open]
    .filter(b => b.balance > 0)
    .sort((a, b) => a.fee.period.localeCompare(b.fee.period) || a.fee.classId.localeCompare(b.fee.classId));
  const allocations: Allocation[] = [];
  let left = amount;
  for (const b of sorted) {
    if (left <= 0) break;
    const take = Math.min(left, b.balance);
    allocations.push({ feeId: b.fee.id, amount: take });
    left -= take;
  }
  return { allocations, left };
}

/** Allocations that settle the given fees in full ("Mark paid"). */
export function settleInFull(feeIds: string[], all: Map<string, FeeBalance>): Allocation[] {
  return feeIds
    .map(id => all.get(id))
    .filter((b): b is FeeBalance => !!b && b.balance > 0)
    .map(b => ({ feeId: b.fee.id, amount: b.balance }));
}

export function receiptNo(prefix: string, period: Period, seq: number): string {
  return `${prefix}-${period.slice(2).replace('-', '')}-${String(seq).padStart(4, '0')}`;
}
