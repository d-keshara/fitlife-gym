import { describe, expect, it } from 'vitest';
import { rupees } from '@demo/engine-membership';
import {
  addMonthsToDate, allocateCharges, buyPt, canBookClass, canBookPt, canCancel, canEnter, chargeBalances, checkinsByHour,
  dashboardKpis, describeWindow, effectiveTerms, membershipStatus, memberGrowth, noShowBlock, ptCommission, ptUsage,
  renew, renewalStart, renewalTargets, requestFreeze, retention, settleCharges, termEndDate,
  type ClassBooking, type Freeze, type GymClass, type GymData, type GymPayment, type GymSettings, type Member, type Plan,
  type PtPackage, type PtSession, type Term, type Trainer,
} from './index.ts';

const MON_SAT = [1, 2, 3, 4, 5, 6];
const settings: GymSettings = {
  open: [{ days: MON_SAT, start: '05:00', end: '22:00' }, { days: [0], start: '06:00', end: '12:00' }],
  ladiesOnly: [{ days: MON_SAT, start: '09:30', end: '11:30' }, { days: MON_SAT, start: '15:00', end: '17:00' }],
  offPeak: [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '16:00' }],
  graceDays: 5, expiringDays: 7, minFreezeDays: 7,
  bookAheadDays: 7, cancelCutoffMin: 120, noShowLimit: 3, noShowWindowDays: 30, noShowBlockDays: 7,
};

const plan = (over: Partial<Plan> = {}): Plan => ({
  id: 'm1', name: 'Monthly', months: 1, price: rupees(4500), joiningFee: rupees(2500), access: 'full',
  freezeDaysPerYear: 0, active: true, ...over,
});
const plans: Plan[] = [
  plan(),
  plan({ id: 'm3', name: '3 months', months: 3, price: rupees(12000), freezeDaysPerYear: 14 }),
  plan({ id: 'm12', name: 'Annual', months: 12, price: rupees(40000), joiningFee: 0, freezeDaysPerYear: 30 }),
  plan({ id: 'off', name: 'Off-peak', months: 1, price: rupees(3000), access: 'offpeak' }),
];

const member = (over: Partial<Member> = {}): Member => ({
  id: 'a', memberNo: 'FL-0001', name: 'Kasun Perera', gender: 'm', phone: '0700000000', joinedOn: '2026-06-01', status: 'active', ...over,
});
const term = (over: Partial<Term> = {}): Term => ({
  id: 't1', memberId: 'a', planId: 'm1', startsOn: '2026-11-01', endsOn: '2026-11-30', chargeId: 'c1', ...over,
});

let n = 0;
const newId = () => `id${++n}`;

describe('dates', () => {
  it('adds months and clamps to short months', () => {
    expect(addMonthsToDate('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsToDate('2026-11-15', 3)).toBe('2027-02-15');
  });
  it('ends a term the day before the same date next period', () => {
    expect(termEndDate('2026-01-15', 1)).toBe('2026-02-14');
    expect(termEndDate('2026-12-01', 12)).toBe('2027-11-30');
    expect(termEndDate('2026-11-29', 3)).toBe('2027-02-28');
    expect(termEndDate('2026-01-31', 1)).toBe('2026-02-28');
  });
  it('describes windows', () => {
    expect(describeWindow(settings.offPeak[0]!)).toBe('Mon-Fri 9:00 am - 4:00 pm');
  });
});

describe('membership status', () => {
  const st = (today: string, terms: Term[], freezes: Freeze[] = []) => membershipStatus('a', today, terms, freezes, settings);

  it('moves through active, expiring, grace and expired', () => {
    const t = [term()];
    expect(st('2026-11-10', t).state).toBe('active');
    expect(st('2026-11-24', t)).toMatchObject({ state: 'expiring', daysLeft: 6 });
    expect(st('2026-11-30', t)).toMatchObject({ state: 'expiring', daysLeft: 0 });
    expect(st('2026-12-03', t)).toMatchObject({ state: 'grace', daysLeft: -3 });
    expect(st('2026-12-06', t).state).toBe('expired');
    expect(st('2026-10-20', t).state).toBe('upcoming');
    expect(st('2026-11-10', []).state).toBe('none');
  });

  it('follows a chain of early renewals to the real expiry', () => {
    const t = [term(), term({ id: 't2', planId: 'm3', startsOn: '2026-12-01', endsOn: '2027-02-28' })];
    expect(st('2026-11-28', t)).toMatchObject({ state: 'active', expiresOn: '2027-02-28', startsOn: '2026-11-01' });
  });

  it('a freeze shows as frozen and pushes the expiry (and later terms) back', () => {
    const t = [term({ planId: 'm3' }), term({ id: 't2', startsOn: '2026-12-01', endsOn: '2026-12-31' })];
    const f: Freeze[] = [{ id: 'f1', memberId: 'a', termId: 't1', from: '2026-11-10', to: '2026-11-19', reason: 'Travel' }];
    expect(st('2026-11-12', t, f)).toMatchObject({ state: 'frozen', frozenUntil: '2026-11-19' });
    const eff = effectiveTerms('a', t, f);
    expect(eff[0]!.end).toBe('2026-12-10');
    expect(eff[1]).toMatchObject({ start: '2026-12-11', end: '2027-01-10' });
  });

  it('a lapse starts a new chain', () => {
    const t = [term(), term({ id: 't2', startsOn: '2027-01-10', endsOn: '2027-02-09' })];
    expect(st('2027-01-20', t)).toMatchObject({ state: 'active', startsOn: '2027-01-10', expiresOn: '2027-02-09' });
  });
});

describe('renewals', () => {
  const s = (today: string) => membershipStatus('a', today, [term()], [], settings);
  it('continues from expiry when early or within grace, else starts today', () => {
    expect(renewalStart(s('2026-11-25'), '2026-11-25', settings)).toBe('2026-12-01');
    expect(renewalStart(s('2026-12-04'), '2026-12-04', settings)).toBe('2026-12-01');
    expect(renewalStart(s('2026-12-20'), '2026-12-20', settings)).toBe('2026-12-20');
  });

  it('adds the joining fee on the first term only', () => {
    const first = renew({ member: member(), plan: plans[1]!, today: '2026-11-29', terms: [], freezes: [], settings, newId });
    expect(first.term).toMatchObject({ startsOn: '2026-11-29', endsOn: '2027-02-28' });
    expect(first.charges.map(c => [c.kind, c.amount])).toEqual([['term', rupees(12000)], ['joining', rupees(2500)]]);
    const next = renew({ member: member(), plan: plans[0]!, today: '2026-11-29', terms: [first.term], freezes: [], settings, newId });
    expect(next.charges).toHaveLength(1);
    expect(next.term.startsOn).toBe('2027-03-01');
  });
});

describe('freezes', () => {
  const base = { memberId: 'a', reason: 'Injury', today: '2026-11-05', plans, freezes: [] as Freeze[], settings, newId };
  const t3 = [term({ planId: 'm3', endsOn: '2027-01-31' })];

  it('accepts a valid freeze and refuses monthly plans', () => {
    expect(requestFreeze({ ...base, from: '2026-11-10', days: 10, terms: t3 }).ok).toBe(true);
    const r = requestFreeze({ ...base, from: '2026-11-10', days: 10, terms: [term()] });
    expect(r).toMatchObject({ ok: false, reason: "The Monthly plan can't be frozen." });
  });

  it('enforces the minimum, the yearly allowance and overlaps', () => {
    expect(requestFreeze({ ...base, from: '2026-11-10', days: 5, terms: t3 }).ok).toBe(false);
    const used: Freeze[] = [{ id: 'f', memberId: 'a', termId: 't1', from: '2026-11-06', to: '2026-11-15', reason: '' }];
    expect(requestFreeze({ ...base, freezes: used, from: '2026-12-01', days: 7, terms: t3 }))
      .toMatchObject({ ok: false, reason: 'Only 4 freeze days left this year.' });
    expect(requestFreeze({ ...base, freezes: used, from: '2026-11-15', days: 7, terms: t3, plans: [plans[2]!].map(p => ({ ...p, id: 'm3' })) }))
      .toMatchObject({ ok: false, reason: 'This overlaps an existing freeze.' });
  });
});

describe('door access', () => {
  const door = (at: string, m: Member, t: Term[], p?: Plan) =>
    canEnter({ member: m, status: membershipStatus(m.id, at.slice(0, 10), t, [], settings), plan: p, at, settings });

  it('checks opening hours first', () => {
    expect(door('2026-11-30T04:30', member(), [term()], plans[0])).toMatchObject({ result: 'denied', reason: 'Closed now. Opens today at 5:00 am.' });
    expect(door('2026-11-29T13:00', member(), [term()], plans[0]).reason).toBe('Closed now. Opens Mon at 5:00 am.');
  });

  it('keeps men out during ladies-only hours', () => {
    expect(door('2026-11-24T10:00', member(), [term()], plans[0])).toMatchObject({ result: 'denied', reason: 'Ladies-only hours until 11:30 am.' });
    expect(door('2026-11-24T10:00', member({ gender: 'f' }), [term()], plans[0]).result).toBe('allowed');
  });

  it('limits off-peak members to their window', () => {
    const t = [term({ planId: 'off' })];
    expect(door('2026-11-12T18:00', member({ gender: 'f' }), t, plans[3]).reason).toBe('Off-peak plan: Mon-Fri 9:00 am - 4:00 pm.');
    expect(door('2026-11-12T12:00', member(), t, plans[3]).result).toBe('allowed');
  });

  it('lets grace members in with a warning and stops expired, frozen and pending ones', () => {
    expect(door('2026-12-02T07:00', member(), [term()], plans[0])).toMatchObject({ result: 'grace', reason: 'Expired 2 days ago. Please renew today.' });
    expect(door('2026-12-09T07:00', member(), [term()], plans[0])).toMatchObject({ result: 'denied', reason: 'Membership expired on 30 Nov. Please renew.' });
    expect(door('2026-11-10T07:00', member({ status: 'pending' }), [term()], plans[0]).result).toBe('denied');
    const frozen = canEnter({
      member: member(), plan: plans[1], at: '2026-11-12T07:00', settings,
      status: membershipStatus('a', '2026-11-12', [term({ planId: 'm3' })],
        [{ id: 'f', memberId: 'a', termId: 't1', from: '2026-11-10', to: '2026-11-20', reason: '' }], settings),
    });
    expect(frozen.reason).toBe('Membership frozen until 20 Nov.');
  });

  it('warns when the membership is about to end', () => {
    expect(door('2026-11-28T07:00', member(), [term()], plans[0])).toMatchObject({ result: 'allowed', reason: '2 days left. Renew soon.' });
  });
});

describe('charges and payments', () => {
  const charges = [
    { id: 'c1', memberId: 'a', kind: 'term' as const, refId: 't1', label: 'Monthly', amount: rupees(4500), dueOn: '2026-11-01' },
    { id: 'c2', memberId: 'a', kind: 'joining' as const, refId: 'm1', label: 'Joining fee', amount: rupees(2500), dueOn: '2026-11-01' },
    { id: 'c3', memberId: 'a', kind: 'pt' as const, refId: 'p1', label: 'PT', amount: rupees(14000), dueOn: '2026-11-20' },
  ];
  const pay = (over: Partial<GymPayment>): GymPayment => ({
    id: 'p', receiptNo: 'FL-2611-0001', memberId: 'a', amount: 0, method: 'cash', receivedBy: 'Front desk', at: '2026-11-02T08:00', allocations: [], ...over,
  });

  it('works out paid, part, due and overdue, ignoring voided payments', () => {
    const payments = [pay({ amount: rupees(4500), allocations: [{ chargeId: 'c1', amount: rupees(4500) }] }),
      pay({ id: 'q', amount: rupees(1000), allocations: [{ chargeId: 'c2', amount: rupees(1000) }] }),
      pay({ id: 'v', amount: rupees(14000), allocations: [{ chargeId: 'c3', amount: rupees(14000) }], voidedAt: '2026-11-21T09:00' })];
    const b = chargeBalances(charges, payments, '2026-11-25');
    expect([...b.values()].map(x => x.status)).toEqual(['paid', 'part', 'overdue']);
    expect(settleCharges(['c2', 'c3'], b)).toEqual([{ chargeId: 'c2', amount: rupees(1500) }, { chargeId: 'c3', amount: rupees(14000) }]);
  });

  it('allocates oldest first and reports change left over', () => {
    const b = chargeBalances(charges, [], '2026-11-25');
    const r = allocateCharges(rupees(8000), [...b.values()]);
    expect(r.allocations.map(a => a.chargeId)).toEqual(['c1', 'c2', 'c3']);
    expect(r.allocations[2]!.amount).toBe(rupees(1000));
    expect(allocateCharges(rupees(30000), [...b.values()]).left).toBe(rupees(9000));
  });
});

describe('personal training', () => {
  const trainers: Trainer[] = [
    { id: 'tr1', name: 'Nadeesha', gender: 'f', phone: '', specialities: [], commissionPct: 50 },
    { id: 'tr2', name: 'Ruwan', gender: 'm', phone: '', specialities: [], commissionPct: 50 },
  ];
  const pkg: PtPackage = { id: 'pt8', name: '8 sessions', sessions: 8, price: rupees(14000), validDays: 42 };
  const { purchase, charge } = buyPt({ member: member(), trainer: trainers[0]!, pkg, today: '2026-11-01', newId });
  const session = (status: PtSession['status'], at: string): PtSession =>
    ({ id: at, purchaseId: purchase.id, memberId: 'a', trainerId: 'tr1', at, status });

  it('creates a purchase with an expiry and a charge', () => {
    expect(purchase.expiresOn).toBe('2026-12-12');
    expect(charge).toMatchObject({ kind: 'pt', amount: rupees(14000) });
  });

  it('counts used, booked and free sessions and blocks after expiry', () => {
    const s = [session('done', '2026-11-03T06:00'), session('noshow', '2026-11-05T06:00'), session('booked', '2026-11-30T06:00'),
      session('cancelled', '2026-11-07T06:00')];
    expect(ptUsage(purchase, s)).toEqual({ used: 2, booked: 1, left: 5 });
    expect(canBookPt(purchase, s, '2026-12-20').ok).toBe(false);
  });

  it('pays commission on completed sessions in the month only', () => {
    const s = [session('done', '2026-11-03T06:00'), session('done', '2026-11-10T06:00'), session('noshow', '2026-11-12T06:00'),
      session('done', '2026-12-01T06:00')];
    const r = ptCommission('2026-11', { trainers, purchases: [purchase], sessions: s });
    expect(r[0]).toMatchObject({ sessions: 2, value: rupees(3500), commission: rupees(1750) });
    expect(r[1]!.commission).toBe(0);
  });
});

describe('class booking', () => {
  const zumba: GymClass = { id: 'z', name: 'Zumba', trainerId: 'tr1', room: 'Studio', capacity: 2, access: 'all',
    slots: [{ day: 1, start: '18:30', end: '19:30' }] };
  const yoga: GymClass = { id: 'y', name: 'Ladies yoga', trainerId: 'tr1', room: 'Studio', capacity: 20, access: 'ladies',
    slots: [{ day: 2, start: '10:00', end: '11:00' }] };
  const day: GymClass = { ...zumba, id: 'd', name: 'Stretch', access: 'daytime', slots: [{ day: 3, start: '12:00', end: '13:00' }] };
  const statusOk = membershipStatus('a', '2026-11-20', [term({ planId: 'm3', endsOn: '2027-01-31' })], [], settings);
  const base = { member: member(), status: statusOk, plan: plans[1], bookings: [] as ClassBooking[], now: '2026-11-27T09:00' as const, settings };
  const booking = (over: Partial<ClassBooking>): ClassBooking =>
    ({ id: 'b', classId: 'z', date: '2026-11-30', memberId: 'x', status: 'booked', bookedAt: '2026-11-25T08:00', ...over });

  it('books when there is room, and stops duplicates and full classes', () => {
    expect(canBookClass({ ...base, cls: zumba, date: '2026-11-30' }).ok).toBe(true);
    const one = [booking({ memberId: 'a' })];
    expect(canBookClass({ ...base, cls: zumba, date: '2026-11-30', bookings: one })).toMatchObject({ reason: 'You are already booked.' });
    const full = [booking({}), booking({ id: 'b2', memberId: 'y' })];
    expect(canBookClass({ ...base, cls: zumba, date: '2026-11-30', bookings: full })).toMatchObject({ reason: 'Class is full.' });
  });

  it('respects the day, the booking window, ladies-only and off-peak rules', () => {
    expect(canBookClass({ ...base, cls: zumba, date: '2026-12-01' }).ok).toBe(false);
    expect(canBookClass({ ...base, cls: zumba, date: '2026-12-14' }).ok).toBe(false);
    expect(canBookClass({ ...base, cls: yoga, date: '2026-12-01' })).toMatchObject({ reason: 'This is a ladies-only class.' });
    const off = { ...base, plan: plans[3] };
    expect(canBookClass({ ...off, cls: zumba, date: '2026-11-30' }).ok).toBe(false);
    expect(canBookClass({ ...off, cls: day, date: '2026-12-02' }).ok).toBe(true);
  });

  it('blocks booking after three no-shows and limits late cancels', () => {
    const misses = ['2026-11-10', '2026-11-17', '2026-11-24'].map((date, i) => booking({ id: `n${i}`, memberId: 'a', date, status: 'noshow' }));
    expect(noShowBlock('a', '2026-11-27', misses, settings)).toBe('2026-12-01');
    expect(canBookClass({ ...base, cls: zumba, date: '2026-11-30', bookings: misses }).ok).toBe(false);
    expect(canCancel(booking({}), zumba, '2026-11-30T17:00', settings).ok).toBe(false);
    expect(canCancel(booking({}), zumba, '2026-11-30T15:00', settings).ok).toBe(true);
  });
});

describe('dashboard and reports', () => {
  const members = [member(), member({ id: 'b', memberNo: 'FL-0002', gender: 'f' }), member({ id: 'c', memberNo: 'FL-0003', joinedOn: '2026-10-01' })];
  const terms = [
    term(), // a: Nov, expiring at month end
    term({ id: 't2', memberId: 'b', planId: 'm12', startsOn: '2026-06-01', endsOn: '2027-05-31', chargeId: 'c2' }),
    term({ id: 't3', memberId: 'c', startsOn: '2026-10-01', endsOn: '2026-10-31', chargeId: 'c3' }), // c: lapsed
  ];
  const data: GymData = {
    members, terms, freezes: [],
    charges: [{ id: 'c1', memberId: 'a', kind: 'term', refId: 't1', label: '', amount: rupees(4500), dueOn: '2026-11-01' }],
    payments: [{ id: 'p', receiptNo: 'r', memberId: 'a', amount: rupees(4500), method: 'online', receivedBy: 'Online', at: '2026-11-01T08:00',
      allocations: [{ chargeId: 'c1', amount: rupees(4500) }] }],
    checkins: [
      { id: 'k1', memberId: 'a', at: '2026-11-27T06:10', result: 'allowed', reason: '' },
      { id: 'k2', memberId: 'b', at: '2026-11-27T18:30', result: 'allowed', reason: '' },
      { id: 'k3', memberId: 'c', at: '2026-11-27T18:40', result: 'denied', reason: '' },
    ],
  };

  it('computes the four KPIs from the ad', () => {
    expect(dashboardKpis(data, '2026-11-27', settings)).toEqual({ active: 2, frozen: 0, paidPct: 100, renewalsDue: 1, checkinsToday: 2 });
  });

  it('lists who to remind, soonest first', () => {
    const r = renewalTargets(data, '2026-11-27', settings);
    expect(r.map(x => [x.member.id, x.status.state])).toEqual([['c', 'expired'], ['a', 'expiring']]);
  });

  it('draws member growth and busy hours', () => {
    expect(memberGrowth(data, '2026-11-27', settings, 3).map(g => g.members)).toEqual([1, 2, 2]);
    const h = checkinsByHour(data.checkins, '2026-11-27');
    expect(h[6]).toBe(1);
    expect(h[18]).toBe(1);
  });

  it('measures retention for terms that ended', () => {
    expect(retention(data, '2026-10', '2026-11-27', settings)).toEqual({ renewed: 0, lapsed: 1, rate: 0 });
  });
});
