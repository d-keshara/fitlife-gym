// Store behaviour on top of the real FitLife seed (memory fallback, no browser needed).
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, colomboNow } from '@demo/engine-membership';
import {
  chargeBalances, dashboardKpis, effectiveTerms, isCurrent, memberGrowth, membershipStatus, paymentsSplit, slotOn,
} from '@demo/engine-gym';
import { store } from './store.ts';
import { buildSeed } from './seed.ts';

const today = () => colomboNow().date;
type Doc = Awaited<ReturnType<typeof store.snapshot>>;
const status = (doc: Doc, id: string) => membershipStatus(id, today(), doc.terms, doc.freezes, doc.settings);
const owed = (doc: Doc, id: string) =>
  [...chargeBalances(doc.charges.filter(c => c.memberId === id), doc.payments, today()).values()].filter(b => b.balance > 0);

beforeEach(async () => { await store.reset(); });

describe('FitLife seed', () => {
  it('is deterministic for the day', () => {
    const a = buildSeed();
    const b = buildSeed();
    expect(a.members.map(m => m.name)).toEqual(b.members.map(m => m.name));
    expect(a.payments.length).toBe(b.payments.length);
  });

  it('looks like a real gym', async () => {
    const doc = await store.snapshot();
    const k = dashboardKpis(doc, today(), doc.settings);
    expect(doc.members.length).toBe(330);
    expect(k.active).toBeGreaterThan(180);
    expect(k.active).toBeLessThan(300);
    expect(k.paidPct).toBeGreaterThan(80);
    expect(k.renewalsDue).toBeGreaterThan(10);
    expect(doc.freezes.some(f => f.from <= today() && today() <= f.to)).toBe(true);
    expect(doc.joins.filter(j => j.status === 'new')).toHaveLength(3);
    const growth = memberGrowth(doc, today(), doc.settings);
    expect(growth.at(-1)!.members).toBeGreaterThan(growth[0]!.members);
    expect(paymentsSplit(doc, today()).onlinePct).toBeGreaterThan(10);
  });

  it('keeps every row consistent with the rules', async () => {
    const doc = await store.snapshot();
    // terms of one member never overlap once freezes are applied
    for (const m of doc.members) {
      const eff = effectiveTerms(m.id, doc.terms, doc.freezes);
      for (let i = 1; i < eff.length; i++) expect(eff[i]!.start > eff[i - 1]!.end).toBe(true);
    }
    // nobody checked in outside opening hours, and men never in ladies-only hours
    const byId = new Map(doc.members.map(m => [m.id, m]));
    const allowed = doc.checkins.filter(c => c.result !== 'denied');
    expect(allowed.length).toBeGreaterThan(1500);
    expect(allowed.every(c => !c.reason.startsWith('Closed'))).toBe(true);
    expect(doc.checkins.filter(c => c.reason.startsWith('Ladies-only'))).toHaveLength(0);
    // class bookings respect capacity, ladies-only classes and the class days
    const classById = new Map(doc.classes.map(c => [c.id, c]));
    const groups = new Map<string, number>();
    for (const b of doc.bookings) {
      const cls = classById.get(b.classId)!;
      expect(slotOn(cls, b.date)).toBeDefined();
      if (cls.access === 'ladies') expect(byId.get(b.memberId)!.gender).toBe('f');
      if (b.status !== 'cancelled') groups.set(`${b.classId}|${b.date}`, (groups.get(`${b.classId}|${b.date}`) ?? 0) + 1);
    }
    for (const [k, n] of groups) expect(n).toBeLessThanOrEqual(classById.get(k.split('|')[0]!)!.capacity);
    // PT never books more sessions than the package has
    for (const p of doc.ptPurchases) {
      expect(doc.ptSessions.filter(s => s.purchaseId === p.id && s.status !== 'cancelled').length).toBeLessThanOrEqual(p.sessions);
    }
  });
});

describe('FitLife store', () => {
  it('renews with one tap: term, charge, receipt and WhatsApp receipt', async () => {
    let doc = await store.snapshot();
    const m = doc.members.find(x => status(doc, x.id).state === 'expiring')!;
    const before = status(doc, m.id);
    const r = await store.renewMembership({ memberId: m.id, planId: 'quarter', pay: { method: 'cash', receivedBy: 'Front desk' } });
    doc = await store.snapshot();
    expect(r.term.startsOn).toBe(addDays(before.expiresOn!, 1));
    expect(r.payment!.receiptNo).toMatch(/^FL-\d{4}-\d+$/);
    expect(owed(doc, m.id).find(b => b.charge.id === r.term.chargeId)).toBeUndefined();
    expect(status(doc, m.id).state).toBe('active');
    expect(doc.messages[0]!.template).toBe('gym_receipt');
  });

  it('starts a lapsed member again from today', async () => {
    const doc = await store.snapshot();
    const m = doc.members.find(x => status(doc, x.id).state === 'expired')!;
    const r = await store.renewMembership({ memberId: m.id, planId: 'monthly' });
    expect(r.term.startsOn).toBe(today());
    expect(r.charges).toHaveLength(1); // no second joining fee
  });

  it('freezes a long plan, moves the expiry, and refuses monthly plans', async () => {
    let doc = await store.snapshot();
    const long = doc.members.find(x => {
      const s = status(doc, x.id);
      return s.state === 'active' && (s.planId === 'half' || s.planId === 'annual') && !doc.freezes.some(f => f.memberId === x.id);
    })!;
    const before = status(doc, long.id).expiresOn!;
    await store.freeze({ memberId: long.id, from: addDays(today(), 1), days: 10, reason: 'Travel', actor: 'Desk' });
    doc = await store.snapshot();
    expect(status(doc, long.id).expiresOn).toBe(addDays(before, 10));
    expect(doc.messages[0]!.template).toBe('freeze_confirmed');
    const monthly = doc.members.find(x => status(doc, x.id).state === 'active' && status(doc, x.id).planId === 'monthly')!;
    await expect(store.freeze({ memberId: monthly.id, from: today(), days: 7, reason: '', actor: 'Desk' })).rejects.toThrow("can't be frozen");
  });

  it('records door scans with the decision', async () => {
    const doc = await store.snapshot();
    const woman = doc.members.find(x => x.gender === 'f' && status(doc, x.id).state === 'active' && status(doc, x.id).planId === 'monthly')!;
    const man = doc.members.find(x => x.gender === 'm' && isCurrent(status(doc, x.id)) && status(doc, x.id).planId !== 'offpeak')!;
    const tue = (() => { let d = today(); while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 2) d = addDays(d, 1); return d; })();
    // only check the rule on a day the membership still covers
    if (status(doc, man.id).expiresOn! >= tue) {
      const r = await store.checkIn(man.memberNo, `${tue}T10:00`);
      expect(r.decision.reason).toBe('Ladies-only hours until 11:30 am.');
    }
    const ok = await store.checkIn(woman.memberNo.toLowerCase(), `${today()}T${colomboNow().time < '05:00' ? '06:00' : '07:00'}`);
    expect(ok.member?.id).toBe(woman.id);
    expect((await store.checkIn('FL-9999')).decision.result).toBe('denied');
    // unknown cards are answered but not stored (there is no member to attach them to)
    expect((await store.snapshot()).checkins.length).toBe(doc.checkins.length + (status(doc, man.id).expiresOn! >= tue ? 2 : 1));
  });

  it('approves an online sign-up into a paid member with a welcome message', async () => {
    let doc = await store.snapshot();
    const join = doc.joins.find(j => j.status === 'new')!;
    const m = await store.approveJoin(join.id, 'Desk', { method: 'card', receivedBy: 'Front desk' });
    doc = await store.snapshot();
    expect(m.memberNo).toBe('FL-0331');
    expect(status(doc, m.id).state).toBe('active');
    expect(owed(doc, m.id)).toHaveLength(0);
    expect(doc.messages[0]!.template).toBe('gym_welcome');
  });

  it('sells PT, books a session and books a class', async () => {
    let doc = await store.snapshot();
    const m = doc.members.find(x => x.gender === 'f' && status(doc, x.id).state === 'active' && status(doc, x.id).planId !== 'offpeak')!;
    const { purchase } = await store.buyPt({ memberId: m.id, trainerId: 'tr-ishara', packageId: 'pt-8' });
    await store.bookPt({ purchaseId: purchase.id, at: `${addDays(today(), 2)}T07:00` });
    doc = await store.snapshot();
    expect(doc.ptSessions.filter(s => s.purchaseId === purchase.id)).toHaveLength(1);
    const yoga = doc.classes.find(c => c.id === 'cl-weekendyoga')!;
    let d = addDays(today(), 1);
    while (!slotOn(yoga, d)) d = addDays(d, 1);
    const already = doc.bookings.some(b => b.classId === yoga.id && b.date === d && b.memberId === m.id && b.status !== 'cancelled');
    const full = doc.bookings.filter(b => b.classId === yoga.id && b.date === d && b.status !== 'cancelled').length >= yoga.capacity;
    if (!already && !full && status(doc, m.id).expiresOn! >= d) {
      const b = await store.bookClass({ classId: yoga.id, date: d, memberId: m.id });
      expect(b.status).toBe('booked');
    }
  });

  it('sends the automatic reminders for today once, only to members 7 or 1 days from expiry', async () => {
    const first = await store.runAutoReminders();
    const doc = await store.snapshot();
    for (const msg of first) expect([7, 1]).toContain(status(doc, msg.memberId!).daysLeft);
    expect(await store.runAutoReminders()).toHaveLength(0);
    await store.updateSettings({ autoReminders: false });
    await store.reset();
    await store.updateSettings({ autoReminders: false });
    expect(await store.runAutoReminders()).toHaveLength(0);
  });

  it('sends renewal reminders as WhatsApp messages', async () => {
    const doc = await store.snapshot();
    const due = doc.members.filter(x => status(doc, x.id).state === 'expiring').slice(0, 5);
    const sent = await store.sendRenewalReminders(due.map(x => x.id));
    expect(sent).toHaveLength(due.length);
    expect(sent[0]!.body).toContain('fitlife.oreveon.com/pay/');
  });
});
