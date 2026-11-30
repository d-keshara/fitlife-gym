// Sample data for the FitLife demo, rebuilt every day relative to "today" in
// Colombo: six months of joins, renewals and lapses, four weeks of door
// check-ins with real gym peaks, PT packages, class bookings and body logs.
// Deterministic for a given day, so every visitor sees the same gym.

import { hashString, mulberry32, niceDate, type GymDoc, type JoinRequest } from '@demo/data';
import { addDays, colomboNow, daysBetween, periodOf, receiptNo, weekday, type PayMethod } from '@demo/engine-membership';
import {
  canEnter, isCurrent, membershipStatus, slotOn, termEndDate,
  type BodyLog, type Charge, type CheckIn, type ClassBooking, type DateKey, type Freeze, type GymPayment, type Member,
  type MembershipStatus, type Plan, type PtPurchase, type PtSession, type Term,
} from '@demo/engine-gym';
import { gymTemplates, type Message } from '@demo/notify';
import { classes, gym, plans, ptPackages, STORE_VERSION, trainers } from '../config.ts';

const womenNames = ['Nimali', 'Tharushi', 'Hasini', 'Sanduni', 'Dilini', 'Kavindi', 'Sachini', 'Imasha', 'Nethmi', 'Piumi', 'Chamodi',
  'Hiruni', 'Rashmi', 'Anjali', 'Sewwandi', 'Oshadi', 'Gayani', 'Madhavi', 'Thilini', 'Ishani', 'Upeksha', 'Dulani', 'Nadeeka', 'Shashini'];
const menNames = ['Kasun', 'Ravindu', 'Sahan', 'Malith', 'Anjana', 'Dinuka', 'Isuru', 'Chamath', 'Pasindu', 'Sandun', 'Lakshan', 'Thisara',
  'Nuwan', 'Pradeep', 'Chathura', 'Lahiru', 'Dulaj', 'Ramesh', 'Akila', 'Kavinda', 'Tharindu', 'Supun', 'Gihan', 'Asanka'];
const surnames = ['Perera', 'Silva', 'Fernando', 'Dissanayake', 'Bandara', 'Wickramasinghe', 'Jayawardena', 'Rathnayake', 'Herath',
  'Gunawardena', 'Senanayake', 'Kumara', 'Wijesinghe', 'Ekanayake', 'Abeysinghe', 'Karunaratne', 'Samarasinghe', 'Liyanage',
  'Weerasinghe', 'Pathirana', 'Amarasinghe', 'Jayasuriya', 'Kulathunga', 'Madushanka', 'Rajapaksha', 'Hettiarachchi'];
const otherNames: [string, 'f' | 'm'][] = [['Mohamed Rizwan', 'm'], ['Fathima Rifka', 'f'], ['Ahamed Nifras', 'm'], ['Suresh Kumar', 'm'],
  ['Priya Selvaraj', 'f'], ['Kavitha Ramesh', 'f'], ['Mohamed Imran', 'm'], ['Fathima Shifana', 'f'], ['Arun Prakash', 'm']];
const relations = ['Wife', 'Husband', 'Mother', 'Father', 'Brother', 'Sister'];
const healthNotes = ['Knee injury in 2025, avoid deep squats', 'Asthma, carries an inhaler', 'High blood pressure, on medication',
  'Lower back pain, no heavy deadlifts', 'Diabetic, keep a snack at the desk', 'Recovering from a shoulder sprain'];

const METHODS: [PayMethod, number][] = [['cash', 0.42], ['card', 0.14], ['bank', 0.09], ['online', 0.21], ['lankaqr', 0.14]];

export function buildSeed(): GymDoc {
  const now = colomboNow();
  const today = now.date;
  const rand = mulberry32(hashString(`fitlife:${today}`));
  const chance = (p: number) => rand() < p;
  const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const weighted = <T,>(xs: [T, number][]): T => {
    let r = rand() * xs.reduce((s, [, w]) => s + w, 0);
    for (const [x, w] of xs) if ((r -= w) <= 0) return x;
    return xs.at(-1)![0];
  };
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = (from: string, to: string) => {
    const [fh, fm] = from.split(':').map(Number) as [number, number];
    const [th, tm] = to.split(':').map(Number) as [number, number];
    const t = int(fh * 60 + fm, th * 60 + tm);
    return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
  };
  let seq = 0;
  const id = (p: string) => `${p}${(++seq).toString(36)}`;
  const planById = new Map(plans.map(p => [p.id, p]));

  const members: Member[] = [];
  const terms: Term[] = [];
  const charges: Charge[] = [];
  const payments: Omit<GymPayment, 'receiptNo'>[] = [];
  const freezes: Freeze[] = [];

  const payFor = (memberId: string, items: Charge[], at: string) => {
    const amount = items.reduce((s, c) => s + c.amount, 0);
    payments.push({
      id: id('p'), memberId, amount, method: weighted(METHODS), receivedBy: 'Front desk', at,
      allocations: items.map(c => ({ chargeId: c.id, amount: c.amount })),
    });
  };
  const deskTime = (date: DateKey) => (weekday(date) === 0 ? time('06:30', '11:30') : weighted([[time('05:30', '08:30'), 0.4], [time('16:30', '20:45'), 0.6]]));
  const payAt = (due: DateKey, notBefore?: DateKey) => {
    let d = addDays(due, int(-3, 2));
    if (notBefore && d < notBefore) d = notBefore;
    if (d > today) d = today;
    let t = deskTime(d);
    if (d === today && t > now.time) {
      // spread between opening and now, from a hash so the random stream (and every name) stays the same all day
      const open = 330, nowMin = Number(now.time.slice(0, 2)) * 60 + Number(now.time.slice(3, 5));
      const at = nowMin <= open ? open : open + (hashString(`${due}:${seq}`) % (nowMin - open));
      t = `${pad(Math.floor(at / 60))}:${pad(at % 60)}`;
    }
    return `${d}T${t}`;
  };

  // ---- members and their terms -------------------------------------------
  const N = 330;
  for (let i = 0; i < N; i++) {
    let name: string;
    let gender: 'f' | 'm';
    if (chance(0.06)) [name, gender] = pick(otherNames);
    else {
      gender = chance(0.42) ? 'f' : 'm';
      name = `${pick(gender === 'f' ? womenNames : menNames)} ${pick(surnames)}`;
    }
    const old = chance(0.42);
    const joinedOn = i < 3 ? addDays(today, -i) : old ? addDays(today, -int(200, 700)) : addDays(today, -int(0, 183));
    const member: Member = {
      id: id('u'), memberNo: '', name, gender, phone: `07${pick([0, 1, 2, 5, 6, 7, 8])} 000 ${int(1000, 9999)}`,
      dob: addDays(today, -int(18 * 365, 55 * 365)),
      emergency: { name: `${pick(gender === 'f' ? menNames : womenNames)} ${name.split(' ').at(-1)} (${pick(relations)})`, phone: `07${pick([0, 1, 2, 5, 6, 7, 8])} 000 ${int(1000, 9999)}` },
      joinedOn, status: 'active', healthNote: chance(0.08) ? pick(healthNotes) : undefined,
    };
    members.push(member);

    let planId = weighted<string>(gender === 'f'
      ? [['monthly', 0.42], ['quarter', 0.22], ['half', 0.1], ['annual', 0.1], ['offpeak', 0.16]]
      : [['monthly', 0.5], ['quarter', 0.22], ['half', 0.1], ['annual', 0.12], ['offpeak', 0.06]]);
    let start = old ? addDays(today, -200 - int(0, 25)) : joinedOn;
    let first = !old;
    while (start <= today) {
      const plan = planById.get(planId)!;
      const end = termEndDate(start, plan.months);
      const termId = id('t');
      const charge: Charge = {
        id: id('c'), memberId: member.id, kind: 'term', refId: termId, amount: plan.price, dueOn: start,
        label: `${plan.name} (${niceDate(start)} - ${niceDate(end)})`,
      };
      terms.push({ id: termId, memberId: member.id, planId, startsOn: start, endsOn: end, chargeId: charge.id });
      charges.push(charge);
      const items = [charge];
      if (first && plan.joiningFee > 0) {
        const j: Charge = { id: id('c'), memberId: member.id, kind: 'joining', refId: plan.id, amount: plan.joiningFee, dueOn: start, label: 'Joining fee' };
        charges.push(j);
        items.push(j);
      }
      first = false;
      // most pay on time; a few this month still owe
      const recent = daysBetween(start, today) <= 20;
      if (start > today ? chance(0.8) : chance(recent ? 0.88 : 0.995)) payFor(member.id, items, payAt(start, items.length > 1 ? start : undefined));

      if (end >= today) {
        // early renewal already done for some who expire within a week
        if (daysBetween(today, end) <= 6 && chance(0.25)) {
          const next = addDays(end, 1);
          const p = planById.get(planId)!;
          const t2 = id('t');
          const c2: Charge = { id: id('c'), memberId: member.id, kind: 'term', refId: t2, amount: p.price, dueOn: next,
            label: `${p.name} (${niceDate(next)} - ${niceDate(termEndDate(next, p.months))})` };
          terms.push({ id: t2, memberId: member.id, planId, startsOn: next, endsOn: termEndDate(next, p.months), chargeId: c2.id });
          charges.push(c2);
          if (chance(0.85)) payFor(member.id, [c2], payAt(today));
        }
        break;
      }
      if (daysBetween(end, today) <= gym.graceDays && chance(0.55)) break; // not renewed yet (grace or about to lapse)
      const stays = chance(plan.months === 1 ? 0.8 : 0.86);
      if (!stays) {
        if (!chance(0.25)) break; // gone
        start = addDays(end, int(12, 60)); // comes back after a break
      } else start = addDays(end, 1);
      if (chance(0.08) && planId === 'monthly') planId = 'quarter'; // upgrades
    }
  }

  // member numbers in joining order
  members.sort((a, b) => a.joinedOn.localeCompare(b.joinedOn) || a.id.localeCompare(b.id));
  members.forEach((m, i) => { m.memberNo = `${gym.memberPrefix}-${String(i + 1).padStart(4, '0')}`; });

  const termsBy = new Map<string, Term[]>();
  for (const t of terms) termsBy.set(t.memberId, [...(termsBy.get(t.memberId) ?? []), t]);

  // ---- freezes: some past ones, two members frozen right now -------------
  const longTerms = terms.filter(t => planById.get(t.planId)!.freezeDaysPerYear > 0);
  for (const t of longTerms) {
    if (freezes.some(f => f.memberId === t.memberId)) continue;
    const frozenNow = freezes.filter(f => f.from <= today && today <= f.to).length < 2 && t.startsOn < addDays(today, -10) && t.endsOn > addDays(today, 30);
    if (frozenNow) {
      freezes.push({ id: id('z'), memberId: t.memberId, termId: t.id, from: addDays(today, -3), to: addDays(today, 8), reason: pick(['Travelling abroad', 'Knee injury', 'Exams']) });
    } else if (chance(0.06) && t.endsOn < today && daysBetween(t.startsOn, t.endsOn) > 60) {
      const from = addDays(t.startsOn, int(10, 40));
      freezes.push({ id: id('z'), memberId: t.memberId, termId: t.id, from, to: addDays(from, int(7, 13)), reason: pick(['Travelling', 'Illness', 'Work trip', 'Family event']) });
    }
  }
  const freezesBy = new Map<string, Freeze[]>();
  for (const f of freezes) freezesBy.set(f.memberId, [...(freezesBy.get(f.memberId) ?? []), f]);

  const statusCache = new Map<string, MembershipStatus>();
  const statusOn = (m: Member, d: DateKey) => {
    const k = `${m.id}|${d}`;
    let s = statusCache.get(k);
    if (!s) {
      s = membershipStatus(m.id, d, termsBy.get(m.id) ?? [], freezesBy.get(m.id) ?? [], gym);
      statusCache.set(k, s);
    }
    return s;
  };
  const planOf = (s: MembershipStatus): Plan | undefined => (s.planId ? planById.get(s.planId) : undefined);

  // ---- door check-ins: last 4 full weeks --------------------------------------
  const checkins: CheckIn[] = [];
  const visitRate = new Map(members.map(m => [m.id, chance(0.15) ? 0.02 + rand() * 0.05 : (1.5 + rand() * 3.5) / 7]));
  const visitTime = (m: Member, plan: Plan | undefined, d: DateKey): string | undefined => {
    const wd = weekday(d);
    if (wd === 0) return time('06:15', '11:40');
    if (plan?.access === 'offpeak') {
      if (wd === 6) return undefined;
      return m.gender === 'f' ? time('09:05', '15:45') : time('11:35', '14:50');
    }
    if (m.gender === 'f') return weighted([[time('05:20', '08:15'), 0.35], [time('09:35', '11:10'), 0.15], [time('15:05', '16:40'), 0.1], [time('17:05', '20:20'), 0.4]]);
    return weighted([[time('05:10', '08:30'), 0.45], [time('12:00', '14:30'), 0.08], [time('17:05', '21:15'), 0.47]]);
  };
  for (let d = addDays(today, -28); d <= today; d = addDays(d, 1)) {
    for (const m of members) {
      const s = statusOn(m, d);
      if (!isCurrent(s)) continue;
      if (!chance(visitRate.get(m.id)! * (weekday(d) === 0 ? 0.5 : 1))) continue;
      const t = visitTime(m, planOf(s), d);
      if (!t || (d === today && t > now.time)) continue;
      const at = `${d}T${t}`;
      const decision = canEnter({ member: m, status: s, plan: planOf(s), at, settings: gym });
      checkins.push({ id: id('k'), memberId: m.id, at, result: decision.result, reason: decision.reason });
    }
    // a couple of lapsed members trying their card each day
    const lapsed = members.filter(m => statusOn(m, d).state === 'expired' && -statusOn(m, d).daysLeft <= 30);
    for (let i = 0; i < Math.min(2, lapsed.length); i++) {
      const m = pick(lapsed);
      const t = weekday(d) === 0 ? time('07:00', '11:30') : time('17:10', '20:30');
      if (d === today && t > now.time) continue;
      const at = `${d}T${t}`;
      const decision = canEnter({ member: m, status: statusOn(m, d), plan: planOf(statusOn(m, d)), at, settings: gym });
      checkins.push({ id: id('k'), memberId: m.id, at, result: decision.result, reason: decision.reason });
    }
  }
  checkins.sort((a, b) => a.at.localeCompare(b.at));

  // ---- personal training -------------------------------------------------
  const ptPurchases: PtPurchase[] = [];
  const ptSessions: PtSession[] = [];
  const bodyLogs: BodyLog[] = [];
  const trainerSlots = ['06:00', '07:00', '08:00', '16:00', '17:00', '18:00', '19:00', '20:00'];
  const busy = new Set<string>();
  const current = members.filter(m => isCurrent(statusOn(m, today)) && planOf(statusOn(m, today))?.access === 'full');
  const ptClients = [...current].sort(() => rand() - 0.5).slice(0, 40);
  for (const m of ptClients) {
    const female = m.gender === 'f';
    const trainer = female ? (chance(0.7) ? pick(trainers.filter(t => t.gender === 'f')) : pick(trainers)) : pick(trainers.filter(t => t.id !== 'tr-nadeesha'));
    const pkg = weighted([[ptPackages[1]!, 0.55], [ptPackages[2]!, 0.3], [ptPackages[0]!, 0.15]]);
    const boughtOn = addDays(today, -int(0, pkg.validDays - 3));
    const purchaseId = id('pt');
    const charge: Charge = { id: id('c'), memberId: m.id, kind: 'pt', refId: purchaseId, amount: pkg.price, dueOn: boughtOn,
      label: `PT: ${pkg.name} with ${trainer.name}` };
    charges.push(charge);
    if (chance(0.9)) payFor(m.id, [charge], payAt(boughtOn));
    const purchase: PtPurchase = { id: purchaseId, memberId: m.id, trainerId: trainer.id, packageId: pkg.id, sessions: pkg.sessions,
      price: pkg.price, boughtOn, expiresOn: addDays(boughtOn, pkg.validDays - 1), chargeId: charge.id };
    ptPurchases.push(purchase);
    const days = [pick([1, 2, 3]), pick([4, 5, 6])];
    const pref = int(0, trainerSlots.length - 1);
    let used = 0;
    for (let d = addDays(boughtOn, 1); d <= purchase.expiresOn && d <= addDays(today, 7) && used < pkg.sessions; d = addDays(d, 1)) {
      if (!days.includes(weekday(d))) continue;
      let slot: string | undefined;
      for (let k = 0; k < trainerSlots.length && !slot; k++) {
        const s = trainerSlots[(pref + k) % trainerSlots.length]!;
        if (!busy.has(`${trainer.id}|${d}|${s}`)) slot = s;
      }
      if (!slot) continue;
      busy.add(`${trainer.id}|${d}|${slot}`);
      const at = `${d}T${slot}`;
      const past = at < now.stamp;
      const status = past ? weighted<PtSession['status']>([['done', 0.88], ['noshow', 0.05], ['cancelled', 0.07]]) : 'booked';
      if (status !== 'cancelled') used++;
      ptSessions.push({ id: id('ps'), purchaseId, memberId: m.id, trainerId: trainer.id, at, status });
    }
    // body progress for clients who agreed
    if (chance(0.8)) {
      m.bodyConsent = true;
      let weight = female ? 52 + rand() * 28 : 64 + rand() * 32;
      let fat = female ? 26 + rand() * 12 : 17 + rand() * 12;
      const entries = int(3, 5);
      for (let e = entries - 1; e >= 0; e--) {
        const date = addDays(today, -e * 28 - int(0, 4));
        if (date < m.joinedOn) continue;
        bodyLogs.push({ id: id('bl'), memberId: m.id, date, weightKg: Math.round(weight * 10) / 10, bodyFatPct: Math.round(fat * 10) / 10,
          waistCm: Math.round((female ? 68 : 80) + (weight - (female ? 60 : 75)) * 0.8), enteredBy: trainer.id });
        weight += -0.4 - rand() * 1.3;
        fat -= 0.3 + rand() * 0.6;
      }
    }
  }

  // ---- class bookings: last 4 weeks and the next 7 days -------------------
  const bookings: ClassBooking[] = [];
  const misses = new Map<string, number>(); // keep seeded members under the no-show block
  for (let d = addDays(today, -27); d <= addDays(today, 6); d = addDays(d, 1)) {
    const statusDay = d > today ? today : d;
    for (const cls of classes) {
      const slot = slotOn(cls, d);
      if (!slot) continue;
      const eligible = members.filter(m => {
        const s = statusOn(m, statusDay);
        if (!(s.state === 'active' || s.state === 'expiring')) return false;
        if (cls.access === 'ladies' && m.gender !== 'f') return false;
        const p = planOf(s);
        return !(p?.access === 'offpeak' && cls.access !== 'daytime');
      });
      const fill = cls.access === 'daytime' ? 0.35 + rand() * 0.3 : 0.55 + rand() * 0.4;
      const ahead = d > today ? Math.max(0.3, 1 - daysBetween(today, d) * 0.12) : 1;
      const count = Math.min(eligible.length, Math.round(cls.capacity * fill * ahead));
      const chosen = [...eligible].sort(() => rand() - 0.5).slice(0, count);
      const ended = d < today || (d === today && slot.end <= now.time);
      for (const m of chosen) {
        const bookedDay = addDays(d, -int(0, 5));
        const bookedAt = bookedDay < today ? `${bookedDay}T${time('07:00', '21:00')}` : `${today}T${now.time < '05:00' ? '00:01' : time('05:00', now.time)}`;
        let status: ClassBooking['status'] = ended ? weighted<ClassBooking['status']>([['attended', 0.88], ['noshow', 0.06], ['cancelled', 0.06]])
          : chance(0.95) ? 'booked' : 'cancelled';
        if (status === 'noshow') {
          const n = misses.get(m.id) ?? 0;
          if (n >= gym.noShowLimit - 1) status = 'attended';
          else misses.set(m.id, n + 1);
        }
        bookings.push({ id: id('b'), classId: cls.id, date: d, memberId: m.id, status, bookedAt });
      }
    }
  }

  // ---- online sign-ups waiting for the desk -------------------------------
  const joins: JoinRequest[] = [
    ['Hansika Jayalath', 'f', 'monthly', 'Mother'], ['Ravindu Senarath', 'm', 'quarter', 'Father'], ['Fathima Nusra', 'f', 'offpeak', 'Husband'],
  ].map(([name, gender, planId, rel], i) => ({
    id: id('j'), submittedAt: `${addDays(today, -Math.min(i, 1))}T${pad(Math.min(8 + i * 3, 21))}:${pad(10 + i * 7)}`, status: 'new' as const,
    name: name!, gender: gender as 'f' | 'm', phone: `077 000 ${4100 + i * 37}`, planId: planId!,
    emergency: { name: `${pick(menNames)} ${name!.split(' ')[1]} (${rel})`, phone: `071 000 ${5200 + i * 41}` },
    consent: true, healthNote: i === 1 ? 'Old ankle injury' : undefined,
  }));
  joins.forEach(j => { if (j.submittedAt > now.stamp) j.submittedAt = `${today}T${now.time}`; });

  // ---- receipts in time order ---------------------------------------------
  payments.sort((a, b) => a.at.localeCompare(b.at));
  const withReceipts: GymPayment[] = payments.map((p, i) => ({ ...p, receiptNo: receiptNo(gym.receiptPrefix, periodOf(p.at.slice(0, 10)), i + 1) }));

  // ---- WhatsApp outbox: renewal reminders (7 and 1 days before) + recent receipts
  const messages: Message[] = [];
  const memberById = new Map(members.map(m => [m.id, m]));
  for (const t of terms) {
    const m = memberById.get(t.memberId)!;
    const plan = planById.get(t.planId)!;
    for (const before of gym.reminderDays) {
      const day = addDays(t.endsOn, -before);
      if (day < addDays(today, -30) || day > today || (day === today && now.time < '09:00')) continue;
      messages.push({ id: id('m'), memberId: m.id, channel: 'whatsapp', template: 'renewal_due', to: m.phone, at: `${day}T09:00`, status: 'sent',
        body: gymTemplates.renewal_due(gym.brand, { name: m.name, memberNo: m.memberNo, plan: plan.name, until: niceDate(t.endsOn), days: before }) });
    }
  }
  for (const p of withReceipts.filter(x => x.at >= `${addDays(today, -2)}T00:00`)) {
    const m = memberById.get(p.memberId)!;
    messages.push({ id: id('m'), memberId: m.id, channel: 'whatsapp', template: 'gym_receipt', to: m.phone, at: p.at, status: 'sent',
      body: gymTemplates.gym_receipt(gym.brand, { name: m.name, receiptNo: p.receiptNo, amount: p.amount, method: p.method,
        items: p.allocations.map(a => charges.find(c => c.id === a.chargeId)?.label ?? '') }) });
  }
  messages.sort((a, b) => b.at.localeCompare(a.at));

  return {
    version: STORE_VERSION, seededOn: today,
    settings: gym, plans, members, terms, freezes, charges, payments: withReceipts, checkins,
    trainers, ptPackages, ptPurchases, ptSessions, classes, bookings, bodyLogs, joins,
    messages: messages.slice(0, 600),
    audit: [{ at: `${today}T05:00`, actor: 'System', action: 'daily reset', detail: 'Demo data refreshed' }],
    counters: { receipt: withReceipts.length, member: members.length },
  };
}
