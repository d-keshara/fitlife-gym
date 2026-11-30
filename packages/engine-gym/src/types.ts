// Domain types for gyms and clubs: plans with an expiry date instead of
// monthly class fees. Money is integer cents and dates are Colombo wall-time
// strings, exactly as in @demo/engine-membership (whose helpers we reuse).

import type { Cents, DateKey, PayMethod, Stamp } from '@demo/engine-membership';

export type { Cents, DateKey, PayMethod, Stamp };
export type Gender = 'f' | 'm';

export interface Member {
  id: string;
  memberNo: string; // "FL-0142"
  name: string;
  gender: Gender;
  phone: string;
  dob?: DateKey;
  emergency?: { name: string; phone: string };
  joinedOn: DateKey;
  status: 'pending' | 'active' | 'left'; // pending = joined online, not yet approved
  healthNote?: string;
  bodyConsent?: boolean; // agreed to keep body measurements
}

export interface Plan {
  id: string;
  name: string;
  months: number;
  price: Cents;
  joiningFee: Cents; // charged on the first term only
  access: 'full' | 'offpeak';
  freezeDaysPerYear: number; // 0 = cannot freeze
  active: boolean;
}

/** One paid period of membership. Renewing adds the next term. */
export interface Term {
  id: string;
  memberId: string;
  planId: string;
  startsOn: DateKey;
  endsOn: DateKey; // inclusive, before any freeze
  chargeId: string;
}

export interface Freeze {
  id: string;
  memberId: string;
  termId: string;
  from: DateKey;
  to: DateKey; // inclusive
  reason: string;
}

export type ChargeKind = 'term' | 'joining' | 'pt';

export interface Charge {
  id: string;
  memberId: string;
  kind: ChargeKind;
  refId: string; // term, plan or PT purchase id
  label: string; // "3 months (Dec 2026 - Feb 2027)"
  amount: Cents;
  dueOn: DateKey;
}

export interface ChargeAllocation {
  chargeId: string;
  amount: Cents;
}

export interface GymPayment {
  id: string;
  receiptNo: string;
  memberId: string;
  amount: Cents;
  method: PayMethod;
  receivedBy: string; // staff name, or "Online"
  at: Stamp;
  allocations: ChargeAllocation[];
  voidedAt?: Stamp;
  voidReason?: string;
}

export type CheckInResult = 'allowed' | 'grace' | 'denied';

export interface CheckIn {
  id: string;
  memberId: string;
  at: Stamp;
  result: CheckInResult;
  reason: string;
}

/** A weekly time window, e.g. Mon-Fri 09:00-16:00. Days: 0 = Sunday. */
export interface TimeWindow {
  days: number[];
  start: string; // "09:00"
  end: string; // "16:00" (exclusive)
}

export interface GymSettings {
  open: TimeWindow[];
  ladiesOnly: TimeWindow[];
  offPeak: TimeWindow[];
  graceDays: number; // still allowed in after expiry
  expiringDays: number; // "expiring" warning window
  minFreezeDays: number;
  bookAheadDays: number;
  cancelCutoffMin: number;
  noShowLimit: number; // no-shows within noShowWindowDays that block booking
  noShowWindowDays: number;
  noShowBlockDays: number;
}

export interface Trainer {
  id: string;
  name: string;
  gender: Gender;
  phone: string;
  specialities: string[];
  commissionPct: number; // share of PT session value
}

export interface PtPackage {
  id: string;
  name: string;
  sessions: number;
  price: Cents;
  validDays: number;
}

export interface PtPurchase {
  id: string;
  memberId: string;
  trainerId: string;
  packageId: string;
  sessions: number;
  price: Cents;
  boughtOn: DateKey;
  expiresOn: DateKey;
  chargeId: string;
}

export type PtStatus = 'booked' | 'done' | 'cancelled' | 'noshow';

export interface PtSession {
  id: string;
  purchaseId: string;
  memberId: string;
  trainerId: string;
  at: Stamp;
  status: PtStatus;
}

export interface ClassSlot {
  day: number;
  start: string;
  end: string;
}

export interface GymClass {
  id: string;
  name: string; // "Zumba"
  trainerId: string;
  room: string;
  slots: ClassSlot[];
  capacity: number;
  access: 'all' | 'ladies' | 'daytime'; // daytime = open to off-peak members too
}

export type BookingStatus = 'booked' | 'cancelled' | 'attended' | 'noshow';

export interface ClassBooking {
  id: string;
  classId: string;
  date: DateKey;
  memberId: string;
  status: BookingStatus;
  bookedAt: Stamp;
}

export interface BodyLog {
  id: string;
  memberId: string;
  date: DateKey;
  weightKg: number;
  bodyFatPct?: number;
  waistCm?: number;
  chestCm?: number;
  armCm?: number;
  note?: string;
  enteredBy: string; // trainer id or "member"
}

export type MemberState = 'none' | 'upcoming' | 'active' | 'expiring' | 'grace' | 'expired' | 'frozen';

export interface MembershipStatus {
  state: MemberState;
  planId?: string; // plan of the current (or last) term
  startsOn?: DateKey; // first day of the current chain of terms
  expiresOn?: DateKey; // last day, including freezes
  daysLeft: number; // until expiry: 0 on the last day, negative once expired
  frozenUntil?: DateKey;
}
