// The gym store: every FitLife screen reads and writes through this async
// interface. `createLocalGymStore` keeps data in the browser for demos; a
// Supabase adapter can implement the same interface for real clients.

import { colomboNow, periodOf, receiptNo, type Cents, type PayMethod } from '@demo/engine-membership';
import {
  allocateCharges, buyPt as buyPtRule, canBookClass, canBookPt, canCancel, canEnter, chargeBalances, effectiveTerms,
  membershipStatus, renew, requestFreeze, settleCharges, slotOn,
  type BodyLog, type Charge, type ChargeAllocation, type CheckIn, type ClassBooking, type DateKey, type Freeze,
  type GymClass, type GymPayment, type GymSettings, type Member, type Plan, type PtPackage, type PtPurchase,
  type PtSession, type PtStatus, type Term, type Trainer, type DoorDecision, type MembershipStatus,
} from '@demo/engine-gym';
import { gymTemplates, type Brand, type Message } from '@demo/notify';
import { createLocalDB, uid, type ChangeEvent, type LocalDoc } from './local.ts';

export interface GymConfig extends GymSettings {
  brand: Brand;
  receiptPrefix: string; // "FL"
  memberPrefix: string; // "FL"
  address: string;
  reminderDays: number[]; // days before expiry to remind, e.g. [7, 1]
  autoReminders: boolean;
}

export interface JoinRequest {
  id: string;
  submittedAt: string;
  status: 'new' | 'approved' | 'rejected';
  name: string;
  gender: 'f' | 'm';
  phone: string;
  dob?: DateKey;
  planId: string;
  emergency: { name: string; phone: string };
  healthNote?: string;
  consent: boolean;
  memberId?: string;
}

export interface GymAudit {
  at: string;
  actor: string;
  action: string;
  detail: string;
}

export interface GymDoc extends LocalDoc {
  settings: GymConfig;
  plans: Plan[];
  members: Member[];
  terms: Term[];
  freezes: Freeze[];
  charges: Charge[];
  payments: GymPayment[];
  checkins: CheckIn[];
  trainers: Trainer[];
  ptPackages: PtPackage[];
  ptPurchases: PtPurchase[];
  ptSessions: PtSession[];
  classes: GymClass[];
  bookings: ClassBooking[];
  bodyLogs: BodyLog[];
  joins: JoinRequest[];
  messages: Message[];
  audit: GymAudit[];
  counters: { receipt: number; member: number };
}

export interface GymPaymentInput {
  memberId: string;
  method: PayMethod;
  receivedBy: string;
  chargeIds?: string[]; // settle these in full...
  amount?: Cents; // ...or spread an amount over the oldest open charges
}

export interface CheckInOutcome {
  member?: Member;
  status?: MembershipStatus;
  decision: DoorDecision;
  checkin?: CheckIn;
}

export interface GymStore {
  snapshot(): Promise<GymDoc>;
  subscribe(fn: (e: ChangeEvent) => void): () => void;
  reset(): Promise<void>;

  saveMember(member: Member): Promise<Member>;
  /** Adds the next term; with `pay` it also takes the money and issues the receipt (one tap at the desk). */
  renewMembership(input: { memberId: string; planId: string; pay?: { method: PayMethod; receivedBy: string } }):
    Promise<{ term: Term; charges: Charge[]; payment?: GymPayment }>;
  recordPayment(input: GymPaymentInput): Promise<GymPayment>;
  voidPayment(id: string, reason: string, actor: string): Promise<void>;
  freeze(input: { memberId: string; from: DateKey; days: number; reason: string; actor: string }): Promise<Freeze>;
  cancelFreeze(id: string, actor: string): Promise<void>;

  /** Door scan by member number (QR) or id. Every scan of a known card is recorded, allowed or not. */
  checkIn(code: string, at?: string): Promise<CheckInOutcome>;
  sendRenewalReminders(memberIds: string[]): Promise<Message[]>;
  /** Today's automatic reminders (expiry in one of `reminderDays`); never sends the same one twice in a day. */
  runAutoReminders(): Promise<Message[]>;

  submitJoin(input: Omit<JoinRequest, 'id' | 'submittedAt' | 'status' | 'memberId'>): Promise<JoinRequest>;
  approveJoin(id: string, actor: string, pay?: { method: PayMethod; receivedBy: string }): Promise<Member>;
  rejectJoin(id: string, actor: string): Promise<void>;

  buyPt(input: { memberId: string; trainerId: string; packageId: string }): Promise<{ purchase: PtPurchase; charge: Charge }>;
  bookPt(input: { purchaseId: string; at: string }): Promise<PtSession>;
  setPtStatus(sessionId: string, status: PtStatus): Promise<void>;

  bookClass(input: { classId: string; date: DateKey; memberId: string }): Promise<ClassBooking>;
  cancelBooking(id: string): Promise<void>;
  markBooking(id: string, status: 'attended' | 'noshow'): Promise<void>;

  addBodyLog(log: Omit<BodyLog, 'id'>): Promise<BodyLog>;
  updateSettings(patch: Partial<GymConfig>): Promise<void>;
  savePlan(plan: Plan): Promise<Plan>;
}

const METHOD: Record<PayMethod, string> = {
  cash: 'cash', card: 'card', bank: 'bank transfer', online: 'online payment', lankaqr: 'LankaQR',
};
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const niceDate = (d: DateKey) => `${Number(d.slice(8))} ${MONTH[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

export function createLocalGymStore({ key, version, seed }: { key: string; version: number; seed: () => GymDoc }): GymStore {
  const today = () => colomboNow().date;
  const db = createLocalDB<GymDoc>({ key, version, today, seed });

  const draft = (): GymDoc => structuredClone(db.read());
  const commit = (doc: GymDoc, event: ChangeEvent) => db.write(doc, event);

  const find = <T extends { id: string }>(list: T[], id: string, what: string): T => {
    const x = list.find(i => i.id === id);
    if (!x) throw new Error(`${what} not found`);
    return x;
  };

  function audit(doc: GymDoc, actor: string, action: string, detail: string) {
    doc.audit.unshift({ at: colomboNow().stamp, actor, action, detail });
    doc.audit.length = Math.min(doc.audit.length, 300);
  }

  function message(doc: GymDoc, m: Omit<Message, 'id' | 'at' | 'status'>): Message {
    const msg: Message = { ...m, id: uid('m'), at: colomboNow().stamp, status: 'sent' };
    doc.messages.unshift(msg);
    doc.messages.length = Math.min(doc.messages.length, 600);
    return msg;
  }

  const statusOf = (doc: GymDoc, memberId: string, day = today()) =>
    membershipStatus(memberId, day, doc.terms, doc.freezes, doc.settings);

  /** Takes a payment against the given allocations and sends the receipt. */
  function pay(doc: GymDoc, member: Member, allocations: ChargeAllocation[], method: PayMethod, receivedBy: string): GymPayment {
    const amount = allocations.reduce((t, a) => t + a.amount, 0);
    if (amount <= 0) throw new Error('Nothing to pay');
    const now = colomboNow();
    doc.counters.receipt += 1;
    const payment: GymPayment = {
      id: uid('p'), receiptNo: receiptNo(doc.settings.receiptPrefix, periodOf(now.date), doc.counters.receipt),
      memberId: member.id, amount, method, receivedBy, at: now.stamp, allocations,
    };
    doc.payments.push(payment);
    message(doc, {
      memberId: member.id, channel: 'whatsapp', template: 'gym_receipt', to: member.phone,
      body: gymTemplates.gym_receipt(doc.settings.brand, {
        name: member.name, receiptNo: payment.receiptNo, amount, method: METHOD[method],
        items: allocations.map(a => doc.charges.find(c => c.id === a.chargeId)?.label ?? ''),
      }),
    });
    audit(doc, receivedBy, 'payment', `${payment.receiptNo} · ${member.name} · ${amount / 100}`);
    return payment;
  }

  function addTerm(doc: GymDoc, member: Member, plan: Plan) {
    const { term, charges } = renew({
      member, plan, today: today(), terms: doc.terms, freezes: doc.freezes, settings: doc.settings, newId: () => uid('t'),
    });
    doc.terms.push(term);
    doc.charges.push(...charges);
    return { term, charges };
  }

  return {
    async snapshot() { return db.read(); },
    subscribe: fn => db.subscribe(fn),
    async reset() { db.reset(); },

    async saveMember(member) {
      const doc = draft();
      const i = doc.members.findIndex(m => m.id === member.id);
      if (i >= 0) doc.members[i] = member;
      else {
        doc.counters.member += 1;
        member = { ...member, id: member.id || uid('u'), memberNo: `${doc.settings.memberPrefix}-${String(doc.counters.member).padStart(4, '0')}` };
        doc.members.push(member);
      }
      commit(doc, { type: 'member', id: member.id });
      return member;
    },

    async renewMembership({ memberId, planId, pay: p }) {
      const doc = draft();
      const member = find(doc.members, memberId, 'Member');
      const plan = find(doc.plans, planId, 'Plan');
      const { term, charges } = addTerm(doc, member, plan);
      let payment: GymPayment | undefined;
      if (p) {
        const all = chargeBalances(doc.charges, doc.payments, today());
        payment = pay(doc, member, settleCharges(charges.map(c => c.id), all), p.method, p.receivedBy);
      }
      audit(doc, p?.receivedBy ?? 'Front desk', 'renewal', `${member.memberNo} · ${plan.name} from ${term.startsOn}`);
      commit(doc, { type: 'renewal', id: term.id, memberId });
      return { term, charges, payment };
    },

    async recordPayment({ memberId, method, receivedBy, chargeIds, amount }) {
      const doc = draft();
      const member = find(doc.members, memberId, 'Member');
      const all = chargeBalances(doc.charges.filter(c => c.memberId === memberId), doc.payments, today());
      let allocations: ChargeAllocation[];
      if (chargeIds) allocations = settleCharges(chargeIds, all);
      else {
        const r = allocateCharges(amount ?? 0, [...all.values()]);
        if (r.left > 0) throw new Error('Amount is more than the member owes');
        allocations = r.allocations;
      }
      const payment = pay(doc, member, allocations, method, receivedBy);
      commit(doc, { type: 'payment', id: payment.id, memberId });
      return payment;
    },

    async voidPayment(id, reason, actor) {
      const doc = draft();
      const p = find(doc.payments, id, 'Payment');
      if (p.voidedAt) return;
      p.voidedAt = colomboNow().stamp;
      p.voidReason = reason;
      audit(doc, actor, 'void', `${p.receiptNo} · ${reason}`);
      commit(doc, { type: 'void', id });
    },

    async freeze({ memberId, from, days, reason, actor }) {
      const doc = draft();
      const member = find(doc.members, memberId, 'Member');
      const r = requestFreeze({
        memberId, from, days, reason, today: today(), plans: doc.plans, terms: doc.terms, freezes: doc.freezes,
        settings: doc.settings, newId: () => uid('z'),
      });
      if (!r.ok) throw new Error(r.reason);
      doc.freezes.push(r.freeze);
      const until = statusOf(doc, memberId, from).expiresOn ?? from;
      message(doc, {
        memberId, channel: 'whatsapp', template: 'freeze_confirmed', to: member.phone,
        body: gymTemplates.freeze_confirmed(doc.settings.brand, { name: member.name, from: niceDate(r.freeze.from), to: niceDate(r.freeze.to), until: niceDate(until) }),
      });
      audit(doc, actor, 'freeze', `${member.memberNo} · ${days} days from ${from}`);
      commit(doc, { type: 'freeze', id: r.freeze.id, memberId });
      return r.freeze;
    },

    async cancelFreeze(id, actor) {
      const doc = draft();
      const f = find(doc.freezes, id, 'Freeze');
      const t = today();
      if (f.from > t) doc.freezes = doc.freezes.filter(x => x.id !== id);
      else if (f.to >= t) f.to = t; // ends today: the unused days come back
      audit(doc, actor, 'freeze ended', `${f.memberId} · ${f.from}`);
      commit(doc, { type: 'freeze', id, memberId: f.memberId });
    },

    async checkIn(code, at) {
      const doc = draft();
      const stamp = at ?? colomboNow().stamp;
      const c = code.trim().toUpperCase();
      const member = doc.members.find(m => m.memberNo.toUpperCase() === c || m.id === code);
      if (!member) return { decision: { result: 'denied', reason: 'Card not recognised. Please see the front desk.' } };
      const status = statusOf(doc, member.id, stamp.slice(0, 10));
      const plan = doc.plans.find(p => p.id === status.planId);
      const decision = canEnter({ member, status, plan, at: stamp, settings: doc.settings });
      const checkin: CheckIn = { id: uid('k'), memberId: member.id, at: stamp, result: decision.result, reason: decision.reason };
      doc.checkins.push(checkin);
      commit(doc, { type: 'checkin', id: checkin.id, memberId: member.id, result: decision.result });
      return { member, status, decision, checkin };
    },

    async sendRenewalReminders(memberIds) {
      const doc = draft();
      const sent: Message[] = [];
      for (const id of memberIds) {
        const member = doc.members.find(m => m.id === id);
        if (!member) continue;
        const s = statusOf(doc, id);
        if (!s.expiresOn) continue;
        const plan = doc.plans.find(p => p.id === s.planId);
        const body = s.daysLeft >= 0
          ? gymTemplates.renewal_due(doc.settings.brand, { name: member.name, memberNo: member.memberNo, plan: plan?.name ?? '', until: niceDate(s.expiresOn), days: s.daysLeft })
          : gymTemplates.expired(doc.settings.brand, { name: member.name, memberNo: member.memberNo, on: niceDate(s.expiresOn) });
        sent.push(message(doc, { memberId: id, channel: 'whatsapp', template: s.daysLeft >= 0 ? 'renewal_due' : 'expired', to: member.phone, body }));
      }
      audit(doc, 'Front desk', 'reminders', `${sent.length} WhatsApp reminders`);
      commit(doc, { type: 'messages', count: sent.length });
      return sent;
    },

    async runAutoReminders() {
      const current = db.read();
      if (!current.settings.autoReminders) return [];
      const t = today();
      const sentToday = new Set(current.messages.filter(x => x.at.startsWith(t) && x.template === 'renewal_due').map(x => x.memberId));
      const due = current.members.filter(mem => {
        if (mem.status !== 'active' || sentToday.has(mem.id)) return false;
        const st = membershipStatus(mem.id, t, current.terms, current.freezes, current.settings);
        return (st.state === 'active' || st.state === 'expiring') && current.settings.reminderDays.includes(st.daysLeft);
      });
      if (!due.length) return [];
      const doc = draft();
      const sent: Message[] = [];
      for (const mem of due) {
        const st = statusOf(doc, mem.id);
        const plan = doc.plans.find(p => p.id === st.planId);
        sent.push(message(doc, {
          memberId: mem.id, channel: 'whatsapp', template: 'renewal_due', to: mem.phone,
          body: gymTemplates.renewal_due(doc.settings.brand, { name: mem.name, memberNo: mem.memberNo, plan: plan?.name ?? '', until: niceDate(st.expiresOn!), days: st.daysLeft }),
        }));
      }
      audit(doc, 'System', 'auto reminders', `${sent.length} WhatsApp reminders`);
      commit(doc, { type: 'messages', count: sent.length, auto: true });
      return sent;
    },

    async submitJoin(input) {
      const doc = draft();
      if (!input.consent) throw new Error('Consent is required');
      const join: JoinRequest = { ...input, id: uid('j'), submittedAt: colomboNow().stamp, status: 'new' };
      doc.joins.unshift(join);
      message(doc, {
        channel: 'whatsapp', template: 'join_received', to: input.phone,
        body: gymTemplates.join_received(doc.settings.brand, { name: input.name }),
      });
      commit(doc, { type: 'join', id: join.id });
      return join;
    },

    async approveJoin(id, actor, p) {
      const doc = draft();
      const join = find(doc.joins, id, 'Sign-up');
      if (join.status !== 'new') throw new Error('Already handled');
      doc.counters.member += 1;
      const member: Member = {
        id: uid('u'), memberNo: `${doc.settings.memberPrefix}-${String(doc.counters.member).padStart(4, '0')}`,
        name: join.name, gender: join.gender, phone: join.phone, dob: join.dob, emergency: join.emergency,
        joinedOn: today(), status: 'active', healthNote: join.healthNote,
      };
      doc.members.push(member);
      const plan = find(doc.plans, join.planId, 'Plan');
      const { term, charges } = addTerm(doc, member, plan);
      if (p) {
        const all = chargeBalances(doc.charges, doc.payments, today());
        pay(doc, member, settleCharges(charges.map(c => c.id), all), p.method, p.receivedBy);
      }
      join.status = 'approved';
      join.memberId = member.id;
      message(doc, {
        memberId: member.id, channel: 'whatsapp', template: 'gym_welcome', to: member.phone,
        body: gymTemplates.gym_welcome(doc.settings.brand, { name: member.name, memberNo: member.memberNo, plan: plan.name, until: niceDate(term.endsOn) }),
      });
      audit(doc, actor, 'new member', `${member.memberNo} · ${member.name}`);
      commit(doc, { type: 'member', id: member.id });
      return member;
    },

    async rejectJoin(id, actor) {
      const doc = draft();
      const join = find(doc.joins, id, 'Sign-up');
      join.status = 'rejected';
      audit(doc, actor, 'sign-up rejected', join.name);
      commit(doc, { type: 'join', id });
    },

    async buyPt({ memberId, trainerId, packageId }) {
      const doc = draft();
      const r = buyPtRule({
        member: find(doc.members, memberId, 'Member'), trainer: find(doc.trainers, trainerId, 'Trainer'),
        pkg: find(doc.ptPackages, packageId, 'Package'), today: today(), newId: () => uid('pt'),
      });
      doc.ptPurchases.push(r.purchase);
      doc.charges.push(r.charge);
      commit(doc, { type: 'pt', id: r.purchase.id, memberId });
      return r;
    },

    async bookPt({ purchaseId, at }) {
      const doc = draft();
      const purchase = find(doc.ptPurchases, purchaseId, 'PT package');
      const check = canBookPt(purchase, doc.ptSessions, at.slice(0, 10));
      if (!check.ok) throw new Error(check.reason);
      const session: PtSession = { id: uid('ps'), purchaseId, memberId: purchase.memberId, trainerId: purchase.trainerId, at, status: 'booked' };
      doc.ptSessions.push(session);
      const member = find(doc.members, purchase.memberId, 'Member');
      const trainer = find(doc.trainers, purchase.trainerId, 'Trainer');
      message(doc, {
        memberId: member.id, channel: 'whatsapp', template: 'pt_reminder', to: member.phone,
        body: gymTemplates.pt_reminder(doc.settings.brand, { name: member.name, trainer: trainer.name, when: `${niceDate(at.slice(0, 10))} at ${at.slice(11, 16)}` }),
      });
      commit(doc, { type: 'pt', id: session.id, memberId: member.id });
      return session;
    },

    async setPtStatus(sessionId, status) {
      const doc = draft();
      find(doc.ptSessions, sessionId, 'Session').status = status;
      commit(doc, { type: 'pt', id: sessionId });
    },

    async bookClass({ classId, date, memberId }) {
      const doc = draft();
      const cls = find(doc.classes, classId, 'Class');
      const member = find(doc.members, memberId, 'Member');
      const status = statusOf(doc, memberId);
      const plan = doc.plans.find(p => p.id === status.planId);
      const now = colomboNow().stamp;
      const check = canBookClass({ cls, date, member, status, plan, bookings: doc.bookings, now, settings: doc.settings });
      if (!check.ok) throw new Error(check.reason);
      const booking: ClassBooking = { id: uid('b'), classId, date, memberId, status: 'booked', bookedAt: now };
      doc.bookings.push(booking);
      const slot = slotOn(cls, date)!;
      message(doc, {
        memberId, channel: 'whatsapp', template: 'class_booked', to: member.phone,
        body: gymTemplates.class_booked(doc.settings.brand, { name: member.name, klass: cls.name, when: `${niceDate(date)} at ${slot.start}` }),
      });
      commit(doc, { type: 'booking', id: booking.id, memberId });
      return booking;
    },

    async cancelBooking(id) {
      const doc = draft();
      const b = find(doc.bookings, id, 'Booking');
      const check = canCancel(b, find(doc.classes, b.classId, 'Class'), colomboNow().stamp, doc.settings);
      if (!check.ok) throw new Error(check.reason);
      b.status = 'cancelled';
      commit(doc, { type: 'booking', id, memberId: b.memberId });
    },

    async markBooking(id, status) {
      const doc = draft();
      find(doc.bookings, id, 'Booking').status = status;
      commit(doc, { type: 'booking', id });
    },

    async addBodyLog(input) {
      const doc = draft();
      const log: BodyLog = { ...input, id: uid('bl') };
      doc.bodyLogs.push(log);
      commit(doc, { type: 'body', id: log.id, memberId: log.memberId });
      return log;
    },

    async updateSettings(patch) {
      const doc = draft();
      doc.settings = { ...doc.settings, ...patch };
      audit(doc, 'Owner', 'settings changed', Object.keys(patch).join(', '));
      commit(doc, { type: 'settings' });
    },

    async savePlan(plan) {
      const doc = draft();
      const p = { ...plan, id: plan.id || uid('pl') };
      const i = doc.plans.findIndex(x => x.id === p.id);
      if (i >= 0) doc.plans[i] = p;
      else doc.plans.push(p);
      audit(doc, 'Owner', 'plan saved', `${p.name}: LKR ${(p.price / 100).toLocaleString('en-LK')}${p.active ? '' : ' (off sale)'}`);
      commit(doc, { type: 'plan', id: p.id });
      return p;
    },
  };
}

/** Effective (freeze-adjusted) terms for a member, newest first: handy for the member drawer. */
export const termsForMember = (doc: GymDoc, memberId: string) => effectiveTerms(memberId, doc.terms, doc.freezes).reverse();
