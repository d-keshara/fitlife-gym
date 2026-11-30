// Personal training (PT) packages, sessions and trainer commission.

import { addDays, periodOf, type Period } from '@demo/engine-membership';
import type { Charge, Cents, DateKey, Member, PtPackage, PtPurchase, PtSession, Trainer } from './types.ts';

export function buyPt(
  { member, trainer, pkg, today, newId }: { member: Member; trainer: Trainer; pkg: PtPackage; today: DateKey; newId: () => string },
): { purchase: PtPurchase; charge: Charge } {
  const id = newId();
  const chargeId = newId();
  const purchase: PtPurchase = {
    id, memberId: member.id, trainerId: trainer.id, packageId: pkg.id, sessions: pkg.sessions, price: pkg.price,
    boughtOn: today, expiresOn: addDays(today, pkg.validDays - 1), chargeId,
  };
  const charge: Charge = {
    id: chargeId, memberId: member.id, kind: 'pt', refId: id, amount: pkg.price, dueOn: today,
    label: `PT: ${pkg.name} with ${trainer.name}`,
  };
  return { purchase, charge };
}

/** Sessions used (done or no-show), booked, and still free to book. */
export function ptUsage(purchase: PtPurchase, sessions: PtSession[]): { used: number; booked: number; left: number } {
  const mine = sessions.filter(s => s.purchaseId === purchase.id);
  const used = mine.filter(s => s.status === 'done' || s.status === 'noshow').length;
  const booked = mine.filter(s => s.status === 'booked').length;
  return { used, booked, left: Math.max(purchase.sessions - used - booked, 0) };
}

export function canBookPt(purchase: PtPurchase, sessions: PtSession[], date: DateKey): { ok: boolean; reason?: string } {
  if (date > purchase.expiresOn) return { ok: false, reason: 'The package expires before this date.' };
  if (ptUsage(purchase, sessions).left === 0) return { ok: false, reason: 'No sessions left in this package.' };
  return { ok: true };
}

/** Value of one session of a purchase, in cents (rounded down; the remainder stays with the gym). */
export const sessionValue = (p: PtPurchase): Cents => Math.floor(p.price / p.sessions);

/**
 * Commission for each trainer in a month: completed sessions x session value x
 * commission %, rounded to whole rupees. No-shows and expired unused sessions earn nothing.
 */
export function ptCommission(
  period: Period, { trainers, purchases, sessions }: { trainers: Trainer[]; purchases: PtPurchase[]; sessions: PtSession[] },
): { trainer: Trainer; sessions: number; value: Cents; commission: Cents }[] {
  const byId = new Map(purchases.map(p => [p.id, p]));
  return trainers.map(trainer => {
    const done = sessions.filter(s => s.trainerId === trainer.id && s.status === 'done' && periodOf(s.at.slice(0, 10)) === period);
    const value = done.reduce((sum, s) => sum + (byId.has(s.purchaseId) ? sessionValue(byId.get(s.purchaseId)!) : 0), 0);
    // paid in whole rupees
    return { trainer, sessions: done.length, value, commission: Math.round(value * trainer.commissionPct / 100 / 100) * 100 };
  });
}
