// Runs the real gym migrations against an in-process Postgres (PGlite) with
// small stand-ins for Supabase's auth and cron schemas, loads today's FitLife
// sample gym, and checks that the SQL rules give the same answers as the
// TypeScript engine (membership status, door decisions), plus money rules,
// class booking rules and row-level security.
import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays, colomboNow } from '@demo/engine-membership';
import { canEnter, membershipStatus, type Member } from '@demo/engine-gym';
import { buildSeed } from '../../src/data/seed.ts';

const sql = (f: string) => readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8');
const db = new PGlite();
const doc = buildSeed();
const today = colomboNow().date;

/** Demo ids ("m-12", "tr-ishara") -> stable uuids. */
const u = (id: string) => {
  const h = createHash('md5').update(id).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};
const users = {
  owner: '00000000-0000-0000-0000-0000000000a1',
  staff: '00000000-0000-0000-0000-0000000000a2',
  trainer: '00000000-0000-0000-0000-0000000000a3',
  member: '00000000-0000-0000-0000-0000000000a4',
};

type Rows<T> = { rows: T[] };
async function as<T>(user: string | null, text: string, params: unknown[] = []): Promise<Rows<T>> {
  await db.exec(`set role ${user ? 'authenticated' : 'anon'}; select set_config('request.jwt.claim.sub', '${user ?? ''}', false);`);
  try { return await db.query<T>(text, params); } finally { await db.exec('reset role;'); }
}
const load = (text: string, rows: unknown[]) => db.query(text, [JSON.stringify(rows)]);

// a female and a male member who are current today, for booking and RLS tests
const current = doc.members.filter(m => {
  const s = membershipStatus(m.id, today, doc.terms, doc.freezes, doc.settings);
  const plan = doc.plans.find(p => p.id === s.planId);
  return m.status === 'active' && s.state === 'active' && s.daysLeft > 10 && plan?.access === 'full';
});
const her = current.find(m => m.gender === 'f')!;
const him = current.find(m => m.gender === 'm')!;
const trainer = doc.trainers[0]!;

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create schema cron;
    create function cron.schedule(name text, cron text, command text) returns bigint language sql as $$ select 1::bigint $$;
  `);
  await db.exec(sql('0001_gym.sql'));
  await db.exec(sql('0002_gym_jobs.sql'));
  await db.exec(`
    grant usage on schema public, auth to anon, authenticated;
    grant all on all tables in schema public to anon, authenticated;
    grant all on all sequences in schema public to anon, authenticated;
    grant execute on all functions in schema public, auth to anon, authenticated;
  `);

  const s = doc.settings;
  await db.query(`insert into settings (name, short_name, site, open, ladies_only, off_peak, grace_days, expiring_days, min_freeze_days,
      book_ahead_days, cancel_cutoff_min, no_show_limit, no_show_window_days, no_show_block_days, reminder_days)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
  [s.brand.name, s.brand.short, s.brand.site, JSON.stringify(s.open), JSON.stringify(s.ladiesOnly), JSON.stringify(s.offPeak),
    s.graceDays, s.expiringDays, s.minFreezeDays, s.bookAheadDays, s.cancelCutoffMin, s.noShowLimit, s.noShowWindowDays,
    s.noShowBlockDays, s.reminderDays]);
  await load(`insert into plans select * from jsonb_to_recordset($1::jsonb) as x(id uuid, name text, months int, price int,
    joining_fee int, access text, freeze_days_per_year int, active boolean)`,
  doc.plans.map(p => ({ id: u(p.id), name: p.name, months: p.months, price: p.price, joining_fee: p.joiningFee, access: p.access, freeze_days_per_year: p.freezeDaysPerYear, active: p.active })));
  await load(`insert into trainers (id, name, gender, phone, specialities, commission_pct)
    select id, name, gender, phone, array(select jsonb_array_elements_text(sp)), pct from jsonb_to_recordset($1::jsonb)
    as x(id uuid, name text, gender text, phone text, sp jsonb, pct numeric)`,
  doc.trainers.map(t => ({ id: u(t.id), name: t.name, gender: t.gender, phone: t.phone, sp: t.specialities, pct: t.commissionPct })));
  await load(`insert into members (id, member_no, name, gender, phone, dob, joined_on, status, body_consent)
    select * from jsonb_to_recordset($1::jsonb) as x(id uuid, member_no text, name text, gender text, phone text, dob date,
    joined_on date, status text, body_consent boolean)`,
  doc.members.map(m => ({ id: u(m.id), member_no: m.memberNo, name: m.name, gender: m.gender, phone: m.phone, dob: m.dob ?? null, joined_on: m.joinedOn, status: m.status, body_consent: !!m.bodyConsent })));
  await load(`insert into charges (id, member_id, kind, label, amount, due_on) select * from jsonb_to_recordset($1::jsonb)
    as x(id uuid, member_id uuid, kind text, label text, amount int, due_on date)`,
  doc.charges.map(c => ({ id: u(c.id), member_id: u(c.memberId), kind: c.kind, label: c.label, amount: c.amount, due_on: c.dueOn })));
  await load(`insert into terms select * from jsonb_to_recordset($1::jsonb)
    as x(id uuid, member_id uuid, plan_id uuid, starts_on date, ends_on date, charge_id uuid)`,
  doc.terms.map(t => ({ id: u(t.id), member_id: u(t.memberId), plan_id: u(t.planId), starts_on: t.startsOn, ends_on: t.endsOn, charge_id: u(t.chargeId) })));
  await load(`insert into freezes select * from jsonb_to_recordset($1::jsonb)
    as x(id uuid, member_id uuid, term_id uuid, from_date date, to_date date, reason text)`,
  doc.freezes.map(f => ({ id: u(f.id), member_id: u(f.memberId), term_id: u(f.termId), from_date: f.from, to_date: f.to, reason: f.reason })));
  await db.exec(`select setval('member_seq', ${doc.members.length + 100});`);

  await db.exec(`
    insert into auth.users values ('${users.owner}'), ('${users.staff}'), ('${users.trainer}'), ('${users.member}');
    insert into profiles (user_id, role, full_name) values ('${users.owner}', 'owner', 'Owner'), ('${users.staff}', 'staff', 'Desk');
    insert into profiles (user_id, role, full_name, trainer_id) values ('${users.trainer}', 'trainer', 'Coach', '${u(trainer.id)}');
    insert into profiles (user_id, role, full_name, member_id) values ('${users.member}', 'member', 'Member', '${u(her.id)}');
  `);
}, 60_000);

describe('gym schema matches the engine', () => {
  it('works out the same membership status for every sample member', async () => {
    for (const day of [addDays(today, -45), today, addDays(today, 20)]) {
      const { rows } = await db.query<{ id: string; state: string; expires_on: string | null; days_left: number; plan_id: string | null }>(
        `select m.id, st.state, to_char(st.expires_on, 'YYYY-MM-DD') as expires_on, st.days_left, st.plan_id
         from members m cross join lateral membership_status(m.id, $1::date) st`, [day]);
      const sqlBy = new Map(rows.map(r => [r.id, r]));
      const diffs = doc.members.flatMap(m => {
        const e = membershipStatus(m.id, day, doc.terms, doc.freezes, doc.settings);
        const s = sqlBy.get(u(m.id))!;
        const same = s.state === e.state && (s.expires_on ?? undefined) === e.expiresOn && s.days_left === e.daysLeft
          && (s.plan_id ?? undefined) === (e.planId ? u(e.planId) : undefined);
        return same ? [] : [`${m.memberNo} on ${day}: engine ${e.state}/${e.expiresOn}/${e.daysLeft}, sql ${s.state}/${s.expires_on}/${s.days_left}`];
      });
      expect(diffs).toEqual([]);
    }
  });

  it('makes the same door decision as the kiosk for every member at busy, ladies-only, off-peak and closed times', async () => {
    const tomorrow = addDays(today, 1);
    const diffs: string[] = [];
    for (const [date, time] of [[tomorrow, '06:30'], [tomorrow, '10:00'], [tomorrow, '13:00'], [tomorrow, '18:30'], [tomorrow, '23:15']] as const) {
      const at = `${date}T${time}`;
      for (const m of doc.members.slice(0, 120)) {
        const status = membershipStatus(m.id, date, doc.terms, doc.freezes, doc.settings);
        const plan = doc.plans.find(p => p.id === status.planId);
        const e = canEnter({ member: m as Member, status, plan, at, settings: doc.settings });
        const { rows } = await as<{ result: string; reason: string }>(users.staff, `select * from door_check($1, $2::timestamptz)`, [m.memberNo, `${at}:00+05:30`]);
        const s = rows[0]!;
        const comparable = !/^(Closed|Off-peak)/.test(e.reason); // these two are worded differently in SQL
        if (s.result !== e.result || (comparable && s.reason !== e.reason)) diffs.push(`${m.memberNo} ${at}: engine ${e.result} "${e.reason}", sql ${s.result} "${s.reason}"`);
      }
    }
    expect(diffs).toEqual([]);
  }, 60_000);

  it('ends terms like the engine (no lost day when the date is missing)', async () => {
    const { rows } = await db.query<{ a: string; b: string; c: string }>(
      `select term_end_date('2026-01-15', 1)::text a, term_end_date('2026-11-29', 3)::text b, term_end_date('2026-01-31', 1)::text c`);
    expect(rows[0]).toEqual({ a: '2026-02-14', b: '2027-02-28', c: '2026-02-28' });
  });
});

describe('money', () => {
  it('renews from the day after expiry and takes the payment with a receipt number', async () => {
    const before = membershipStatus(her.id, today, doc.terms, doc.freezes, doc.settings);
    const { rows } = await as<{ starts_on: string }>(users.staff,
      `select starts_on::text from renew_membership($1, $2, 'cash', 'Desk')`, [u(her.id), u(before.planId!)]);
    expect(rows[0]!.starts_on).toBe(addDays(before.expiresOn!, 1));
    const pay = await db.query<{ receipt_no: string; amount: number }>(`select receipt_no, amount from payments where member_id = $1`, [u(her.id)]);
    expect(pay.rows[0]!.receipt_no).toMatch(/^FL-\d{4}-0001$/);
    expect(pay.rows[0]!.amount).toBe(doc.plans.find(p => p.id === before.planId)!.price);
  });

  it('refuses over-allocation, edits to payments, and voids by anyone but the owner', async () => {
    const charge = (await db.query<{ id: string }>(`select charge_id as id from allocations a join payments p on p.id = a.payment_id where p.member_id = $1`, [u(her.id)])).rows[0]!;
    await expect(as(users.staff, `select record_payment($1, 'cash', $2::jsonb, 'Desk')`, [u(her.id), JSON.stringify([{ chargeId: charge.id, amount: 100 }])])).rejects.toThrow(/exceeds/);
    await expect(db.query(`update payments set amount = 1`)).rejects.toThrow(/append-only/);
    const pid = (await db.query<{ id: string }>(`select id from payments limit 1`)).rows[0]!.id;
    await expect(as(users.staff, `select void_payment($1, 'test')`, [pid])).rejects.toThrow(/only the owner/);
    await as(users.owner, `select void_payment($1, 'test')`, [pid]);
    const bal = await db.query<{ balance: number }>(`select balance from charge_balances where id = $1`, [charge.id]);
    expect(bal.rows[0]!.balance).toBeGreaterThan(0);
  });

  it('records a gateway callback only once', async () => {
    const ch = (await db.query<{ id: string; amount: number }>(`select id, amount from charge_balances where member_id = $1 and balance > 0 limit 1`, [u(her.id)])).rows[0]!;
    const args = [u(her.id), JSON.stringify([{ chargeId: ch.id, amount: ch.amount }])];
    const a = await db.query<{ id: string }>(`select id from record_payment($1, 'online', $2::jsonb, 'Online', 'payhere-123')`, args);
    const b = await db.query<{ id: string }>(`select id from record_payment($1, 'online', $2::jsonb, 'Online', 'payhere-123')`, args);
    expect(b.rows[0]!.id).toBe(a.rows[0]!.id);
  });
});

describe('freezes and classes', () => {
  it('checks the freeze allowance of the plan', async () => {
    const plan = (await db.query<{ freeze_days_per_year: number }>(`select p.freeze_days_per_year from membership_status($1) s join plans p on p.id = s.plan_id`, [u(him.id)])).rows[0]!;
    const from = addDays(today, 3);
    if (plan.freeze_days_per_year === 0) {
      await expect(as(users.staff, `select request_freeze($1, $2::date, 7, 'travel')`, [u(him.id), from])).rejects.toThrow(/can't be frozen/);
    } else {
      await expect(as(users.staff, `select request_freeze($1, $2::date, $3, 'travel')`, [u(him.id), from, plan.freeze_days_per_year + 1])).rejects.toThrow(/freeze days left/);
    }
    await expect(as(users.staff, `select request_freeze($1, $2::date, 3, 'travel')`, [u(him.id), from])).rejects.toThrow(/shortest freeze/);
  });

  it('stops bookings when a class is full or ladies-only', async () => {
    const date = addDays(today, 3);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const { rows } = await db.query<{ id: string }>(`insert into gym_classes (name, trainer_id, slots, capacity, access)
      values ('Test', $1, $2::jsonb, 1, 'all') returning id`, [u(trainer.id), JSON.stringify([{ day: dow, start: '18:00', end: '19:00' }])]);
    const cls = rows[0]!.id;
    await as(users.member, `select book_class($1, $2::date)`, [cls, date]);
    await expect(as(users.member, `select book_class($1, $2::date)`, [cls, date])).rejects.toThrow(/already booked/);
    await expect(as(users.staff, `select book_class($1, $2::date, $3)`, [cls, date, u(him.id)])).rejects.toThrow(/full/);
    await db.query(`update gym_classes set capacity = 20, access = 'ladies' where id = $1`, [cls]);
    await expect(as(users.staff, `select book_class($1, $2::date, $3)`, [cls, date, u(him.id)])).rejects.toThrow(/ladies-only/);
    await expect(as(users.member, `select book_class($1, $2::date, $3)`, [cls, date, u(him.id)])).rejects.toThrow(/not allowed/);
  });
});

describe('row-level security', () => {
  it('shows a member only their own records', async () => {
    const m = await as<{ id: string }>(users.member, `select id from members`);
    expect(m.rows.map(r => r.id)).toEqual([u(her.id)]);
    const t = await as<{ member_id: string }>(users.member, `select distinct member_id from terms`);
    expect(t.rows.map(r => r.member_id)).toEqual([u(her.id)]);
    const p = await as<{ member_id: string }>(users.member, `select distinct member_id from payments`);
    expect(p.rows.every(r => r.member_id === u(her.id))).toBe(true);
    await expect(as(users.member, `select * from door_check('FL-0001')`)).rejects.toThrow(/not allowed/);
  });

  it('shows a trainer only the people they coach', async () => {
    const seen = await as<{ id: string }>(users.trainer, `select id from members`);
    const coached = new Set([
      ...doc.ptPurchases.filter(p => p.trainerId === trainer.id).map(p => u(p.memberId)),
      u(her.id), // booked the trainer's test class above
    ]);
    expect(seen.rows.length).toBeGreaterThan(0);
    expect(seen.rows.every(r => coached.has(r.id))).toBe(true);
    const pays = await as(users.trainer, `select * from payments`);
    expect(pays.rows).toHaveLength(0);
  });

  it('lets the public read prices and sign up, but read nothing private', async () => {
    const plans = await as(null, `select * from plans`);
    expect(plans.rows.length).toBe(doc.plans.filter(p => p.active).length);
    await as(null, `insert into join_requests (name, gender, phone, plan_id, emergency_name, emergency_phone, consent)
      values ('Kavindi Perera', 'f', '077 123 4567', $1, 'Nimal', '071 987 6543', true)`, [u('monthly')]);
    expect((await as(null, `select * from join_requests`)).rows).toHaveLength(0);
    expect((await as(null, `select * from members`)).rows).toHaveLength(0);
    await expect(as(null, `insert into join_requests (name, gender, phone, plan_id, emergency_name, emergency_phone, consent)
      values ('No consent', 'f', '077 123 4567', $1, 'N', '071 987 6543', false)`, [u('monthly')])).rejects.toThrow();
  });

  it('lets only the owner change prices and settings', async () => {
    await as(users.staff, `update plans set price = 1`);
    expect((await db.query<{ n: number }>(`select count(*)::int n from plans where price = 1`)).rows[0]!.n).toBe(0);
    await as(users.owner, `update settings set grace_days = 6`);
    expect((await db.query<{ grace_days: number }>(`select grace_days from settings`)).rows[0]!.grace_days).toBe(6);
    await db.exec(`update settings set grace_days = ${doc.settings.graceDays}`);
  });

  it('turns a website sign-up into a member with a first term', async () => {
    const j = (await db.query<{ id: string }>(`select id from join_requests where name = 'Kavindi Perera'`)).rows[0]!;
    const m = await as<{ id: string; member_no: string }>(users.staff, `select id, member_no from approve_join($1, 'cash', 'Desk')`, [j.id]);
    expect(m.rows[0]!.member_no).toMatch(/^FL-\d{4}$/);
    const st = await db.query<{ state: string }>(`select state from membership_status($1)`, [m.rows[0]!.id]);
    expect(st.rows[0]!.state).toBe('active');
    const charges = await db.query<{ kind: string }>(`select kind from charges where member_id = $1 order by kind`, [m.rows[0]!.id]);
    expect(charges.rows.map(r => r.kind)).toEqual(['joining', 'term']);
  });

  it('queues renewal reminders once a day', async () => {
    const first = await db.query<{ n: number }>(`select queue_renewal_reminders() as n`);
    const again = await db.query<{ n: number }>(`select queue_renewal_reminders() as n`);
    expect(first.rows[0]!.n).toBeGreaterThanOrEqual(0);
    expect(again.rows[0]!.n).toBe(0);
  });
});
