// Charges and payments for gym members: the same append-only idea as the
// class-fees ledger. A charge's status is worked out from the payments
// allocated to it; voided payments are ignored.

import type { Cents, Charge, ChargeAllocation, DateKey, GymPayment } from './types.ts';

export type ChargeStatus = 'paid' | 'part' | 'due' | 'overdue';

export interface ChargeBalance {
  charge: Charge;
  paid: Cents;
  balance: Cents;
  status: ChargeStatus;
}

export function paidByCharge(payments: GymPayment[]): Map<string, Cents> {
  const paid = new Map<string, Cents>();
  for (const p of payments) {
    if (p.voidedAt) continue;
    for (const a of p.allocations) paid.set(a.chargeId, (paid.get(a.chargeId) ?? 0) + a.amount);
  }
  return paid;
}

export function chargeBalances(charges: Charge[], payments: GymPayment[], today: DateKey): Map<string, ChargeBalance> {
  const paid = paidByCharge(payments);
  const out = new Map<string, ChargeBalance>();
  for (const charge of charges) {
    const p = Math.min(paid.get(charge.id) ?? 0, charge.amount);
    const balance = charge.amount - p;
    const status: ChargeStatus = balance === 0 ? 'paid' : p > 0 ? 'part' : today > charge.dueOn ? 'overdue' : 'due';
    out.set(charge.id, { charge, paid: p, balance, status });
  }
  return out;
}

/** Spreads a payment over open charges, oldest due date first. */
export function allocateCharges(amount: Cents, open: ChargeBalance[]): { allocations: ChargeAllocation[]; left: Cents } {
  const sorted = [...open]
    .filter(b => b.balance > 0)
    .sort((a, b) => a.charge.dueOn.localeCompare(b.charge.dueOn) || a.charge.id.localeCompare(b.charge.id));
  const allocations: ChargeAllocation[] = [];
  let left = amount;
  for (const b of sorted) {
    if (left <= 0) break;
    const take = Math.min(left, b.balance);
    allocations.push({ chargeId: b.charge.id, amount: take });
    left -= take;
  }
  return { allocations, left };
}

/** Allocations that settle the given charges in full (one-tap "Renew + receipt"). */
export function settleCharges(chargeIds: string[], all: Map<string, ChargeBalance>): ChargeAllocation[] {
  return chargeIds
    .map(id => all.get(id))
    .filter((b): b is ChargeBalance => !!b && b.balance > 0)
    .map(b => ({ chargeId: b.charge.id, amount: b.balance }));
}

/** What a member still owes in total. */
export function memberBalance(memberId: string, all: Map<string, ChargeBalance>): Cents {
  let sum = 0;
  for (const b of all.values()) if (b.charge.memberId === memberId) sum += b.balance;
  return sum;
}
