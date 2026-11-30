import { describe, expect, it } from 'vitest';
import {
  addMonths, allocate, arrearsAgeing, balances, collection, dueDateFor, generateFees, lessonAccess,
  periodRange, rankResults, receiptNo, reminderTargets, rupees, settleInFull, teacherPayouts,
  type Enrollment, type Fee, type Klass, type Lesson, type Payment, type Settings,
} from './index.ts';

const settings: Settings = { dueDay: 10, graceDays: 5, reminderEveryDays: 7, halfCardRounding: rupees(50) };

const klass = (over: Partial<Klass> = {}): Klass => ({
  id: 'phy', code: 'PHY27', subject: 'Physics', title: '2027 A/L Physics Theory', teacherId: 't1',
  batch: '2027 A/L', medium: 'sinhala', hall: 'Hall A', slots: [{ day: 6, start: '08:00', end: '11:00' }],
  monthlyFee: rupees(2500), teacherSharePct: 70, capacity: 120, active: true, ...over,
});

const enr = (over: Partial<Enrollment> = {}): Enrollment => ({
  id: 'e1', studentId: 's1', classId: 'phy', fromPeriod: '2026-09', concession: 'full', ...over,
});

let n = 0;
const newId = () => `id${++n}`;

describe('periods', () => {
  it('adds months across years', () => {
    expect(addMonths('2026-11', 2)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
  });
  it('lists an inclusive range', () => {
    expect(periodRange('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });
  it('clamps the due day to short months', () => {
    expect(dueDateFor('2027-02', 31)).toBe('2027-02-28');
  });
});

describe('generateFees', () => {
  const classes = [klass(), klass({ id: 'chem', monthlyFee: rupees(2250) })];

  it('creates one fee per active enrollment and is idempotent', () => {
    const enrollments = [enr(), enr({ id: 'e2', classId: 'chem' })];
    const first = generateFees('2026-11', { enrollments, classes, fees: [], settings, newId });
    expect(first).toHaveLength(2);
    expect(first[0]).toMatchObject({ amount: rupees(2500), dueOn: '2026-11-10' });
    expect(generateFees('2026-11', { enrollments, classes, fees: first, settings, newId })).toHaveLength(0);
  });

  it('applies half cards rounded up, and skips free cards', () => {
    const enrollments = [enr({ classId: 'chem', concession: 'half' }), enr({ id: 'e3', studentId: 's2', concession: 'free' })];
    const fees = generateFees('2026-11', { enrollments, classes, fees: [], settings, newId });
    expect(fees).toHaveLength(1);
    expect(fees[0]!.amount).toBe(rupees(1150)); // 1,125 rounds up to the next 50
  });

  it('respects join and leave months and inactive classes', () => {
    const enrollments = [enr({ fromPeriod: '2026-12' }), enr({ id: 'e2', classId: 'chem', toPeriod: '2026-10' })];
    expect(generateFees('2026-11', { enrollments, classes, fees: [], settings, newId })).toHaveLength(0);
    expect(generateFees('2026-12', {
      enrollments, classes: [klass({ active: false }), classes[1]!], fees: [], settings, newId,
    })).toHaveLength(0);
  });
});

describe('ledger', () => {
  const fees: Fee[] = [
    { id: 'f9', studentId: 's1', classId: 'phy', enrollmentId: 'e1', period: '2026-09', amount: rupees(2500), dueOn: '2026-09-10' },
    { id: 'f10', studentId: 's1', classId: 'phy', enrollmentId: 'e1', period: '2026-10', amount: rupees(2500), dueOn: '2026-10-10' },
    { id: 'f11', studentId: 's1', classId: 'phy', enrollmentId: 'e1', period: '2026-11', amount: rupees(2500), dueOn: '2026-11-10' },
  ];
  const pay = (over: Partial<Payment>): Payment => ({
    id: 'p', receiptNo: 'R', studentId: 's1', amount: 0, method: 'cash', receivedBy: 'Office', at: '2026-11-05T10:00', allocations: [], ...over,
  });

  it('derives paid / part / due / overdue', () => {
    const payments = [pay({ amount: rupees(3500), allocations: [{ feeId: 'f9', amount: rupees(2500) }, { feeId: 'f10', amount: rupees(1000) }] })];
    const b = balances(fees, payments, '2026-11-05');
    expect(b.get('f9')!.status).toBe('paid');
    expect(b.get('f10')).toMatchObject({ status: 'part', balance: rupees(1500) });
    expect(b.get('f11')!.status).toBe('due');
    expect(balances(fees, [], '2026-11-11').get('f11')!.status).toBe('overdue');
  });

  it('ignores voided payments', () => {
    const payments = [pay({ amount: rupees(2500), allocations: [{ feeId: 'f9', amount: rupees(2500) }], voidedAt: '2026-11-06T09:00' })];
    expect(balances(fees, payments, '2026-11-05').get('f9')!.status).toBe('overdue');
  });

  it('allocates oldest month first and reports leftovers', () => {
    const open = [...balances(fees, [], '2026-11-20').values()].reverse();
    const { allocations, left } = allocate(rupees(6000), open);
    expect(allocations).toEqual([
      { feeId: 'f9', amount: rupees(2500) },
      { feeId: 'f10', amount: rupees(2500) },
      { feeId: 'f11', amount: rupees(1000) },
    ]);
    expect(left).toBe(0);
    expect(allocate(rupees(9000), open).left).toBe(rupees(1500));
  });

  it('settles chosen fees in full', () => {
    const all = balances(fees, [pay({ amount: rupees(500), allocations: [{ feeId: 'f11', amount: rupees(500) }] })], '2026-11-20');
    expect(settleInFull(['f11', 'nope'], all)).toEqual([{ feeId: 'f11', amount: rupees(2000) }]);
  });

  it('formats receipt numbers', () => {
    expect(receiptNo('PL', '2026-11', 42)).toBe('PL-2611-0042');
  });
});

describe('reports', () => {
  const classes = [klass(), klass({ id: 'chem', teacherId: 't2', teacherSharePct: 60 })];
  const fees: Fee[] = [
    { id: 'a', studentId: 's1', classId: 'phy', enrollmentId: 'e1', period: '2026-11', amount: rupees(2500), dueOn: '2026-11-10' },
    { id: 'b', studentId: 's2', classId: 'phy', enrollmentId: 'e2', period: '2026-11', amount: rupees(2500), dueOn: '2026-11-10' },
    { id: 'c', studentId: 's1', classId: 'chem', enrollmentId: 'e3', period: '2026-09', amount: rupees(2000), dueOn: '2026-09-10' },
  ];
  const payments: Payment[] = [{
    id: 'p1', receiptNo: 'R1', studentId: 's1', amount: rupees(2500), method: 'cash', receivedBy: 'Office',
    at: '2026-11-04T09:00', allocations: [{ feeId: 'a', amount: rupees(2500) }],
  }];
  const all = balances(fees, payments, '2026-11-29');

  it('computes collection for a month', () => {
    expect(collection('2026-11', all.values())).toMatchObject({
      expected: rupees(5000), collected: rupees(2500), pct: 50, paidCount: 1, unpaidCount: 1,
    });
  });

  it('ages arrears', () => {
    expect(arrearsAgeing(all.values(), '2026-11-29')).toEqual({
      current: 0, d1to30: rupees(2500), d31to60: 0, d60plus: rupees(2000),
    });
  });

  it('splits payouts by teacher share', () => {
    expect(teacherPayouts('2026-11', payments, fees, classes).get('t1')).toEqual({
      teacherId: 't1', collected: rupees(2500), teacherShare: rupees(1750), instituteShare: rupees(750),
    });
  });
});

describe('rules', () => {
  const lesson: Lesson = { id: 'l1', classId: 'phy', period: '2026-11', title: 'Waves', kind: 'recording', postedOn: '2026-11-08' };
  const fee: Fee = { id: 'f', studentId: 's1', classId: 'phy', enrollmentId: 'e1', period: '2026-11', amount: rupees(2500), dueOn: '2026-11-10' };
  const ctx = (today: string, paid = false) => ({
    studentId: 's1', enrolled: true, freeCard: false, today, settings,
    balancesForStudent: [...balances([fee], paid ? [{
      id: 'p', receiptNo: 'R', studentId: 's1', amount: fee.amount, method: 'cash' as const, receivedBy: 'x', at: '2026-11-01T09:00',
      allocations: [{ feeId: 'f', amount: fee.amount }],
    }] : [], today).values()],
  });

  it('opens paid lessons and keeps unpaid ones open during grace days', () => {
    expect(lessonAccess(lesson, ctx('2026-11-20', true))).toEqual({ open: true, reason: 'paid' });
    expect(lessonAccess(lesson, ctx('2026-11-15'))).toEqual({ open: true, reason: 'grace' });
    expect(lessonAccess(lesson, ctx('2026-11-16'))).toEqual({ open: false, reason: 'unpaid' });
  });

  it('always opens for free cards and never for other classes', () => {
    expect(lessonAccess(lesson, { ...ctx('2026-12-30'), freeCard: true }).open).toBe(true);
    expect(lessonAccess(lesson, { ...ctx('2026-11-01'), enrolled: false }).reason).toBe('not-enrolled');
  });

  it('picks reminder targets and respects the reminder gap', () => {
    const all = balances([fee], [], '2026-11-20');
    expect(reminderTargets(all.values(), { today: '2026-11-20', settings, lastReminded: new Map() })).toHaveLength(1);
    expect(reminderTargets(all.values(), { today: '2026-11-20', settings, lastReminded: new Map([['s1', '2026-11-15']]) })).toHaveLength(0);
    expect(reminderTargets(all.values(), { today: '2026-11-09', settings, lastReminded: new Map() })).toHaveLength(0);
  });

  it('ranks ties together', () => {
    const exam = { id: 'x', classId: 'phy', title: 'Paper 1', date: '2026-11-20', maxMarks: 80, published: true };
    const ranks = rankResults(exam, [
      { examId: 'x', studentId: 'a', marks: 60 }, { examId: 'x', studentId: 'b', marks: 72 },
      { examId: 'x', studentId: 'c', marks: 60 }, { examId: 'x', studentId: 'd', marks: 40 },
    ]).map(r => [r.studentId, r.rank]);
    expect(ranks).toEqual([['b', 1], ['a', 2], ['c', 2], ['d', 4]]);
  });
});
